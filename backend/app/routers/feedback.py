import re
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_active_org_id, get_current_user, require_roles
from app.database import get_db
from app.models import Customer, Feedback, Product, User
from app.schemas import FeedbackCreate, FeedbackOut, FeedbackReviewUpdate, FeedbackSummaryOut
from app.services.events import record_activity

router = APIRouter(prefix="/api/feedback", tags=["Feedback"])

POSITIVE_WORDS = {
    "good", "great", "excellent", "awesome", "amazing", "fast", "helpful",
    "love", "loved", "happy", "satisfied", "smooth", "reliable", "best",
    "impressed", "recommend", "quick", "friendly", "quality", "perfect", "easy",
}
NEGATIVE_WORDS = {
    "bad", "poor", "terrible", "awful", "slow", "broken", "hate", "hated",
    "unhappy", "disappointed", "issue", "problem", "delay", "delayed", "worst",
    "expensive", "rude", "defective", "damaged", "late", "unhelpful", "confusing",
}
NEGATIONS = {"not", "no", "never", "neither", "hardly", "barely", "dont", "don't"}


def classify_sentiment(comment: str, rating: int | None = None) -> tuple[str, float, bool]:
    tokens = re.findall(r"[a-z']+", comment.lower())
    pos = 0.0
    neg = 0.0
    for idx, tok in enumerate(tokens):
        negated = idx > 0 and tokens[idx - 1] in NEGATIONS
        if tok in POSITIVE_WORDS:
            if negated:
                neg += 1.0
            else:
                pos += 1.0
        elif tok in NEGATIVE_WORDS:
            if negated:
                pos += 0.6
            else:
                neg += 1.0

    # Gentle rating signal if provided
    if rating is not None:
        if rating >= 4:
            pos += 0.5
        elif rating <= 2:
            neg += 0.5

    total = pos + neg
    if total == 0:
        return "Uncertain", 0.40, True

    margin = abs(pos - neg) / total
    confidence = round(min(0.98, 0.50 + 0.45 * margin), 2)

    if confidence < 0.65 or pos == neg:
        return "Uncertain", confidence, True
    if pos > neg:
        return "Positive", confidence, False
    return "Negative", confidence, False


@router.get("", response_model=FeedbackSummaryOut)
def list_feedback(
    sentiment: str | None = Query(default=None),
    needs_review_only: bool = Query(default=False),
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    _: User = Depends(get_current_user),
):
    all_items = list(
        db.scalars(
            select(Feedback)
            .where(Feedback.organization_id == org_id)
            .order_by(Feedback.created_at.desc(), Feedback.id.desc())
        ).all()
    )
    positive = sum(1 for f in all_items if f.final_sentiment == "Positive")
    negative = sum(1 for f in all_items if f.final_sentiment == "Negative")
    uncertain = sum(1 for f in all_items if f.final_sentiment == "Uncertain")
    needs_review_count = sum(1 for f in all_items if f.needs_review)

    filtered = all_items
    if sentiment:
        filtered = [f for f in filtered if f.final_sentiment == sentiment]
    if needs_review_only:
        filtered = [f for f in filtered if f.needs_review]

    return FeedbackSummaryOut(
        total=len(all_items),
        positive=positive,
        negative=negative,
        uncertain=uncertain,
        needs_review_count=needs_review_count,
        items=[FeedbackOut.model_validate(f) for f in filtered],
    )


@router.post("", response_model=FeedbackOut, status_code=status.HTTP_201_CREATED)
def submit_feedback(
    payload: FeedbackCreate,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(get_current_user),
):
    if payload.customer_id is not None and not db.scalar(
        select(Customer).where(Customer.id == payload.customer_id, Customer.organization_id == org_id)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")
    if payload.product_id is not None and not db.scalar(
        select(Product).where(Product.id == payload.product_id, Product.organization_id == org_id)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Product not found.")

    predicted, confidence, needs_review = classify_sentiment(payload.comment, payload.rating)
    fb = Feedback(
        organization_id=org_id,
        customer_id=payload.customer_id,
        customer_name=payload.customer_name.strip(),
        product_id=payload.product_id,
        rating=payload.rating,
        comment=payload.comment.strip(),
        predicted_sentiment=predicted,
        confidence=confidence,
        final_sentiment=predicted,
        needs_review=needs_review,
    )
    db.add(fb)
    db.commit()
    db.refresh(fb)
    record_activity(
        db, org_id, current_user, "create", "feedback", fb.id,
        f"Logged {fb.predicted_sentiment} feedback from {fb.customer_name}",
    )
    return fb


@router.patch("/{feedback_id}/review", response_model=FeedbackOut)
def review_feedback(
    feedback_id: int,
    payload: FeedbackReviewUpdate,
    db: Session = Depends(get_db),
    org_id: int = Depends(get_active_org_id),
    current_user: User = Depends(require_roles("admin", "marketing")),
):
    fb = db.scalar(
        select(Feedback).where(Feedback.id == feedback_id, Feedback.organization_id == org_id)
    )
    if not fb:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feedback not found.")

    fb.final_sentiment = payload.final_sentiment
    fb.needs_review = False
    fb.reviewed_by = current_user.id
    db.commit()
    db.refresh(fb)
    record_activity(
        db, org_id, current_user, "review", "feedback", fb.id,
        f"Reviewed feedback #{fb.id} as {fb.final_sentiment}",
    )
    return fb
