import io
import smtplib
import uuid
from datetime import date, datetime, timezone
from email.message import EmailMessage
from xml.sax.saxutils import escape as xml_escape

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session, selectinload

from app.auth import get_active_org_id, require_roles
from app.config import get_settings
from app.database import get_db
from app.models import Customer, EmailLog, Product, Quotation, QuotationItem, Sale, SaleItem, User
from app.schemas import (
    QuotationCreate,
    QuotationOut,
    QuotationStatusUpdate,
    QuotationUpdate,
    SaleOut,
    SendQuotationEmailRequest,
)
from app.routers.sales import generate_sale_number, serialize_sale
from app.services.events import record_activity

router = APIRouter(prefix="/api/quotations", tags=["Quotations"])
settings = get_settings()


def _generate_quote_number() -> str:
    return f"QT-{date.today().strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"


def _build_items_and_totals(db: Session, items_in: list, quote_discount_percent: float, org_id: int):
    items: list[QuotationItem] = []
    subtotal = 0.0
    for item in items_in:
        product = (
            db.scalar(select(Product).where(Product.id == item.product_id, Product.organization_id == org_id))
            if item.product_id
            else None
        )
        if item.product_id and not product:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Product ID {item.product_id} not found.")
        product_name = item.product_name or (product.name if product else None)
        if not product_name:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Item requires product_id or product_name.")
        unit_price = item.unit_price if item.unit_price is not None else (product.unit_price if product else None)
        if unit_price is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Item requires unit_price.")

        gross = unit_price * item.quantity
        line_total = round(gross * (1 - item.discount_percent / 100.0), 2)
        subtotal += line_total
        items.append(
            QuotationItem(
                product_id=product.id if product else None,
                product_name=product_name,
                quantity=item.quantity,
                unit_price=round(unit_price, 2),
                discount_percent=round(item.discount_percent, 2),
                line_total=line_total,
            )
        )

    subtotal = round(subtotal, 2)
    discount_amount = round(subtotal * (quote_discount_percent / 100.0), 2)
    total_amount = round(subtotal - discount_amount, 2)
    return items, subtotal, discount_amount, total_amount


def _serialize_quotation(db: Session, q: Quotation) -> QuotationOut:
    linked_sale_id = db.scalar(select(Sale.id).where(Sale.quotation_id == q.id))
    return QuotationOut(
        id=q.id,
        quote_number=q.quote_number,
        customer_id=q.customer_id,
        customer_name=q.customer.name if q.customer else None,
        customer_email=q.customer.email if q.customer else None,
        status=q.status,
        subtotal=q.subtotal,
        discount_percent=q.discount_percent,
        discount_amount=q.discount_amount,
        total_amount=q.total_amount,
        valid_until=q.valid_until,
        follow_up_date=q.follow_up_date,
        follow_up_notes=q.follow_up_notes,
        notes=q.notes,
        sent_at=q.sent_at,
        linked_sale_id=linked_sale_id,
        created_at=q.created_at,
        updated_at=q.updated_at,
        items=q.items,
        email_logs=sorted(q.email_logs, key=lambda e: e.sent_at, reverse=True),
    )


def _render_quotation_pdf(q: Quotation) -> bytes:
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter, topMargin=40, bottomMargin=40)
    styles = getSampleStyleSheet()
    cust_name = xml_escape(q.customer.name if q.customer else "N/A")
    cust_email = xml_escape(q.customer.email if q.customer else "")
    elements = [
        Paragraph("<b>SMART SALES SYSTEM — QUOTATION</b>", styles["Title"]),
        Spacer(1, 10),
        Paragraph(f"<b>Quote Number:</b> {xml_escape(q.quote_number)}", styles["Normal"]),
        Paragraph(f"<b>Status:</b> {xml_escape(q.status)}", styles["Normal"]),
        Paragraph(f"<b>Customer:</b> {cust_name} ({cust_email})", styles["Normal"]),
        Paragraph(f"<b>Valid Until:</b> {q.valid_until.isoformat() if q.valid_until else 'N/A'}", styles["Normal"]),
        Spacer(1, 14),
    ]

    table_data = [["Item", "Qty", "Unit Price", "Disc %", "Line Total"]]
    for item in q.items:
        table_data.append(
            [
                item.product_name,
                str(item.quantity),
                f"Rs. {item.unit_price:,.2f}",
                f"{item.discount_percent:.1f}%",
                f"Rs. {item.line_total:,.2f}",
            ]
        )
    table_data.append(["", "", "", "Subtotal", f"Rs. {q.subtotal:,.2f}"])
    table_data.append(["", "", "", f"Discount ({q.discount_percent:.1f}%)", f"-Rs. {q.discount_amount:,.2f}"])
    table_data.append(["", "", "", "Total", f"Rs. {q.total_amount:,.2f}"])

    table = Table(table_data, colWidths=[220, 50, 85, 75, 90])
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1E293B")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("GRID", (0, 0), (-1, -4), 0.5, colors.HexColor("#CBD5E1")),
                ("ALIGN", (1, 1), (-1, -1), "RIGHT"),
                ("FONTNAME", (3, -1), (4, -1), "Helvetica-Bold"),
                ("LINEABOVE", (3, -1), (4, -1), 1, colors.HexColor("#1E293B")),
            ]
        )
    )
    elements.append(table)

    if q.notes:
        elements.extend([Spacer(1, 16), Paragraph(f"<b>Notes:</b> {xml_escape(q.notes)}", styles["Normal"])])

    doc.build(elements)
    buffer.seek(0)
    return buffer.read()


