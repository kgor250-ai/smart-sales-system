export type RoleType = "admin" | "sales" | "marketing";
export type PaymentStatus = "Paid" | "Pending" | "Partial";
export type QuoteStatus = "Pending" | "Won" | "Lost";

export interface User {
  id: number;
  full_name: string;
  email: string;
  role: RoleType;
  is_active: boolean;
  created_at: string;
}

export interface Customer {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  company: string | null;
  address: string | null;
  notes: string | null;
  is_unsubscribed?: boolean;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  category: string;
  unit_price: number;
  stock_qty: number;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SaleItem {
  id: number;
  product_id: number | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface Sale {
  id: number;
  sale_number: string;
  customer_id: number;
  customer_name: string | null;
  quotation_id: number | null;
  sale_date: string;
  total_amount: number;
  payment_status: PaymentStatus;
  notes: string | null;
  is_unsubscribed?: boolean;
  created_at: string;
  items: SaleItem[];
}

export interface ImportErrorItem {
  row: number;
  field: string;
  message: string;
}

export interface ImportPreviewResponse {
  entity: "customers" | "products" | "sales";
  total_rows: number;
  valid_count: number;
  error_count: number;
  duplicate_count: number;
  errors: ImportErrorItem[];
  duplicates: ImportErrorItem[];
  valid_rows: Record<string, unknown>[];
}

export interface ImportCommitResponse {
  inserted: number;
  updated: number;
  skipped: number;
}

export interface QuotationItem {
  id: number;
  product_id: number | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  line_total: number;
}

export interface EmailLog {
  id: number;
  quotation_id: number;
  recipient_email: string;
  subject: string;
  body: string;
  delivery_mode: string;
  status: string;
  sent_at: string;
}

export interface Quotation {
  id: number;
  quote_number: string;
  customer_id: number;
  customer_name: string | null;
  customer_email: string | null;
  status: QuoteStatus;
  subtotal: number;
  discount_percent: number;
  discount_amount: number;
  total_amount: number;
  valid_until: string | null;
  follow_up_date: string | null;
  follow_up_notes: string | null;
  notes: string | null;
  sent_at: string | null;
  linked_sale_id: number | null;
  created_at: string;
  updated_at: string;
  items: QuotationItem[];
  email_logs: EmailLog[];
}

export interface RemindersResponse {
  overdue: Quotation[];
  due_today: Quotation[];
  upcoming: Quotation[];
}

export type SegmentType = "High-value" | "Regular" | "New" | "Inactive";

export interface SegmentConfig {
  high_value_min_spend: number;
  high_value_min_orders: number;
  regular_min_orders: number;
  inactive_days: number;
  new_customer_days: number;
}

export interface CustomerSegmentItem {
  customer_id: number;
  name: string;
  email: string;
  company: string | null;
  is_unsubscribed: boolean;
  order_count: number;
  total_spend: number;
  last_purchase_date: string | null;
  recency_days: number | null;
  segment: SegmentType;
  reason: string;
}

export interface SegmentationSummary {
  config: SegmentConfig;
  counts: Record<string, number>;
  customers: CustomerSegmentItem[];
}

export interface RecommendedProduct {
  product_id: number;
  sku: string;
  name: string;
  category: string;
  unit_price: number;
  score: number;
  source: "co-purchase" | "popular-fallback";
  evidence: string;
}

export interface CustomerRecommendations {
  customer_id: number;
  customer_name: string;
  purchased_products: string[];
  recommendations: RecommendedProduct[];
}

export interface CampaignRecipient {
  id: number;
  customer_id: number;
  recipient_email: string;
  tracking_token: string;
  delivery_status: string;
  opened_at: string | null;
  clicked_at: string | null;
  sent_at: string;
}

export interface Campaign {
  id: number;
  name: string;
  subject: string;
  message: string;
  target_segment: string;
  cta_url: string | null;
  status: string;
  sent_count: number;
  open_count: number;
  click_count: number;
  sent_at: string | null;
  created_at: string;
  recipients: CampaignRecipient[];
}

export interface CampaignPreview {
  target_segment: string;
  eligible_count: number;
  excluded_unsubscribed_count: number;
  eligible_customers: CustomerSegmentItem[];
}

export type SentimentType = "Positive" | "Negative" | "Uncertain";

export interface FeedbackItem {
  id: number;
  customer_id: number | null;
  customer_name: string;
  product_id: number | null;
  rating: number | null;
  comment: string;
  predicted_sentiment: SentimentType;
  confidence: number;
  final_sentiment: SentimentType;
  needs_review: boolean;
  created_at: string;
}

export interface FeedbackSummary {
  total: number;
  positive: number;
  negative: number;
  uncertain: number;
  needs_review_count: number;
  items: FeedbackItem[];
}

export interface ForecastPoint {
  period: string;
  revenue: number;
  quantity: number;
  is_forecast: boolean;
}

export interface ProductDemandEstimate {
  product_id: number | null;
  product_name: string;
  historical_qty: number;
  estimated_next_period_qty: number;
  historical_revenue: number;
}

export interface FallingSalesAlert {
  has_alert: boolean;
  severity: "none" | "warning" | "critical";
  previous_period: string | null;
  current_period: string | null;
  previous_revenue: number;
  current_revenue: number;
  change_percent: number | null;
  threshold_percent: number;
  message: string;
}

export interface ForecastDashboard {
  granularity: "daily" | "monthly";
  insufficient_data: boolean;
  limitations_note: string;
  total_historical_revenue: number;
  total_historical_orders: number;
  series: ForecastPoint[];
  product_demand: ProductDemandEstimate[];
  falling_sales_alert: FallingSalesAlert;
}

export interface Organization {
  id: number;
  name: string;
  is_demo: boolean;
  currency: string;
}

export interface ActivityLog {
  id: number;
  user_name: string;
  action: string;
  entity_type: string;
  entity_id: number | null;
  summary: string;
  created_at: string;
}

export interface DashboardSummary {
  organization_id: number;
  is_demo: boolean;
  total_revenue: number;
  total_customers: number;
  total_products: number;
  total_sales: number;
  pending_quotations: number;
  pending_quotation_value: number;
  won_quotations: number;
  won_quotation_value?: number;
  lost_quotations: number;
  lost_quotation_value?: number;
  conversion_rate: number | null;
  average_order_value: number;
  monthly_growth: number | null;
  active_customers: number;
  inactive_customers: number;
  campaign_sent: number;
  campaign_opens: number;
  campaign_clicks: number;
  customer_satisfaction_percent: number | null;
  recent_activities: ActivityLog[];
}

export interface DemoStatus {
  demo_org_id: number;
  customers: number;
  products: number;
  categories?: number;
  sales: number;
  quotations: number;
  follow_ups: number;
  campaigns: number;
  feedback: number;
  notifications?: number;
  activity_logs?: number;
  team_members?: number;
}

export interface AppNotification {
  id: number;
  category: string;
  title: string;
  message: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
}
