"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState, Suspense } from "react";
import { ArrowLeft, FileText, Mail, MessageSquareHeart, Sparkles, TrendingUp } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Badge, Skeleton } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { useRealtimeSync } from "@/lib/useRealtimeSync";
import type {
  Customer,
  CustomerRecommendations,
  FeedbackSummary,
  Quotation,
  Sale,
  SegmentationSummary,
} from "@/lib/types";

function CustomerProfileInner() {
  const { id } = useParams<{ id: string }>();
  const { user, activeOrgId } = useAuth();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [sales, setSales] = useState<Sale[]>([]);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [recs, setRecs] = useState<CustomerRecommendations | null>(null);
  const [feedback, setFeedback] = useState<FeedbackSummary | null>(null);
  const [segments, setSegments] = useState<SegmentationSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = async () => {
    if (!user || !id) return;
    setLoading(true);
    try {
      const [c, s, r, fb, seg] = await Promise.all([
        apiFetch<Customer>(`/api/customers/${id}`),
        apiFetch<Sale[]>(`/api/sales?customer_id=${id}`),
        apiFetch<CustomerRecommendations>(`/api/recommendations/customer/${id}?limit=5`),
        apiFetch<FeedbackSummary>("/api/feedback"),
        apiFetch<SegmentationSummary>("/api/segments"),
      ]);
      setCustomer(c);
      setSales(s);
      setRecs(r);
      setFeedback(fb);
      setSegments(seg);

      if (user.role === "admin" || user.role === "sales") {
        const q = await apiFetch<Quotation[]>(`/api/quotations?customer_id=${id}`);
        setQuotations(q);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProfile();
  }, [user, id, activeOrgId]);

  useRealtimeSync(loadProfile);

  const segInfo = segments?.customers.find((c) => c.customer_id === Number(id));
  const custFeedback = feedback?.items.filter((f) => f.customer_id === Number(id)) || [];

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/data?tab=customers" className="btn-secondary p-2">
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-[26px] font-semibold tracking-tight">
                {loading ? "Loading customer..." : customer?.name || "Customer Not Found"}
              </h1>
              <p className="text-sm text-[var(--text-secondary)]">
                {customer?.company || "Individual"} • {customer?.email}
              </p>
            </div>
          </div>
          {customer && (user?.role === "admin" || user?.role === "sales") && (
            <div className="flex gap-2">
              <Link
                href={`/quotations?create=1&customer_id=${customer.id}`}
                className="btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
              >
                <FileText className="w-3.5 h-3.5" /> Create Quotation
              </Link>
            </div>
          )}
        </div>

        {loading ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          customer && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="surface-card p-4">
                  <div className="text-xs text-[var(--text-secondary)]">Segment</div>
                  <div className="mt-1.5">
                    <Badge variant="primary">{segInfo?.segment || "New"}</Badge>
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] mt-1">{segInfo?.reason}</div>
                </div>
                <div className="surface-card p-4">
                  <div className="text-xs text-[var(--text-secondary)]">Total Spend</div>
                  <div className="text-2xl font-semibold tabular-nums mt-1">
                    {formatINR(segInfo?.total_spend || 0)}
                  </div>
                </div>
                <div className="surface-card p-4">
                  <div className="text-xs text-[var(--text-secondary)]">Orders</div>
                  <div className="text-2xl font-semibold tabular-nums mt-1">
                    {segInfo?.order_count || 0}
                  </div>
                </div>
                <div className="surface-card p-4">
                  <div className="text-xs text-[var(--text-secondary)]">Email Status</div>
                  <div className="mt-1.5">
                    <Badge variant={customer.is_unsubscribed ? "danger" : "success"}>
                      {customer.is_unsubscribed ? "Unsubscribed" : "Subscribed"}
                    </Badge>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 space-y-5">
                  <div className="surface-card p-5 space-y-3">
                    <h2 className="text-sm font-semibold flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-[var(--primary)]" /> Purchase History
                    </h2>
                    <div className="divide-y divide-[var(--border-color)]">
                      {sales.map((s) => (
                        <div key={s.id} className="py-2.5 flex justify-between text-xs">
                          <div>
                            <div className="font-medium">{s.sale_number}</div>
                            <div className="text-[var(--text-secondary)]">
                              {s.sale_date} • {s.items.map((i) => i.product_name).join(", ")}
                            </div>
                          </div>
                          <div className="font-semibold tabular-nums">{formatINR(s.total_amount)}</div>
                        </div>
                      ))}
                      {sales.length === 0 && (
                        <div className="text-xs text-[var(--text-secondary)] py-3">
                          No purchases recorded.
                        </div>
                      )}
                    </div>
                  </div>

                  {(user?.role === "admin" || user?.role === "sales") && (
                    <div className="surface-card p-5 space-y-3">
                      <h2 className="text-sm font-semibold flex items-center gap-2">
                        <FileText className="w-4 h-4 text-[var(--primary)]" /> Quotation History &amp; Follow-ups
                      </h2>
                      <div className="divide-y divide-[var(--border-color)]">
                        {quotations.map((q) => (
                          <div key={q.id} className="py-2.5 flex justify-between text-xs">
                            <div>
                              <div className="font-medium">{q.quote_number}</div>
                              <div className="text-[var(--text-secondary)]">
                                Follow-up: {q.follow_up_date || "None"} • {q.follow_up_notes || ""}
                              </div>
                            </div>
                            <div className="text-right">
                              <Badge
                                variant={
                                  q.status === "Won"
                                    ? "success"
                                    : q.status === "Lost"
                                    ? "danger"
                                    : "warning"
                                }
                              >
                                {q.status}
                              </Badge>
                              <div className="font-semibold tabular-nums mt-1">
                                {formatINR(q.total_amount)}
                              </div>
                            </div>
                          </div>
                        ))}
                        {quotations.length === 0 && (
                          <div className="text-xs text-[var(--text-secondary)] py-3">
                            No quotations found.
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-5">
                  <div className="surface-card p-5 space-y-2 text-xs">
                    <h2 className="text-sm font-semibold flex items-center gap-2">
                      <Mail className="w-4 h-4 text-[var(--primary)]" /> Contact Information
                    </h2>
                    <div>Phone: {customer.phone || "—"}</div>
                    <div>Address: {customer.address || "—"}</div>
                    <div>Notes: {customer.notes || "—"}</div>
                  </div>

                  <div className="surface-card p-5 space-y-3">
                    <h2 className="text-sm font-semibold flex items-center gap-2 text-[#4F46A5]">
                      <Sparkles className="w-4 h-4" /> Recommended Products
                    </h2>
                    <div className="space-y-2">
                      {recs?.recommendations.map((r) => (
                        <div key={r.product_id} className="surface-subtle p-2.5 text-xs">
                          <div className="flex justify-between font-medium">
                            <span>{r.name}</span>
                            <span className="tabular-nums">{formatINR(r.unit_price)}</span>
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                            {r.evidence}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="surface-card p-5 space-y-3">
                    <h2 className="text-sm font-semibold flex items-center gap-2">
                      <MessageSquareHeart className="w-4 h-4 text-rose-600" /> Customer Feedback
                    </h2>
                    {custFeedback.map((f) => (
                      <div key={f.id} className="surface-subtle p-2.5 text-xs space-y-1">
                        <Badge
                          variant={
                            f.final_sentiment === "Positive"
                              ? "success"
                              : f.final_sentiment === "Negative"
                              ? "danger"
                              : "warning"
                          }
                        >
                          {f.final_sentiment}
                        </Badge>
                        <div>{f.comment}</div>
                      </div>
                    ))}
                    {custFeedback.length === 0 && (
                      <div className="text-xs text-[var(--text-secondary)]">
                        No feedback submitted.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )
        )}
      </div>
    </AppShell>
  );
}

export default function CustomerProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[var(--bg-app)] text-sm text-[var(--text-secondary)]">
          Loading customer profile...
        </div>
      }
    >
      <CustomerProfileInner />
    </Suspense>
  );
}
