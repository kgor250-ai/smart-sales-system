from collections import defaultdict
from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.auth import get_active_org_id, get_current_user
from app.database import get_db
from app.models import Sale, User
from app.routers.dashboard import resolve_date_range
from app.schemas import (
    FallingSalesAlert,
    ForecastDashboardOut,
    ForecastPoint,
    ProductDemandEstimate,
)

router = APIRouter(prefix="/api/forecasting", tags=["Forecasting"])


def _period_key(d: date, granularity: str) -> str:
    return d.strftime("%Y-%m") if granularity == "monthly" else d.isoformat()


def _next_period_keys(last_key: str, granularity: str, horizon: int) -> list[str]:
    keys: list[str] = []
    if granularity == "monthly":
        year, month = map(int, last_key.split("-"))
        for _ in range(horizon):
            month += 1
            if month > 12:
                month = 1
                year += 1
            keys.append(f"{year:04d}-{month:02d}")
    else:
        cur = date.fromisoformat(last_key)
        for i in range(1, horizon + 1):
            keys.append((cur + timedelta(days=i)).isoformat())
    return keys


def _linear_forecast(values: list[float], steps: int) -> list[float]:
    n = len(values)
    if n == 0:
        return [0.0] * steps
    if n == 1:
        return [max(0.0, round(values[0], 2))] * steps

    x_mean = (n - 1) / 2.0
    y_mean = sum(values) / n
    denom = sum((i - x_mean) ** 2 for i in range(n))
    slope = sum((i - x_mean) * (values[i] - y_mean) for i in range(n)) / denom if denom else 0.0
    intercept = y_mean - slope * x_mean
    recent_avg = sum(values[-min(3, n):]) / min(3, n)

    preds: list[float] = []
    for k in range(n, n + steps):
        trend_val = intercept + slope * k
        blended = 0.65 * trend_val + 0.35 * recent_avg
        preds.append(max(0.0, round(blended, 2)))
    return preds


