from datetime import date
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Customer, SegmentConfig
from app.schemas import CustomerSegmentItem, SegmentConfigOut


def get_or_create_segment_config(db: Session, org_id: int = 1) -> SegmentConfig:
    config = db.scalar(
        select(SegmentConfig)
        .where(SegmentConfig.organization_id == org_id)
        .order_by(SegmentConfig.id.asc())
        .limit(1)
    )
    if not config:
        config = SegmentConfig(organization_id=org_id)
        db.add(config)
        db.commit()
        db.refresh(config)
    return config


def compute_customer_segments(
    db: Session, segment_filter: str | None = None, org_id: int = 1
) -> tuple[SegmentConfigOut, dict[str, int], list[CustomerSegmentItem]]:
    config = get_or_create_segment_config(db, org_id=org_id)
    today = date.today()
    customers = list(
        db.scalars(
            select(Customer)
            .where(Customer.organization_id == org_id)
            .options(selectinload(Customer.sales))
            .order_by(Customer.id.asc())
        )
        .unique()
        .all()
    )

    counts = {"High-value": 0, "Regular": 0, "New": 0, "Inactive": 0}
    items: list[CustomerSegmentItem] = []

    for c in customers:
        order_count = len(c.sales)
        total_spend = round(sum(s.total_amount for s in c.sales), 2)
        last_purchase = max((s.sale_date for s in c.sales), default=None)
        recency_days = (today - last_purchase).days if last_purchase else None

        if order_count == 0:
            account_age = (today - c.created_at.date()).days
            if account_age <= config.new_customer_days:
                segment = "New"
                reason = f"Added {account_age}d ago; awaiting first purchase"
            else:
                segment = "Inactive"
                reason = "No purchases recorded"
        elif recency_days is not None and recency_days > config.inactive_days:
            segment = "Inactive"
            reason = f"Last purchase {recency_days}d ago (> {config.inactive_days}d inactive threshold)"
        elif total_spend >= config.high_value_min_spend or order_count >= config.high_value_min_orders:
            segment = "High-value"
            reason = f"₹{total_spend:,.2f} spend across {order_count} order(s)"
        elif order_count >= config.regular_min_orders:
            segment = "Regular"
            reason = f"{order_count} orders within active window"
        elif recency_days is not None and recency_days <= config.new_customer_days:
            segment = "New"
            reason = f"First purchase {recency_days}d ago (<= {config.new_customer_days}d)"
        else:
            segment = "Regular"
            reason = f"Active customer ({order_count} order)"

        counts[segment] += 1
        if segment_filter and segment_filter != "All" and segment != segment_filter:
            continue

        items.append(
            CustomerSegmentItem(
                customer_id=c.id,
                name=c.name,
                email=c.email,
                company=c.company,
                is_unsubscribed=c.is_unsubscribed,
                order_count=order_count,
                total_spend=total_spend,
                last_purchase_date=last_purchase,
                recency_days=recency_days,
                segment=segment,
                reason=reason,
            )
        )

    return SegmentConfigOut.model_validate(config), counts, items
