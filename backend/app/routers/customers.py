from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, or_, select, update
from sqlalchemy.orm import Session

from app.auth import get_active_org_id, get_current_user, require_roles
from app.database import get_db
from app.models import CampaignRecipient, Customer, Feedback, User
from app.schemas import CustomerCreate, CustomerOut, CustomerUpdate
from app.services.events import record_activity

router = APIRouter(prefix="/api/customers", tags=["Customers"])


@router.get("", response_model=list[CustomerOut])
def list_customers(
    q: str | None = Query(default=None, description="Search by name, email, phone, or company"),
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(get_current_user),
):
    stmt = select(Customer).where(Customer.organization_id == org_id)
    if q and q.strip():
        term = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Customer.name.ilike(term),
                Customer.email.ilike(term),
                Customer.phone.ilike(term),
                Customer.company.ilike(term),
            )
        )
    stmt = stmt.order_by(Customer.created_at.desc(), Customer.id.desc())
    return list(db.scalars(stmt).all())


@router.get("/{customer_id}", response_model=CustomerOut)
def get_customer(
    customer_id: int,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(get_current_user),
):
    customer = db.scalar(
        select(Customer).where(Customer.id == customer_id, Customer.organization_id == org_id)
    )
    if not customer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")
    return customer


@router.post("", response_model=CustomerOut, status_code=status.HTTP_201_CREATED)
def create_customer(
    payload: CustomerCreate,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    email = payload.email.lower().strip()
    existing = db.scalar(select(Customer).where(Customer.email == email))
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A customer with this email already exists.")

    customer = Customer(
        organization_id=org_id,
        name=payload.name.strip(),
        email=email,
        phone=payload.phone.strip() if payload.phone else None,
        company=payload.company.strip() if payload.company else None,
        address=payload.address.strip() if payload.address else None,
        notes=payload.notes.strip() if payload.notes else None,
        created_by=current_user.id,
    )
    db.add(customer)
    db.commit()
    db.refresh(customer)
    record_activity(db, org_id, current_user, "create", "customer", customer.id, f"Added customer {customer.name}")
    return customer


@router.patch("/{customer_id}", response_model=CustomerOut)
def update_customer(
    customer_id: int,
    payload: CustomerUpdate,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    customer = db.scalar(
        select(Customer).where(Customer.id == customer_id, Customer.organization_id == org_id)
    )
    if not customer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")

    if payload.email is not None:
        new_email = payload.email.lower().strip()
        conflict = db.scalar(select(Customer).where(Customer.email == new_email, Customer.id != customer_id))
        if conflict:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Another customer already uses this email.")
        customer.email = new_email

    if payload.name is not None:
        customer.name = payload.name.strip()
    if payload.phone is not None:
        customer.phone = payload.phone.strip() or None
    if payload.company is not None:
        customer.company = payload.company.strip() or None
    if payload.address is not None:
        customer.address = payload.address.strip() or None
    if payload.notes is not None:
        customer.notes = payload.notes.strip() or None

    db.commit()
    db.refresh(customer)
    record_activity(db, org_id, current_user, "update", "customer", customer.id, f"Updated customer {customer.name}")
    return customer


@router.delete("/{customer_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_customer(
    customer_id: int,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "sales")),
):
    customer = db.scalar(
        select(Customer).where(Customer.id == customer_id, Customer.organization_id == org_id)
    )
    if not customer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")
    name = customer.name
    db.execute(delete(CampaignRecipient).where(CampaignRecipient.customer_id == customer_id))
    db.execute(update(Feedback).where(Feedback.customer_id == customer_id).values(customer_id=None))
    db.delete(customer)
    db.commit()
    record_activity(db, org_id, current_user, "delete", "customer", customer_id, f"Deleted customer {name}")