@router.get("", response_model=list[QuotationOut])
def list_quotations(
    q: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    customer_id: int | None = Query(default=None),
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(require_roles("admin", "sales")),
):
    stmt = (
        select(Quotation)
        .where(Quotation.organization_id == org_id)
        .options(
            selectinload(Quotation.customer),
            selectinload(Quotation.items),
            selectinload(Quotation.email_logs),
        )
    )
    if status_filter:
        stmt = stmt.where(Quotation.status == status_filter)
    if customer_id is not None:
        stmt = stmt.where(Quotation.customer_id == customer_id)
    if q and q.strip():
        term = f"%{q.strip()}%"
        stmt = stmt.join(Customer).where(
            or_(Quotation.quote_number.ilike(term), Customer.name.ilike(term), Customer.email.ilike(term))
        )
    stmt = stmt.order_by(Quotation.created_at.desc(), Quotation.id.desc())
    quotations = list(db.scalars(stmt).unique().all())
    return [_serialize_quotation(db, item) for item in quotations]


@router.get("/reminders", response_model=dict)
def get_follow_up_reminders(
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(require_roles("admin", "sales")),
):
    today = date.today()
    stmt = (
        select(Quotation)
        .options(
            selectinload(Quotation.customer),
            selectinload(Quotation.items),
            selectinload(Quotation.email_logs),
        )
        .where(
            Quotation.organization_id == org_id,
            Quotation.status == "Pending",
            Quotation.follow_up_date.is_not(None),
        )
        .order_by(Quotation.follow_up_date.asc())
    )
    pending = list(db.scalars(stmt).unique().all())
    overdue = [_serialize_quotation(db, q) for q in pending if q.follow_up_date < today]
    due_today = [_serialize_quotation(db, q) for q in pending if q.follow_up_date == today]
    upcoming = [_serialize_quotation(db, q) for q in pending if q.follow_up_date > today]
    return {"overdue": overdue, "due_today": due_today, "upcoming": upcoming}


@router.post("", response_model=QuotationOut, status_code=status.HTTP_201_CREATED)
def create_quotation(
    payload: QuotationCreate,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    customer = db.scalar(
        select(Customer).where(Customer.id == payload.customer_id, Customer.organization_id == org_id)
    )
    if not customer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")

    if payload.valid_until and payload.valid_until < date.today():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Expiry date (Valid Until) cannot be in the past.",
        )
    if payload.follow_up_date and payload.follow_up_date < date.today():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Follow-up date cannot be in the past.",
        )
    if payload.valid_until and payload.follow_up_date and payload.follow_up_date > payload.valid_until:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Follow-up date must be on or before the quotation expiry date.",
        )

    items, subtotal, discount_amount, total_amount = _build_items_and_totals(
        db, payload.items, payload.discount_percent, org_id
    )
    quotation = Quotation(
        organization_id=org_id,
        quote_number=_generate_quote_number(),
        customer_id=customer.id,
        status="Pending",
        subtotal=subtotal,
        discount_percent=round(payload.discount_percent, 2),
        discount_amount=discount_amount,
        total_amount=total_amount,
        valid_until=payload.valid_until,
        follow_up_date=payload.follow_up_date,
        follow_up_notes=payload.follow_up_notes.strip() if payload.follow_up_notes else None,
        notes=payload.notes.strip() if payload.notes else None,
        created_by=current_user.id,
        items=items,
    )
    db.add(quotation)
    db.commit()
    db.refresh(quotation)
    quotation = db.scalar(
        select(Quotation)
        .options(selectinload(Quotation.customer), selectinload(Quotation.items), selectinload(Quotation.email_logs))
        .where(Quotation.id == quotation.id)
    )
    record_activity(
        db, org_id, current_user, "create", "quotation", quotation.id,
        f"Created quotation {quotation.quote_number} for {customer.name} (₹{quotation.total_amount:,.2f})",
    )
    return _serialize_quotation(db, quotation)


