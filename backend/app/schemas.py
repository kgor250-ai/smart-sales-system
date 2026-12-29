import re
from datetime import date, datetime
from typing import Annotated, Literal
from pydantic import AfterValidator, BaseModel, ConfigDict, Field


_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _validate_email(v: str) -> str:
    v = v.strip().lower()
    if not _EMAIL_RE.match(v):
        raise ValueError("Invalid email address format.")
    return v


EmailAddress = Annotated[str, AfterValidator(_validate_email)]


RoleType = Literal["admin", "sales", "marketing"]
PaymentStatusType = Literal["Paid", "Pending", "Partial"]
QuoteStatusType = Literal["Pending", "Won", "Lost"]


# --- Auth & Users (Module 01) ---
class LoginRequest(BaseModel):
    email: EmailAddress
    password: str = Field(min_length=1)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: EmailAddress
    role: RoleType
    is_active: bool
    created_at: datetime


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class UserCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailAddress
    password: str = Field(min_length=6, max_length=128)
    role: RoleType = "sales"
    is_active: bool = True


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    role: RoleType | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=6, max_length=128)


# --- Customers (Module 02) ---
class CustomerBase(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    email: EmailAddress
    phone: str | None = Field(default=None, max_length=50)
    company: str | None = Field(default=None, max_length=150)
    address: str | None = None
    notes: str | None = None


class CustomerCreate(CustomerBase):
    pass


class CustomerUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=150)
    email: EmailAddress | None = None
    phone: str | None = Field(default=None, max_length=50)
    company: str | None = Field(default=None, max_length=150)
    address: str | None = None
    notes: str | None = None


class CustomerOut(CustomerBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    is_unsubscribed: bool = False
    created_at: datetime
    updated_at: datetime


# --- Products (Module 02) ---
class ProductBase(BaseModel):
    sku: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=180)
    category: str = Field(default="General", max_length=100)
    unit_price: float = Field(ge=0)
    stock_qty: int = Field(default=0, ge=0)
    description: str | None = None
    is_active: bool = True


class ProductCreate(ProductBase):
    pass


class ProductUpdate(BaseModel):
    sku: str | None = Field(default=None, min_length=1, max_length=64)
    name: str | None = Field(default=None, min_length=1, max_length=180)
    category: str | None = Field(default=None, max_length=100)
    unit_price: float | None = Field(default=None, ge=0)
    stock_qty: int | None = Field(default=None, ge=0)
    description: str | None = None
    is_active: bool | None = None


