import csv
import io
import re
import uuid
from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import PlainTextResponse
from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_active_org_id, require_roles
from app.database import get_db
from app.models import Customer, Product, Sale, SaleItem, User
from app.schemas import ImportCommitRequest, ImportCommitResponse, ImportErrorItem, ImportPreviewResponse
from app.services.events import record_activity

router = APIRouter(prefix="/api/imports", tags=["Imports"])

EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

REQUIRED_COLUMNS: dict[str, list[str]] = {
    "customers": ["name", "email"],
    "products": ["sku", "name", "unit_price"],
    "sales": ["customer_email", "product_sku", "quantity"],
}

SAMPLE_TEMPLATES: dict[str, str] = {
    "customers": "name,email,phone,company,address,notes\nAlice Johnson,alice@example.com,+1-555-0101,Acme Corp,123 Main St,VIP client\n",
    "products": "sku,name,category,unit_price,stock_qty,description\nLAP-101,ProBook 15 Laptop,Electronics,950.00,15,15-inch business laptop\n",
    "sales": "sale_number,customer_email,product_sku,quantity,unit_price,sale_date,payment_status,notes\nSAL-IMP-001,alice@example.com,LAP-101,2,950.00,2026-12-20,Paid,Imported order\n",
}


def _normalize_header(h: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", h.strip().lower()).strip("_")


MAX_IMPORT_BYTES = 5 * 1024 * 1024  # 5 MB


def _parse_file_rows(upload: UploadFile) -> tuple[list[str], list[dict[str, str]]]:
    filename = (upload.filename or "").lower()
    raw = upload.file.read(MAX_IMPORT_BYTES + 1)
    if len(raw) > MAX_IMPORT_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="Uploaded file exceeds 5 MB limit.",
        )
    if not raw:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")

    if filename.endswith(".csv"):
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw.decode("latin-1")
        reader = csv.DictReader(io.StringIO(text))
        if not reader.fieldnames:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="CSV file has no header row.")
        headers = [_normalize_header(h) for h in reader.fieldnames if h is not None]
        rows: list[dict[str, str]] = []
        for raw_row in reader:
            cleaned = {_normalize_header(k): (v or "").strip() for k, v in raw_row.items() if k is not None}
            if any(cleaned.values()):
                rows.append(cleaned)
        return headers, rows

    if filename.endswith(".xlsx"):
        try:
            wb = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
        except Exception as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid .xlsx file: {exc}") from exc
        ws = wb.active
        iter_rows = ws.iter_rows(values_only=True)
        try:
            header_tuple = next(iter_rows)
        except StopIteration as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Excel sheet is empty.") from exc
        headers = [_normalize_header(str(h)) if h is not None else "" for h in header_tuple]
        headers = [h for h in headers if h]
        if not headers:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Excel sheet has no headers.")

        rows = []
        for row_vals in iter_rows:
            cleaned: dict[str, str] = {}
            for idx, h in enumerate(headers):
                val = row_vals[idx] if idx < len(row_vals) else None
                if isinstance(val, datetime):
                    cleaned[h] = val.date().isoformat()
                elif isinstance(val, date):
                    cleaned[h] = val.isoformat()
                else:
                    cleaned[h] = str(val).strip() if val is not None else ""
            if any(cleaned.values()):
                rows.append(cleaned)
        return headers, rows

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Unsupported file format. Please upload a .csv or .xlsx file.",
    )


@router.get("/template/{entity}")
def download_template(
    entity: Literal["customers", "products", "sales"],
    _: User = Depends(require_roles("admin", "sales")),
):
    return PlainTextResponse(
        content=SAMPLE_TEMPLATES[entity],
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{entity}_template.csv"'},
    )


