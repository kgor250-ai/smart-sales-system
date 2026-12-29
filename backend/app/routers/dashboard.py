import asyncio
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import decode_token, get_active_org_id, get_current_user
from app.database import get_db
from app.models import (
    ActivityLog,
    Campaign,
    Customer,
    Feedback,
    Notification,
    Organization,
    Product,
    Quotation,
    Sale,
    User,
)
from app.schemas import ActivityLogOut, DashboardSummaryOut, NotificationOut, OrganizationOut
from app.services.events import event_bus
from app.services.segmentation import compute_customer_segments

router = APIRouter(tags=["Dashboard & Realtime"])


def resolve_date_range(
    preset: str, start_date: date | None, end_date: date | None
) -> tuple[date | None, date | None]:
    today = date.today()
    if preset == "today":
        return today, today
    if preset == "yesterday":
        y = today - timedelta(days=1)
        return y, y
    if preset == "7d":
        return today - timedelta(days=6), today
    if preset == "30d":
        return today - timedelta(days=29), today
    if preset == "this_month":
        return today.replace(day=1), today
    if preset == "last_month":
        first_this = today.replace(day=1)
        last_prev = first_this - timedelta(days=1)
        return last_prev.replace(day=1), last_prev
    if preset == "this_year":
        return today.replace(month=1, day=1), today
    if preset == "custom":
        return start_date, end_date
    return None, None


