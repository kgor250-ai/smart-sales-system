from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.auth import get_active_org_id, get_current_user, require_roles
from app.database import get_db
from app.models import User
from app.schemas import SegmentConfigOut, SegmentConfigUpdate, SegmentationSummaryOut
from app.services.events import record_activity
from app.services.segmentation import compute_customer_segments, get_or_create_segment_config

router = APIRouter(prefix="/api/segments", tags=["Segmentation"])


@router.get("", response_model=SegmentationSummaryOut)
def get_segments(
    segment: str | None = Query(default=None, description="Filter by High-value, Regular, New, or Inactive"),
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(get_current_user),
):
    config, counts, customers = compute_customer_segments(db, segment_filter=segment, org_id=org_id)
    return SegmentationSummaryOut(config=config, counts=counts, customers=customers)


@router.put("/config", response_model=SegmentConfigOut)
def update_segment_config(
    payload: SegmentConfigUpdate,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "marketing")),
):
    config = get_or_create_segment_config(db, org_id=org_id)
    if payload.high_value_min_spend is not None:
        config.high_value_min_spend = payload.high_value_min_spend
    if payload.high_value_min_orders is not None:
        config.high_value_min_orders = payload.high_value_min_orders
    if payload.regular_min_orders is not None:
        config.regular_min_orders = payload.regular_min_orders
    if payload.inactive_days is not None:
        config.inactive_days = payload.inactive_days
    if payload.new_customer_days is not None:
        config.new_customer_days = payload.new_customer_days

    db.commit()
    db.refresh(config)
    record_activity(db, org_id, current_user, "update", "segment_config", config.id, "Updated customer segmentation rules")
    return SegmentConfigOut.model_validate(config)