@router.post("/preview", response_model=ImportPreviewResponse)
def preview_import(
    entity: Literal["customers", "products", "sales"] = Query(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(require_roles("admin", "sales")),
):
    headers, rows = _parse_file_rows(file)
    missing_cols = [col for col in REQUIRED_COLUMNS[entity] if col not in headers]
    if missing_cols:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Missing required columns for {entity}: {', '.join(missing_cols)}",
        )

    errors: list[ImportErrorItem] = []
    duplicates: list[ImportErrorItem] = []
    valid_rows: list[dict] = []

    if entity == "customers":
        existing_emails = {
            e.lower() for e in db.scalars(select(Customer.email).where(Customer.organization_id == org_id)).all()
        }
        seen_in_file: set[str] = set()
        for idx, row in enumerate(rows, start=2):
            name = row.get("name", "")
            email = row.get("email", "").lower()
            row_has_error = False
            if not name:
                errors.append(ImportErrorItem(row=idx, field="name", message="Name is required."))
                row_has_error = True
            if not email or not EMAIL_REGEX.match(email):
                errors.append(ImportErrorItem(row=idx, field="email", message="Valid email is required."))
                row_has_error = True

            if row_has_error:
                continue

            is_dup = False
            if email in seen_in_file:
                duplicates.append(ImportErrorItem(row=idx, field="email", message=f"Duplicate email '{email}' within file."))
                is_dup = True
            elif email in existing_emails:
                duplicates.append(ImportErrorItem(row=idx, field="email", message=f"Customer '{email}' already exists in database."))
                is_dup = True

            seen_in_file.add(email)
            valid_rows.append(
                {
                    "name": name,
                    "email": email,
                    "phone": row.get("phone") or None,
                    "company": row.get("company") or None,
                    "address": row.get("address") or None,
                    "notes": row.get("notes") or None,
                    "_is_duplicate": is_dup,
                }
            )

    elif entity == "products":
        existing_skus = {
            s.upper() for s in db.scalars(select(Product.sku).where(Product.organization_id == org_id)).all()
        }
        seen_skus: set[str] = set()
        for idx, row in enumerate(rows, start=2):
            sku = row.get("sku", "").upper()
            name = row.get("name", "")
            price_str = row.get("unit_price", "")
            stock_str = row.get("stock_qty", "0") or "0"
            row_has_error = False

            if not sku:
                errors.append(ImportErrorItem(row=idx, field="sku", message="SKU is required."))
                row_has_error = True
            if not name:
                errors.append(ImportErrorItem(row=idx, field="name", message="Product name is required."))
                row_has_error = True
            try:
                unit_price = float(price_str)
                if unit_price < 0:
                    raise ValueError()
            except ValueError:
                errors.append(ImportErrorItem(row=idx, field="unit_price", message="unit_price must be a non-negative number."))
                row_has_error = True
                unit_price = 0.0
            try:
                stock_qty = int(float(stock_str))
                if stock_qty < 0:
                    raise ValueError()
            except ValueError:
                errors.append(ImportErrorItem(row=idx, field="stock_qty", message="stock_qty must be a non-negative integer."))
                row_has_error = True
                stock_qty = 0

            if row_has_error:
                continue

            is_dup = False
            if sku in seen_skus:
                duplicates.append(ImportErrorItem(row=idx, field="sku", message=f"Duplicate SKU '{sku}' within file."))
                is_dup = True
            elif sku in existing_skus:
                duplicates.append(ImportErrorItem(row=idx, field="sku", message=f"Product SKU '{sku}' already exists in database."))
                is_dup = True

            seen_skus.add(sku)
            valid_rows.append(
                {
                    "sku": sku,
                    "name": name,
                    "category": row.get("category") or "General",
                    "unit_price": round(unit_price, 2),
                    "stock_qty": stock_qty,
                    "description": row.get("description") or None,
                    "_is_duplicate": is_dup,
                }
            )

    elif entity == "sales":
        customers_by_email = {
            c.email.lower(): c for c in db.scalars(select(Customer).where(Customer.organization_id == org_id)).all()
        }
        products_by_sku = {
            p.sku.upper(): p for p in db.scalars(select(Product).where(Product.organization_id == org_id)).all()
        }
        existing_sale_numbers = {
            s.upper() for s in db.scalars(select(Sale.sale_number).where(Sale.organization_id == org_id)).all()
        }
        seen_sale_numbers: set[str] = set()

        for idx, row in enumerate(rows, start=2):
            customer_email = row.get("customer_email", "").lower()
            product_sku = row.get("product_sku", "").upper()
            qty_str = row.get("quantity", "")
            price_str = row.get("unit_price", "")
            sale_date_str = row.get("sale_date", "") or date.today().isoformat()
            payment_status = (row.get("payment_status") or "Paid").capitalize()
            sale_number = (row.get("sale_number") or "").strip().upper()
            row_has_error = False

            customer = customers_by_email.get(customer_email)
            if not customer:
                errors.append(
                    ImportErrorItem(row=idx, field="customer_email", message=f"Customer '{customer_email}' not found.")
                )
                row_has_error = True

            product = products_by_sku.get(product_sku)
            if not product:
                errors.append(
                    ImportErrorItem(row=idx, field="product_sku", message=f"Product SKU '{product_sku}' not found.")
                )
                row_has_error = True

            try:
                quantity = int(float(qty_str))
                if quantity <= 0:
                    raise ValueError()
            except ValueError:
                errors.append(ImportErrorItem(row=idx, field="quantity", message="quantity must be a positive integer."))
                row_has_error = True
                quantity = 1

            if price_str:
                try:
                    unit_price = float(price_str)
                    if unit_price < 0:
                        raise ValueError()
                except ValueError:
                    errors.append(ImportErrorItem(row=idx, field="unit_price", message="unit_price must be non-negative."))
                    row_has_error = True
                    unit_price = 0.0
            else:
                unit_price = product.unit_price if product else 0.0

            try:
                parsed_date = date.fromisoformat(sale_date_str)
            except ValueError:
                errors.append(
                    ImportErrorItem(row=idx, field="sale_date", message="sale_date must be YYYY-MM-DD.")
                )
                row_has_error = True
                parsed_date = date.today()

            if payment_status not in ("Paid", "Pending", "Partial"):
                errors.append(
                    ImportErrorItem(row=idx, field="payment_status", message="payment_status must be Paid, Pending, or Partial.")
                )
                row_has_error = True

            if row_has_error or not customer or not product:
                continue

            is_dup = False
            if sale_number:
                if sale_number in seen_sale_numbers:
                    duplicates.append(
                        ImportErrorItem(row=idx, field="sale_number", message=f"Duplicate sale_number '{sale_number}' in file.")
                    )
                    is_dup = True
                elif sale_number in existing_sale_numbers:
                    duplicates.append(
                        ImportErrorItem(row=idx, field="sale_number", message=f"Sale '{sale_number}' already exists.")
                    )
                    is_dup = True
                seen_sale_numbers.add(sale_number)

            valid_rows.append(
                {
                    "sale_number": sale_number or f"SAL-{date.today().strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}",
                    "customer_id": customer.id,
                    "customer_email": customer.email,
                    "product_id": product.id,
                    "product_sku": product.sku,
                    "product_name": product.name,
                    "quantity": quantity,
                    "unit_price": round(unit_price, 2),
                    "sale_date": parsed_date.isoformat(),
                    "payment_status": payment_status,
                    "notes": row.get("notes") or None,
                    "_is_duplicate": is_dup,
                }
            )

    return ImportPreviewResponse(
        entity=entity,
        total_rows=len(rows),
        valid_count=len(valid_rows),
        error_count=len(errors),
        duplicate_count=len(duplicates),
        errors=errors,
        duplicates=duplicates,
        valid_rows=valid_rows,
    )