@router.get("", response_model=ForecastDashboardOut)
def get_forecast_dashboard(
    granularity: Literal["daily", "monthly"] = Query(default="monthly"),
    preset: Literal[
        "all", "today", "yesterday", "7d", "30d", "this_month", "last_month", "this_year", "custom"
    ] = Query(default="all"),
    product_id: int | None = Query(default=None),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    horizon: int = Query(default=3, ge=1, le=12),
    decline_threshold_percent: float = Query(default=15.0, ge=1.0, le=90.0),
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(get_current_user),
):
    d_start, d_end = resolve_date_range(preset, start_date, end_date)
    stmt = (
        select(Sale)
        .where(Sale.organization_id == org_id)
        .options(selectinload(Sale.items))
        .order_by(Sale.sale_date.asc())
    )
    if d_start:
        stmt = stmt.where(Sale.sale_date >= d_start)
    if d_end:
        stmt = stmt.where(Sale.sale_date <= d_end)
    sales = list(db.scalars(stmt).unique().all())

    period_rev: dict[str, float] = defaultdict(float)
    period_qty: dict[str, int] = defaultdict(int)
    prod_qty: dict[tuple[int | None, str], int] = defaultdict(int)
    prod_rev: dict[tuple[int | None, str], float] = defaultdict(float)
    total_orders = 0

    for sale in sales:
        matched_items = [
            item for item in sale.items if product_id is None or item.product_id == product_id
        ]
        if product_id is not None and not matched_items:
            continue
        total_orders += 1
        pk = _period_key(sale.sale_date, granularity)
        if product_id is None:
            period_rev[pk] += sale.total_amount
            period_qty[pk] += sum(i.quantity for i in sale.items)
        else:
            period_rev[pk] += sum(i.line_total for i in matched_items)
            period_qty[pk] += sum(i.quantity for i in matched_items)

        for item in matched_items:
            key = (item.product_id, item.product_name)
            prod_qty[key] += item.quantity
            prod_rev[key] += item.line_total

    sorted_periods = sorted(period_rev.keys())
    insufficient_data = len(sorted_periods) < 3
    limitations_note = (
        "Insufficient data to generate reliable insights. At least 3 historical periods are required."
        if insufficient_data
        else "Forecasts use historical linear-trend and moving-average blending. External seasonality or promotions are not modeled."
    )

    series: list[ForecastPoint] = [
        ForecastPoint(
            period=pk,
            revenue=round(period_rev[pk], 2),
            quantity=period_qty[pk],
            is_forecast=False,
        )
        for pk in sorted_periods
    ]

    if sorted_periods:
        rev_preds = _linear_forecast([period_rev[pk] for pk in sorted_periods], horizon)
        qty_preds = _linear_forecast([float(period_qty[pk]) for pk in sorted_periods], horizon)
        future_keys = _next_period_keys(sorted_periods[-1], granularity, horizon)
        for fk, r_pred, q_pred in zip(future_keys, rev_preds, qty_preds):
            series.append(
                ForecastPoint(
                    period=fk,
                    revenue=r_pred,
                    quantity=int(round(q_pred)),
                    is_forecast=True,
                )
            )

    num_periods = max(1, len(sorted_periods))
    product_demand = [
        ProductDemandEstimate(
            product_id=pid,
            product_name=pname,
            historical_qty=qty,
            estimated_next_period_qty=max(1, int(round(qty / num_periods))),
            historical_revenue=round(prod_rev[(pid, pname)], 2),
        )
        for (pid, pname), qty in sorted(prod_qty.items(), key=lambda kv: kv[1], reverse=True)
    ]

    # Falling-sales alert: compare latest period against immediately preceding period
    if len(sorted_periods) >= 2:
        prev_p, curr_p = sorted_periods[-2], sorted_periods[-1]
        prev_r = round(period_rev[prev_p], 2)
        curr_r = round(period_rev[curr_p], 2)
        change_pct = round(((curr_r - prev_r) / prev_r) * 100.0, 2) if prev_r > 0 else None
        if change_pct is not None and change_pct <= -decline_threshold_percent:
            severity = "critical" if change_pct <= -(decline_threshold_percent * 2) else "warning"
            alert = FallingSalesAlert(
                has_alert=True,
                severity=severity,
                previous_period=prev_p,
                current_period=curr_p,
                previous_revenue=prev_r,
                current_revenue=curr_r,
                change_percent=change_pct,
                threshold_percent=decline_threshold_percent,
                message=f"Sales declined by {abs(change_pct):.1f}% in {curr_p} compared to {prev_p} (threshold: {decline_threshold_percent:.0f}%).",
            )
        else:
            alert = FallingSalesAlert(
                has_alert=False,
                severity="none",
                previous_period=prev_p,
                current_period=curr_p,
                previous_revenue=prev_r,
                current_revenue=curr_r,
                change_percent=change_pct,
                threshold_percent=decline_threshold_percent,
                message=f"Sales in {curr_p} are within acceptable range vs {prev_p}.",
            )
    else:
        alert = FallingSalesAlert(
            has_alert=False,
            severity="none",
            previous_period=None,
            current_period=sorted_periods[-1] if sorted_periods else None,
            previous_revenue=0.0,
            current_revenue=round(period_rev[sorted_periods[-1]], 2) if sorted_periods else 0.0,
            change_percent=None,
            threshold_percent=decline_threshold_percent,
            message="At least two historical periods are required to evaluate falling-sales alerts.",
        )

    return ForecastDashboardOut(
        granularity=granularity,
        insufficient_data=insufficient_data,
        limitations_note=limitations_note,
        total_historical_revenue=round(sum(period_rev.values()), 2),
        total_historical_orders=total_orders,
        series=series,
        product_demand=product_demand,
        falling_sales_alert=alert,
    )