@router.patch("/{quotation_id}", response_model=QuotationOut)
def update_quotation(
    quotation_id: int,
    payload: QuotationUpdate,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    quotation = db.scalar(
        select(Quotation)
        .options(selectinload(Quotation.customer), selectinload(Quotation.items), selectinload(Quotation.email_logs))
        .where(Quotation.id == quotation_id, Quotation.organization_id == org_id)
    )
    if not quotation:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")

    if payload.customer_id is not None:
        customer = db.scalar(
            select(Customer).where(Customer.id == payload.customer_id, Customer.organization_id == org_id)
        )
        if not customer:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")
        quotation.customer_id = customer.id
    if payload.valid_until is not None:
        if payload.valid_until < date.today():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Expiry date (Valid Until) cannot be in the past.",
            )
        quotation.valid_until = payload.valid_until
    if payload.follow_up_date is not None:
        if payload.follow_up_date < date.today():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Follow-up date cannot be in the past.",
            )
        quotation.follow_up_date = payload.follow_up_date
    if payload.follow_up_notes is not None:
        quotation.follow_up_notes = payload.follow_up_notes.strip() or None
    if payload.notes is not None:
        quotation.notes = payload.notes.strip() or None

    quote_disc = payload.discount_percent if payload.discount_percent is not None else quotation.discount_percent
    quotation.discount_percent = round(quote_disc, 2)

    if payload.items is not None:
        items, subtotal, discount_amount, total_amount = _build_items_and_totals(db, payload.items, quote_disc, org_id)
        quotation.items.clear()
        quotation.items.extend(items)
        quotation.subtotal = subtotal
        quotation.discount_amount = discount_amount
        quotation.total_amount = total_amount
    elif payload.discount_percent is not None:
        quotation.discount_amount = round(quotation.subtotal * (quote_disc / 100.0), 2)
        quotation.total_amount = round(quotation.subtotal - quotation.discount_amount, 2)

    db.commit()
    db.refresh(quotation)
    record_activity(
        db, org_id, current_user, "update", "quotation", quotation.id,
        f"Updated quotation {quotation.quote_number}",
    )
    return _serialize_quotation(db, quotation)


def _create_sale_from_quotation(db: Session, quotation: Quotation, payment_status: str, user_id: int) -> Sale:
    existing_sale = db.scalar(select(Sale).where(Sale.quotation_id == quotation.id))
    if existing_sale:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Quotation is already linked to sale {existing_sale.sale_number}.",
        )

    sale_items = []
    for item in quotation.items:
        if item.product_id:
            prod = db.get(Product, item.product_id)
            if prod:
                prod.stock_qty = max(0, prod.stock_qty - item.quantity)
        sale_items.append(
            SaleItem(
                product_id=item.product_id,
                product_name=item.product_name,
                quantity=item.quantity,
                unit_price=round(item.line_total / item.quantity, 2),
                line_total=item.line_total,
            )
        )
    sale = Sale(
        organization_id=quotation.organization_id,
        sale_number=generate_sale_number(),
        customer_id=quotation.customer_id,
        quotation_id=quotation.id,
        sale_date=date.today(),
        total_amount=quotation.total_amount,
        payment_status=payment_status,
        notes=f"Converted from quotation {quotation.quote_number}",
        created_by=user_id,
        items=sale_items,
    )
    db.add(sale)
    return sale


