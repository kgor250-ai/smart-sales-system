from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session

from app.auth import get_active_org_id, get_current_user, require_roles
from app.database import get_db
from app.models import Feedback, Product, QuotationItem, SaleItem, User
from app.schemas import ProductCreate, ProductOut, ProductUpdate
from app.services.events import record_activity

router = APIRouter(prefix="/api/products", tags=["Products"])


@router.get("", response_model=list[ProductOut])
def list_products(
    q: str | None = Query(default=None, description="Search by SKU, name, or category"),
    category: str | None = Query(default=None),
    active_only: bool = Query(default=False),
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(get_current_user),
):
    stmt = select(Product).where(Product.organization_id == org_id)
    if q and q.strip():
        term = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Product.sku.ilike(term),
                Product.name.ilike(term),
                Product.category.ilike(term),
            )
        )
    if category and category.strip():
        stmt = stmt.where(Product.category == category.strip())
    if active_only:
        stmt = stmt.where(Product.is_active.is_(True))
    stmt = stmt.order_by(Product.name.asc(), Product.id.asc())
    return list(db.scalars(stmt).all())


@router.post("", response_model=ProductOut, status_code=status.HTTP_201_CREATED)
def create_product(
    payload: ProductCreate,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    sku = payload.sku.strip().upper()
    existing = db.scalar(select(Product).where(Product.sku == sku))
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A product with this SKU already exists.")

    product = Product(
        organization_id=org_id,
        sku=sku,
        name=payload.name.strip(),
        category=payload.category.strip() or "General",
        unit_price=round(payload.unit_price, 2),
        stock_qty=payload.stock_qty,
        description=payload.description.strip() if payload.description else None,
        is_active=payload.is_active,
    )
    db.add(product)
    db.commit()
    db.refresh(product)
    record_activity(db, org_id, current_user, "create", "product", product.id, f"Added product {product.name} ({product.sku})")
    return product


@router.patch("/{product_id}", response_model=ProductOut)
def update_product(
    product_id: int,
    payload: ProductUpdate,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    product = db.scalar(
        select(Product).where(Product.id == product_id, Product.organization_id == org_id)
    )
    if not product:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Product not found.")

    if payload.sku is not None:
        new_sku = payload.sku.strip().upper()
        conflict = db.scalar(select(Product).where(Product.sku == new_sku, Product.id != product_id))
        if conflict:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Another product already uses this SKU.")
        product.sku = new_sku

    if payload.name is not None:
        product.name = payload.name.strip()
    if payload.category is not None:
        product.category = payload.category.strip() or "General"
    if payload.unit_price is not None:
        product.unit_price = round(payload.unit_price, 2)
    if payload.stock_qty is not None:
        product.stock_qty = payload.stock_qty
    if payload.description is not None:
        product.description = payload.description.strip() or None
    if payload.is_active is not None:
        product.is_active = payload.is_active

    db.commit()
    db.refresh(product)
    record_activity(db, org_id, current_user, "update", "product", product.id, f"Updated product {product.name}")
    return product


@router.delete("/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_product(
    product_id: int,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    product = db.scalar(
        select(Product).where(Product.id == product_id, Product.organization_id == org_id)
    )
    if not product:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Product not found.")
    name = product.name
    db.execute(update(SaleItem).where(SaleItem.product_id == product_id).values(product_id=None))
    db.execute(update(QuotationItem).where(QuotationItem.product_id == product_id).values(product_id=None))
    db.execute(update(Feedback).where(Feedback.product_id == product_id).values(product_id=None))
    db.delete(product)
    db.commit()
    record_activity(db, org_id, current_user, "delete", "product", product_id, f"Deleted product {name}")
