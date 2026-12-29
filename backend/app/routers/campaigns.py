import base64
import smtplib
import uuid
from datetime import datetime, timezone
from email.message import EmailMessage

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.auth import get_active_org_id, require_roles
from app.config import get_settings
from app.database import get_db
from app.models import Campaign, CampaignRecipient, Customer, Organization, User
from app.schemas import CampaignCreate, CampaignOut, CampaignPreviewOut
from app.services.events import record_activity
from app.services.segmentation import compute_customer_segments

router = APIRouter(prefix="/api/campaigns", tags=["Campaigns"])
settings = get_settings()

# 1x1 transparent GIF
TRACKING_GIF = base64.b64decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7")


def _eligible_for_segment(db: Session, target_segment: str, org_id: int):
    _, _, segmented = compute_customer_segments(db, segment_filter=target_segment, org_id=org_id)
    eligible = [c for c in segmented if not c.is_unsubscribed]
    excluded_count = len(segmented) - len(eligible)
    return eligible, excluded_count


@router.get("", response_model=list[CampaignOut])
def list_campaigns(
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(require_roles("admin", "marketing")),
):
    stmt = (
        select(Campaign)
        .where(Campaign.organization_id == org_id)
        .options(selectinload(Campaign.recipients))
        .order_by(Campaign.created_at.desc(), Campaign.id.desc())
    )
    return list(db.scalars(stmt).unique().all())


@router.get("/preview", response_model=CampaignPreviewOut)
def preview_campaign_recipients(
    target_segment: str = Query(default="All"),
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(require_roles("admin", "marketing")),
):
    eligible, excluded_count = _eligible_for_segment(db, target_segment, org_id)
    return CampaignPreviewOut(
        target_segment=target_segment,
        eligible_count=len(eligible),
        excluded_unsubscribed_count=excluded_count,
        eligible_customers=eligible,
    )


@router.post("", response_model=CampaignOut, status_code=status.HTTP_201_CREATED)
def create_campaign(
    payload: CampaignCreate,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "marketing")),
):
    campaign = Campaign(
        organization_id=org_id,
        name=payload.name.strip(),
        subject=payload.subject.strip(),
        message=payload.message.strip(),
        target_segment=payload.target_segment,
        cta_url=payload.cta_url.strip() if payload.cta_url else None,
        status="Draft",
        created_by=current_user.id,
    )
    db.add(campaign)
    db.commit()
    db.refresh(campaign)
    record_activity(db, org_id, current_user, "create", "campaign", campaign.id, f"Created campaign {campaign.name}")
    return campaign


@router.post("/{campaign_id}/send", response_model=CampaignOut)
def send_campaign(
    campaign_id: int,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "marketing")),
):
    campaign = db.scalar(
        select(Campaign)
        .options(selectinload(Campaign.recipients))
        .where(Campaign.id == campaign_id, Campaign.organization_id == org_id)
    )
    if not campaign:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Campaign not found.")
    if campaign.status == "Sent":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Campaign has already been sent.")

    eligible, _ = _eligible_for_segment(db, campaign.target_segment, org_id)
    if not eligible:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No eligible subscribed customers found in the selected segment.",
        )

    org = db.get(Organization, org_id)
    is_demo = bool(org and org.is_demo)
    now = datetime.now(timezone.utc)
    delivery_mode = "demo_disabled" if is_demo else ("sent" if settings.SMTP_HOST else "not_configured")

    for cust in eligible:
        token = uuid.uuid4().hex
        if settings.SMTP_HOST and not is_demo:
            msg = EmailMessage()
            msg["Subject"] = campaign.subject
            msg["From"] = settings.SMTP_FROM
            msg["To"] = cust.email
            msg.set_content(f"{campaign.message}\n\nUnsubscribe token: {token}")
            try:
                with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as server:
                    server.starttls()
                    if settings.SMTP_USER and settings.SMTP_PASSWORD:
                        server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                    server.send_message(msg)
            except Exception as exc:
                raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"SMTP failed: {exc}") from exc

        campaign.recipients.append(
            CampaignRecipient(
                customer_id=cust.customer_id,
                recipient_email=cust.email,
                tracking_token=token,
                delivery_status=delivery_mode,
                sent_at=now,
            )
        )

    campaign.status = "Sent"
    campaign.sent_count = len(eligible)
    campaign.sent_at = now
    db.commit()
    db.refresh(campaign)
    record_activity(
        db, org_id, current_user, "send", "campaign", campaign.id,
        f"Campaign '{campaign.name}' processed for {len(eligible)} recipients ({delivery_mode})",
    )
    return campaign


@router.get("/track/open/{token}")
def track_open(token: str, db: Session = Depends(get_db)):
    recipient = db.scalar(
        select(CampaignRecipient)
        .options(selectinload(CampaignRecipient.campaign))
        .where(CampaignRecipient.tracking_token == token)
    )
    if recipient and recipient.opened_at is None:
        recipient.opened_at = datetime.now(timezone.utc)
        recipient.campaign.open_count += 1
        db.commit()
    return Response(content=TRACKING_GIF, media_type="image/gif")


@router.get("/track/click/{token}")
def track_click(token: str, db: Session = Depends(get_db)):
    recipient = db.scalar(
        select(CampaignRecipient)
        .options(selectinload(CampaignRecipient.campaign))
        .where(CampaignRecipient.tracking_token == token)
    )
    if not recipient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invalid tracking token.")
    if recipient.clicked_at is None:
        recipient.clicked_at = datetime.now(timezone.utc)
        recipient.campaign.click_count += 1
        db.commit()
    if recipient.campaign.cta_url and (
        recipient.campaign.cta_url.startswith("https://")
        or recipient.campaign.cta_url.startswith("http://")
    ):
        return RedirectResponse(url=recipient.campaign.cta_url)
    return {"status": "clicked", "campaign_id": recipient.campaign_id}


@router.api_route("/unsubscribe/{token}", methods=["GET", "POST"])
def unsubscribe_by_token(token: str, db: Session = Depends(get_db)):
    recipient = db.scalar(select(CampaignRecipient).where(CampaignRecipient.tracking_token == token))
    if not recipient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invalid unsubscribe token.")
    customer = db.get(Customer, recipient.customer_id)
    if customer and not customer.is_unsubscribed:
        customer.is_unsubscribed = True
        customer.unsubscribed_at = datetime.now(timezone.utc)
        db.commit()
    return HTMLResponse(
        content="<html><body><h3>You have been unsubscribed from future marketing emails.</h3></body></html>"
    )


@router.post("/customers/{customer_id}/resubscribe")
def resubscribe_customer(
    customer_id: int,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(require_roles("admin", "marketing")),
):
    customer = db.scalar(
        select(Customer).where(Customer.id == customer_id, Customer.organization_id == org_id)
    )
    if not customer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")
    customer.is_unsubscribed = False
    customer.unsubscribed_at = None
    db.commit()
    return {"status": "subscribed", "customer_id": customer_id}