@router.patch("/{quotation_id}/status", response_model=QuotationOut)
def update_quotation_status(
    quotation_id: int,
    payload: QuotationStatusUpdate,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    quotation = db.scalar(
        select(Quotation)
        .options(selectinload(Quotation.customer), selectinload(Quotation.items), selectinload(Quotation.email_logs))
        .where(Quotation.id == quotation_id, Quotation.organization_id == org_id)
    )
    if not quotation:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")

    quotation.status = payload.status
    if payload.status == "Won" and payload.convert_to_sale:
        existing_sale = db.scalar(select(Sale).where(Sale.quotation_id == quotation.id))
        if not existing_sale:
            _create_sale_from_quotation(db, quotation, payload.payment_status, current_user.id)

    db.commit()
    db.refresh(quotation)
    record_activity(
        db, org_id, current_user, "status", "quotation", quotation.id,
        f"Marked quotation {quotation.quote_number} as {quotation.status}",
    )
    return _serialize_quotation(db, quotation)


@router.post("/{quotation_id}/convert-to-sale", response_model=SaleOut, status_code=status.HTTP_201_CREATED)
def convert_quotation_to_sale(
    quotation_id: int,
    payment_status: str = Query(default="Paid"),
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    quotation = db.scalar(
        select(Quotation)
        .options(selectinload(Quotation.customer), selectinload(Quotation.items))
        .where(Quotation.id == quotation_id, Quotation.organization_id == org_id)
    )
    if not quotation:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    if quotation.status != "Won":
        quotation.status = "Won"

    sale = _create_sale_from_quotation(db, quotation, payment_status, current_user.id)
    db.commit()
    db.refresh(sale)
    sale = db.scalar(
        select(Sale).options(selectinload(Sale.customer), selectinload(Sale.items)).where(Sale.id == sale.id)
    )
    record_activity(
        db, org_id, current_user, "convert", "sale", sale.id,
        f"Converted quotation {quotation.quote_number} into sale {sale.sale_number} (₹{sale.total_amount:,.2f})",
    )
    return serialize_sale(sale)


@router.get("/{quotation_id}/pdf")
def download_quotation_pdf(
    quotation_id: int,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(require_roles("admin", "sales")),
):
    quotation = db.scalar(
        select(Quotation)
        .options(selectinload(Quotation.customer), selectinload(Quotation.items))
        .where(Quotation.id == quotation_id, Quotation.organization_id == org_id)
    )
    if not quotation:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")

    pdf_bytes = _render_quotation_pdf(quotation)
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{quotation.quote_number}.pdf"'},
    )


@router.post("/{quotation_id}/send-email", response_model=QuotationOut)
def send_quotation_email(
    quotation_id: int,
    payload: SendQuotationEmailRequest,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    quotation = db.scalar(
        select(Quotation)
        .options(selectinload(Quotation.customer), selectinload(Quotation.items), selectinload(Quotation.email_logs))
        .where(Quotation.id == quotation_id, Quotation.organization_id == org_id)
    )
    if not quotation:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")

    recipient = payload.recipient_email or (quotation.customer.email if quotation.customer else None)
    if not recipient:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Recipient email is required.")

    subject = payload.subject or f"Quotation {quotation.quote_number} from Smart Sales System"
    body = payload.message or (
        f"Hello {quotation.customer.name if quotation.customer else 'Customer'},\n\n"
        f"Please find attached quotation {quotation.quote_number} for a total of Rs. {quotation.total_amount:,.2f}.\n"
        f"Valid until: {quotation.valid_until.isoformat() if quotation.valid_until else 'N/A'}.\n\n"
        "Best regards,\nSmart Sales Team"
    )

    delivery_mode = "simulated"
    if settings.SMTP_HOST:
        pdf_bytes = _render_quotation_pdf(quotation)
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = settings.SMTP_FROM
        msg["To"] = recipient
        msg.set_content(body)
        msg.add_attachment(
            pdf_bytes,
            maintype="application",
            subtype="pdf",
            filename=f"{quotation.quote_number}.pdf",
        )
        try:
            with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as server:
                server.starttls()
                if settings.SMTP_USER and settings.SMTP_PASSWORD:
                    server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                server.send_message(msg)
            delivery_mode = "smtp"
        except Exception as exc:
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"SMTP delivery failed: {exc}") from exc

    now = datetime.now(timezone.utc)
    quotation.sent_at = now
    log = EmailLog(
        quotation_id=quotation.id,
        recipient_email=recipient,
        subject=subject,
        body=body,
        delivery_mode=delivery_mode,
        status="sent",
        sent_by=current_user.id,
        sent_at=now,
    )
    db.add(log)
    db.commit()
    db.refresh(quotation)
    record_activity(
        db, org_id, current_user, "email", "quotation", quotation.id,
        f"Sent quotation {quotation.quote_number} to {recipient}",
    )
    return _serialize_quotation(db, quotation)


@router.delete("/{quotation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_quotation(
    quotation_id: int,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    quotation = db.scalar(
        select(Quotation).where(Quotation.id == quotation_id, Quotation.organization_id == org_id)
    )
    if not quotation:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    qnum = quotation.quote_number
    db.execute(update(Sale).where(Sale.quotation_id == quotation_id).values(quotation_id=None))
    db.delete(quotation)
    db.commit()
    record_activity(db, org_id, current_user, "delete", "quotation", quotation_id, f"Deleted quotation {qnum}")