class ProductOut(ProductBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    updated_at: datetime


# --- Sales (Module 02) ---
class SaleItemIn(BaseModel):
    product_id: int | None = None
    product_name: str | None = None
    quantity: int = Field(gt=0)
    unit_price: float | None = Field(default=None, ge=0)


class SaleItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    product_id: int | None
    product_name: str
    quantity: int
    unit_price: float
    line_total: float


class SaleCreate(BaseModel):
    customer_id: int
    sale_date: date | None = None
    payment_status: PaymentStatusType = "Paid"
    notes: str | None = None
    items: list[SaleItemIn] = Field(min_length=1)


class SaleUpdate(BaseModel):
    payment_status: PaymentStatusType | None = None
    notes: str | None = None
    sale_date: date | None = None


class SaleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    sale_number: str
    customer_id: int
    customer_name: str | None = None
    quotation_id: int | None = None
    sale_date: date
    total_amount: float
    payment_status: PaymentStatusType
    notes: str | None
    created_at: datetime
    items: list[SaleItemOut] = []


# --- Import Preview & Commit (Module 02) ---
class ImportErrorItem(BaseModel):
    row: int
    field: str
    message: str


class ImportPreviewResponse(BaseModel):
    entity: Literal["customers", "products", "sales"]
    total_rows: int
    valid_count: int
    error_count: int
    duplicate_count: int
    errors: list[ImportErrorItem]
    duplicates: list[ImportErrorItem]
    valid_rows: list[dict]


class ImportCommitRequest(BaseModel):
    entity: Literal["customers", "products", "sales"]
    rows: list[dict]
    duplicate_strategy: Literal["skip", "update"] = "skip"


class ImportCommitResponse(BaseModel):
    inserted: int
    updated: int
    skipped: int


# --- Quotations & Follow-up (Module 03) ---
class QuotationItemIn(BaseModel):
    product_id: int | None = None
    product_name: str | None = None
    quantity: int = Field(gt=0)
    unit_price: float | None = Field(default=None, ge=0)
    discount_percent: float = Field(default=0.0, ge=0.0, le=100.0)


class QuotationItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    product_id: int | None
    product_name: str
    quantity: int
    unit_price: float
    discount_percent: float
    line_total: float


class QuotationCreate(BaseModel):
    customer_id: int
    discount_percent: float = Field(default=0.0, ge=0.0, le=100.0)
    valid_until: date | None = None
    follow_up_date: date | None = None
    follow_up_notes: str | None = None
    notes: str | None = None
    items: list[QuotationItemIn] = Field(min_length=1)


class QuotationUpdate(BaseModel):
    customer_id: int | None = None
    discount_percent: float | None = Field(default=None, ge=0.0, le=100.0)
    valid_until: date | None = None
    follow_up_date: date | None = None
    follow_up_notes: str | None = None
    notes: str | None = None
    items: list[QuotationItemIn] | None = None


class QuotationStatusUpdate(BaseModel):
    status: QuoteStatusType
    convert_to_sale: bool = False
    payment_status: PaymentStatusType = "Paid"


class SendQuotationEmailRequest(BaseModel):
    recipient_email: EmailAddress | None = None
    subject: str | None = None
    message: str | None = None


class EmailLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    quotation_id: int
    recipient_email: str
    subject: str
    body: str
    delivery_mode: str
    status: str
    sent_at: datetime


class QuotationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    quote_number: str
    customer_id: int
    customer_name: str | None = None
    customer_email: str | None = None
    status: QuoteStatusType
    subtotal: float
    discount_percent: float
    discount_amount: float
    total_amount: float
    valid_until: date | None
    follow_up_date: date | None
    follow_up_notes: str | None
    notes: str | None
    sent_at: datetime | None
    linked_sale_id: int | None = None
    created_at: datetime
    updated_at: datetime
    items: list[QuotationItemOut] = []
    email_logs: list[EmailLogOut] = []


# --- Customer Segmentation (Module 04) ---
SegmentType = Literal["High-value", "Regular", "New", "Inactive"]


class SegmentConfigOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    high_value_min_spend: float
    high_value_min_orders: int
    regular_min_orders: int
    inactive_days: int
    new_customer_days: int


class SegmentConfigUpdate(BaseModel):
    high_value_min_spend: float | None = Field(default=None, ge=0)
    high_value_min_orders: int | None = Field(default=None, ge=1)
    regular_min_orders: int | None = Field(default=None, ge=1)
    inactive_days: int | None = Field(default=None, ge=1)
    new_customer_days: int | None = Field(default=None, ge=1)


class CustomerSegmentItem(BaseModel):
    customer_id: int
    name: str
    email: str
    company: str | None
    is_unsubscribed: bool
    order_count: int
    total_spend: float
    last_purchase_date: date | None
    recency_days: int | None
    segment: SegmentType
    reason: str


class SegmentationSummaryOut(BaseModel):
    config: SegmentConfigOut
    counts: dict[str, int]
    customers: list[CustomerSegmentItem]


# --- Product Recommendation (Module 05) ---
class RecommendedProductOut(BaseModel):
    product_id: int
    sku: str
    name: str
    category: str
    unit_price: float
    score: float
    source: Literal["co-purchase", "popular-fallback"]
    evidence: str


class CustomerRecommendationsOut(BaseModel):
    customer_id: int
    customer_name: str
    purchased_products: list[str]
    recommendations: list[RecommendedProductOut]


# --- Email Campaigns (Module 06) ---
CampaignTargetSegment = Literal["All", "High-value", "Regular", "New", "Inactive"]


def _validate_http_url(v: str | None) -> str | None:
    if v is None:
        return None
    cleaned = v.strip()
    if not cleaned:
        return None
    if not (cleaned.startswith("https://") or cleaned.startswith("http://")):
        raise ValueError("URL must start with http:// or https://")
    return cleaned


HttpUrlOptional = Annotated[str | None, AfterValidator(_validate_http_url)]


class CampaignCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    subject: str = Field(min_length=2, max_length=255)
    message: str = Field(min_length=2)
    target_segment: CampaignTargetSegment = "All"
    cta_url: HttpUrlOptional = None


class CampaignRecipientOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    customer_id: int
    recipient_email: str
    tracking_token: str
    delivery_status: str
    opened_at: datetime | None
    clicked_at: datetime | None
    sent_at: datetime


class CampaignOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    subject: str
    message: str
    target_segment: str
    cta_url: str | None
    status: str
    sent_count: int
    open_count: int
    click_count: int
    sent_at: datetime | None
    created_at: datetime
    recipients: list[CampaignRecipientOut] = []


class CampaignPreviewOut(BaseModel):
    target_segment: str
    eligible_count: int
    excluded_unsubscribed_count: int
    eligible_customers: list[CustomerSegmentItem]


# --- Feedback Analysis (Module 07) ---
SentimentType = Literal["Positive", "Negative", "Uncertain"]


class FeedbackCreate(BaseModel):
    customer_id: int | None = None
    customer_name: str = Field(min_length=1, max_length=150)
    product_id: int | None = None
    rating: int | None = Field(default=None, ge=1, le=5)
    comment: str = Field(min_length=3)


class FeedbackReviewUpdate(BaseModel):
    final_sentiment: Literal["Positive", "Negative"]


class FeedbackOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    customer_id: int | None
    customer_name: str
    product_id: int | None
    rating: int | None
    comment: str
    predicted_sentiment: SentimentType
    confidence: float
    final_sentiment: SentimentType
    needs_review: bool
    created_at: datetime


class FeedbackSummaryOut(BaseModel):
    total: int
    positive: int
    negative: int
    uncertain: int
    needs_review_count: int
    items: list[FeedbackOut]


# --- Forecasting Dashboard (Module 08) ---
class ForecastPoint(BaseModel):
    period: str
    revenue: float
    quantity: int
    is_forecast: bool


class ProductDemandEstimate(BaseModel):
    product_id: int | None
    product_name: str
    historical_qty: int
    estimated_next_period_qty: int
    historical_revenue: float


class FallingSalesAlert(BaseModel):
    has_alert: bool
    severity: Literal["none", "warning", "critical"]
    previous_period: str | None
    current_period: str | None
    previous_revenue: float
    current_revenue: float
    change_percent: float | None
    threshold_percent: float
    message: str


class ForecastDashboardOut(BaseModel):
    granularity: Literal["daily", "monthly"]
    insufficient_data: bool
    limitations_note: str
    total_historical_revenue: float
    total_historical_orders: int
    series: list[ForecastPoint]
    product_demand: list[ProductDemandEstimate]
    falling_sales_alert: FallingSalesAlert


# --- Organizations, Activity Logs, Dashboard & Demo System ---
class OrganizationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    is_demo: bool
    currency: str


class ActivityLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_name: str
    action: str
    entity_type: str
    entity_id: int | None
    summary: str
    created_at: datetime


class DashboardSummaryOut(BaseModel):
    organization_id: int
    is_demo: bool
    total_revenue: float
    total_customers: int
    total_products: int
    total_sales: int
    pending_quotations: int
    pending_quotation_value: float
    won_quotations: int
    won_quotation_value: float = 0.0
    lost_quotations: int
    lost_quotation_value: float = 0.0
    conversion_rate: float | None
    average_order_value: float
    monthly_growth: float | None
    active_customers: int
    inactive_customers: int
    campaign_sent: int
    campaign_opens: int
    campaign_clicks: int
    customer_satisfaction_percent: float | None
    recent_activities: list[ActivityLogOut]


class DemoStatusOut(BaseModel):
    demo_org_id: int
    customers: int
    products: int
    categories: int = 0
    sales: int
    quotations: int
    follow_ups: int
    campaigns: int
    feedback: int
    notifications: int = 0
    activity_logs: int = 0
    team_members: int = 0


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    category: str
    title: str
    message: str
    link: str | None
    is_read: bool
    created_at: datetime
