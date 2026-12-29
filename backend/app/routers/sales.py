from datetime import date
import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.auth import get_active_org_id, get_current_user, require_roles
from app.database import get_db
from app.models import Customer, Product, Sale, SaleItem, User
from app.schemas import SaleCreate, SaleOut, SaleUpdate
from app.services.events import record_activity

router = APIRouter(prefix="/api/sales", tags=["Sales"])


def generate_sale_number() -> str:
    return f"SAL-{date.today().strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"


def serialize_sale(sale: Sale) -> SaleOut:
    return SaleOut(
        id=sale.id,
        sale_number=sale.sale_number,
        customer_id=sale.customer_id,
        customer_name=sale.customer.name if sale.customer else None,
        quotation_id=sale.quotation_id,
        sale_date=sale.sale_date,
        total_amount=sale.total_amount,
        payment_status=sale.payment_status,
        notes=sale.notes,
        created_at=sale.created_at,
        items=sale.items,
    )


@router.get("", response_model=list[SaleOut])
def list_sales(
    q: str | None = Query(default=None, description="Search by sale number or customer name"),
    customer_id: int | None = Query(default=None),
    payment_status: str | None = Query(default=None),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(get_current_user),
):
    stmt = (
        select(Sale)
        .where(Sale.organization_id == org_id)
        .options(selectinload(Sale.customer), selectinload(Sale.items))
    )
    if customer_id is not None:
        stmt = stmt.where(Sale.customer_id == customer_id)
    if payment_status:
        stmt = stmt.where(Sale.payment_status == payment_status)
    if start_date:
        stmt = stmt.where(Sale.sale_date >= start_date)
    if end_date:
        stmt = stmt.where(Sale.sale_date <= end_date)
    if q and q.strip():
        term = f"%{q.strip()}%"
        stmt = stmt.join(Customer).where(
            or_(Sale.sale_number.ilike(term), Customer.name.ilike(term), Customer.email.ilike(term))
        )
    stmt = stmt.order_by(Sale.sale_date.desc(), Sale.id.desc())
    sales = list(db.scalars(stmt).unique().all())
    return [serialize_sale(s) for s in sales]


@router.post("", response_model=SaleOut, status_code=status.HTTP_201_CREATED)
def create_sale(
    payload: SaleCreate,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    customer = db.scalar(
        select(Customer).where(Customer.id == payload.customer_id, Customer.organization_id == org_id)
    )
    if not customer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")

    sale_items: list[SaleItem] = []
    total_amount = 0.0

    for item in payload.items:
        product = (
            db.scalar(select(Product).where(Product.id == item.product_id, Product.organization_id == org_id))
            if item.product_id
            else None
        )
        if item.product_id and not product:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Product ID {item.product_id} not found.")

        product_name = item.product_name or (product.name if product else None)
        if not product_name:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Each item requires product_id or product_name.")

        unit_price = item.unit_price if item.unit_price is not None else (product.unit_price if product else None)
        if unit_price is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Each item requires unit_price.")

        if product:
            product.stock_qty = max(0, product.stock_qty - item.quantity)

        line_total = round(unit_price * item.quantity, 2)
        total_amount += line_total
        sale_items.append(
            SaleItem(
                product_id=product.id if product else None,
                product_name=product_name,
                quantity=item.quantity,
                unit_price=round(unit_price, 2),
                line_total=line_total,
            )
        )

    sale = Sale(
        organization_id=org_id,
        sale_number=generate_sale_number(),
        customer_id=customer.id,
        sale_date=payload.sale_date or date.today(),
        total_amount=round(total_amount, 2),
        payment_status=payload.payment_status,
        notes=payload.notes.strip() if payload.notes else None,
        created_by=current_user.id,
        items=sale_items,
    )
    db.add(sale)
    db.commit()
    db.refresh(sale)
    sale = db.scalar(
        select(Sale).options(selectinload(Sale.customer), selectinload(Sale.items)).where(Sale.id == sale.id)
    )
    record_activity(
        db,
        org_id,
        current_user,
        "create",
        "sale",
        sale.id,
        f"Recorded sale {sale.sale_number} for {customer.name} (₹{sale.total_amount:,.2f})",
    )
    return serialize_sale(sale)


@router.patch("/{sale_id}", response_model=SaleOut)
def update_sale(
    sale_id: int,
    payload: SaleUpdate,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    sale = db.scalar(
        select(Sale)
        .where(Sale.id == sale_id, Sale.organization_id == org_id)
        .options(selectinload(Sale.customer), selectinload(Sale.items))
    )
    if not sale:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sale not found.")

    if payload.payment_status is not None:
        sale.payment_status = payload.payment_status
    if payload.notes is not None:
        sale.notes = payload.notes.strip() or None
    if payload.sale_date is not None:
        sale.sale_date = payload.sale_date

    db.commit()
    db.refresh(sale)
    record_activity(db, org_id, current_user, "update", "sale", sale.id, f"Updated sale {sale.sale_number}")
    return serialize_sale(sale)


@router.delete("/{sale_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_sale(
    sale_id: int,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    sale = db.scalar(select(Sale).where(Sale.id == sale_id, Sale.organization_id == org_id))
    if not sale:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sale not found.")
    num = sale.sale_number
    db.delete(sale)
    db.commit()
    record_activity(db, org_id, current_user, "delete", "sale", sale_id, f"Deleted sale {num}")