@router.get("/api/organizations", response_model=list[OrganizationOut])
def list_organizations(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    return list(db.scalars(select(Organization).order_by(Organization.id.asc())).all())


@router.get("/api/dashboard/summary", response_model=DashboardSummaryOut)
def get_dashboard_summary(
    preset: Literal[
        "all", "today", "yesterday", "7d", "30d", "this_month", "last_month", "this_year", "custom"
    ] = Query(default="all"),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
):
    org = db.get(Organization, org_id)
    d_start, d_end = resolve_date_range(preset, start_date, end_date)

    sales_stmt = select(Sale).where(Sale.organization_id == org_id)
    if d_start:
        sales_stmt = sales_stmt.where(Sale.sale_date >= d_start)
    if d_end:
        sales_stmt = sales_stmt.where(Sale.sale_date <= d_end)
    sales = list(db.scalars(sales_stmt).all())

    total_revenue = round(sum(s.total_amount for s in sales), 2)
    total_sales = len(sales)
    average_order_value = round(total_revenue / total_sales, 2) if total_sales > 0 else 0.0

    # Monthly growth: current calendar month vs previous calendar month
    today = date.today()
    cur_m_start = today.replace(day=1)
    prev_m_end = cur_m_start - timedelta(days=1)
    prev_m_start = prev_m_end.replace(day=1)

    cur_m_rev = (
        db.scalar(
            select(func.coalesce(func.sum(Sale.total_amount), 0.0)).where(
                Sale.organization_id == org_id,
                Sale.sale_date >= cur_m_start,
                Sale.sale_date <= today,
            )
        )
        or 0.0
    )
    prev_m_rev = (
        db.scalar(
            select(func.coalesce(func.sum(Sale.total_amount), 0.0)).where(
                Sale.organization_id == org_id,
                Sale.sale_date >= prev_m_start,
                Sale.sale_date <= prev_m_end,
            )
        )
        or 0.0
    )
    monthly_growth = (
        round(((cur_m_rev - prev_m_rev) / prev_m_rev) * 100.0, 1) if prev_m_rev > 0 else None
    )

    total_customers = (
        db.scalar(select(func.count(Customer.id)).where(Customer.organization_id == org_id)) or 0
    )
    total_products = (
        db.scalar(select(func.count(Product.id)).where(Product.organization_id == org_id)) or 0
    )

    q_stmt = select(Quotation).where(Quotation.organization_id == org_id)
    if d_start:
        q_stmt = q_stmt.where(Quotation.created_at >= datetime.combine(d_start, time.min, timezone.utc))
    if d_end:
        q_stmt = q_stmt.where(Quotation.created_at <= datetime.combine(d_end, time.max, timezone.utc))
    quotations = list(db.scalars(q_stmt).all())
    pending_q = [q for q in quotations if q.status == "Pending"]
    won_q = [q for q in quotations if q.status == "Won"]
    lost_q = [q for q in quotations if q.status == "Lost"]
    closed_total = len(won_q) + len(lost_q)
    conversion_rate = round((len(won_q) / closed_total) * 100.0, 1) if closed_total > 0 else None

    _, counts, _ = compute_customer_segments(db, org_id=org_id)
    inactive_customers = counts.get("Inactive", 0)
    active_customers = total_customers - inactive_customers

    c_stmt = select(Campaign).where(Campaign.organization_id == org_id)
    if d_start:
        c_stmt = c_stmt.where(Campaign.created_at >= datetime.combine(d_start, time.min, timezone.utc))
    if d_end:
        c_stmt = c_stmt.where(Campaign.created_at <= datetime.combine(d_end, time.max, timezone.utc))
    campaigns = list(db.scalars(c_stmt).all())
    campaign_sent = sum(c.sent_count for c in campaigns)
    campaign_opens = sum(c.open_count for c in campaigns)
    campaign_clicks = sum(c.click_count for c in campaigns)

    f_stmt = select(Feedback).where(Feedback.organization_id == org_id)
    if d_start:
        f_stmt = f_stmt.where(Feedback.created_at >= datetime.combine(d_start, time.min, timezone.utc))
    if d_end:
        f_stmt = f_stmt.where(Feedback.created_at <= datetime.combine(d_end, time.max, timezone.utc))
    fbs = list(db.scalars(f_stmt).all())
    pos_fb = sum(1 for f in fbs if f.final_sentiment == "Positive")
    csat = round((pos_fb / len(fbs)) * 100.0, 1) if fbs else None

    activities = list(
        db.scalars(
            select(ActivityLog)
            .where(ActivityLog.organization_id == org_id)
            .order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
            .limit(12)
        ).all()
    )

    return DashboardSummaryOut(
        organization_id=org_id,
        is_demo=bool(org.is_demo) if org else False,
        total_revenue=total_revenue,
        total_customers=total_customers,
        total_products=total_products,
        total_sales=total_sales,
        pending_quotations=len(pending_q),
        pending_quotation_value=round(sum(q.total_amount for q in pending_q), 2),
        won_quotations=len(won_q),
        won_quotation_value=round(sum(q.total_amount for q in won_q), 2),
        lost_quotations=len(lost_q),
        lost_quotation_value=round(sum(q.total_amount for q in lost_q), 2),
        conversion_rate=conversion_rate,
        average_order_value=average_order_value,
        monthly_growth=monthly_growth,
        active_customers=active_customers,
        inactive_customers=inactive_customers,
        campaign_sent=campaign_sent,
        campaign_opens=campaign_opens,
        campaign_clicks=campaign_clicks,
        customer_satisfaction_percent=csat,
        recent_activities=[ActivityLogOut.model_validate(a) for a in activities],
    )


@router.get("/api/events/stream")
async def stream_events(token: str = Query(...), db: Session = Depends(get_db)):
    try:
        payload = decode_token(token)
        sub = payload.get("sub")
        user = db.get(User, int(sub)) if sub else None
        if not user or not user.is_active:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Inactive user.")
    except HTTPException as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid stream token.") from exc

    event_bus.set_loop(asyncio.get_running_loop())
    queue = event_bus.subscribe()

    async def event_generator():
        try:
            yield 'data: {"type":"connected"}\n\n'
            while True:
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=25.0)
                    yield f"data: {msg}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            event_bus.unsubscribe(queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/api/notifications", response_model=list[NotificationOut])
def list_notifications(
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(get_current_user),
):
    return list(
        db.scalars(
            select(Notification)
            .where(Notification.organization_id == org_id)
            .order_by(Notification.is_read.asc(), Notification.created_at.desc(), Notification.id.desc())
            .limit(50)
        ).all()
    )


@router.patch("/api/notifications/{notification_id}/read", response_model=NotificationOut)
def mark_notification_read(
    notification_id: int,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(get_current_user),
):
    notif = db.scalar(
        select(Notification).where(
            Notification.id == notification_id, Notification.organization_id == org_id
        )
    )
    if not notif:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    notif.is_read = True
    db.commit()
    db.refresh(notif)
    return notif