@router.post("/commit", response_model=ImportCommitResponse)
def commit_import(
    payload: ImportCommitRequest,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    inserted = 0
    updated = 0
    skipped = 0

    if payload.entity == "customers":
        for row in payload.rows:
            email = str(row["email"]).lower().strip()
            existing = db.scalar(select(Customer).where(Customer.email == email))
            if existing:
                if payload.duplicate_strategy == "update":
                    existing.name = str(row["name"]).strip()
                    existing.phone = row.get("phone")
                    existing.company = row.get("company")
                    existing.address = row.get("address")
                    existing.notes = row.get("notes")
                    updated += 1
                else:
                    skipped += 1
                continue
            db.add(
                Customer(
                    organization_id=org_id,
                    name=str(row["name"]).strip(),
                    email=email,
                    phone=row.get("phone"),
                    company=row.get("company"),
                    address=row.get("address"),
                    notes=row.get("notes"),
                    created_by=current_user.id,
                )
            )
            inserted += 1

    elif payload.entity == "products":
        for row in payload.rows:
            sku = str(row["sku"]).upper().strip()
            existing = db.scalar(select(Product).where(Product.sku == sku))
            if existing:
                if payload.duplicate_strategy == "update":
                    existing.name = str(row["name"]).strip()
                    existing.category = row.get("category") or "General"
                    existing.unit_price = float(row["unit_price"])
                    existing.stock_qty = int(row.get("stock_qty", 0))
                    existing.description = row.get("description")
                    updated += 1
                else:
                    skipped += 1
                continue
            db.add(
                Product(
                    organization_id=org_id,
                    sku=sku,
                    name=str(row["name"]).strip(),
                    category=row.get("category") or "General",
                    unit_price=float(row["unit_price"]),
                    stock_qty=int(row.get("stock_qty", 0)),
                    description=row.get("description"),
                )
            )
            inserted += 1

    elif payload.entity == "sales":
        for row in payload.rows:
            sale_number = str(row["sale_number"]).upper().strip()
            existing = db.scalar(select(Sale).where(Sale.sale_number == sale_number))
            if existing:
                skipped += 1
                continue
            qty = int(row["quantity"])
            unit_price = float(row["unit_price"])
            line_total = round(qty * unit_price, 2)
            sale = Sale(
                organization_id=org_id,
                sale_number=sale_number,
                customer_id=int(row["customer_id"]),
                sale_date=date.fromisoformat(str(row["sale_date"])),
                total_amount=line_total,
                payment_status=str(row.get("payment_status") or "Paid"),
                notes=row.get("notes"),
                created_by=current_user.id,
                items=[
                    SaleItem(
                        product_id=int(row["product_id"]),
                        product_name=str(row["product_name"]),
                        quantity=qty,
                        unit_price=unit_price,
                        line_total=line_total,
                    )
                ],
            )
            db.add(sale)
            inserted += 1

    db.commit()
    record_activity(
        db, org_id, current_user, "import", payload.entity, None,
        f"Imported {payload.entity}: {inserted} inserted, {updated} updated, {skipped} skipped",
    )
    return ImportCommitResponse(inserted=inserted, updated=updated, skipped=skipped)
