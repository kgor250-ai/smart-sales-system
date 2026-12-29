"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { MessageSquareHeart, Search } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Badge, EmptyState } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch } from "@/lib/api";
import { useRealtimeSync } from "@/lib/useRealtimeSync";
import type { Customer, FeedbackSummary, Product } from "@/lib/types";

export default function FeedbackPage() {
  const { user, activeOrgId } = useAuth();
  const { toast } = useToast();
  const canReview = user?.role === "admin" || user?.role === "marketing";

  const [summary, setSummary] = useState<FeedbackSummary | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [filterSentiment, setFilterSentiment] = useState("");
  const [needsReviewOnly, setNeedsReviewOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [rating, setRating] = useState("5");
  const [comment, setComment] = useState("");

  const loadFeedback = useCallback(async () => {
    const params = new URLSearchParams();
    if (filterSentiment) params.set("sentiment", filterSentiment);
    if (needsReviewOnly) params.set("needs_review_only", "true");
    const qs = params.toString() ? `?${params.toString()}` : "";
    try {
      const [data, custs, prods] = await Promise.all([
        apiFetch<FeedbackSummary>(`/api/feedback${qs}`),
        apiFetch<Customer[]>("/api/customers"),
        apiFetch<Product[]>("/api/products"),
      ]);
      setSummary(data);
      setCustomers(custs);
      setProducts(prods);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load feedback", "error");
    }
  }, [activeOrgId, filterSentiment, needsReviewOnly, toast]);

  useEffect(() => {
    void loadFeedback();
  }, [loadFeedback]);

  useRealtimeSync(loadFeedback);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (summary?.items || []).filter(
      (f) =>
        !q ||
        f.customer_name.toLowerCase().includes(q) ||
        f.comment.toLowerCase().includes(q)
    );
  }, [summary, searchQuery]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchedCustomer = customers.find((c) => String(c.id) === selectedCustomerId);
    const finalName = customerName.trim() || matchedCustomer?.name || "";
    if (!finalName) {
      toast("Please enter or select a customer name.", "warning");
      return;
    }
    try {
      await apiFetch("/api/feedback", {
        method: "POST",
        body: JSON.stringify({
          customer_id: selectedCustomerId ? Number(selectedCustomerId) : null,
          customer_name: finalName,
          product_id: selectedProductId ? Number(selectedProductId) : null,
          rating: parseInt(rating, 10),
          comment,
        }),
      });
      setSelectedCustomerId("");
      setCustomerName("");
      setSelectedProductId("");
      setRating("5");
      setComment("");
      toast("Feedback submitted and analyzed.", "success");
      await loadFeedback();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Submission failed", "error");
    }
  };

  const handleReview = async (id: number, finalSentiment: "Positive" | "Negative") => {
    try {
      await apiFetch(`/api/feedback/${id}/review`, {
        method: "PATCH",
        body: JSON.stringify({ final_sentiment: finalSentiment }),
      });
      toast(`Feedback marked as ${finalSentiment}.`, "success");
      await loadFeedback();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Manual review failed", "error");
    }
  };

  const total = summary?.total || 0;
  const posPct = total > 0 ? Math.round(((summary?.positive || 0) / total) * 100) : 0;
  const negPct = total > 0 ? Math.round(((summary?.negative || 0) / total) * 100) : 0;
  const uncPct = total > 0 ? Math.max(0, 100 - posPct - negPct) : 0;

  return (
    <AppShell>
      <div className="max-w-[1440px] mx-auto space-y-5">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">Customer Feedback Analysis</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Collect reviews, classify sentiment automatically, and manually verify uncertain feedback.
          </p>
        </div>

        {/* Summary KPIs + Sentiment Bar */}
        {summary && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="surface-card p-4">
              <div className="text-xs text-[var(--text-secondary)]">Total Reviews</div>
              <div className="text-2xl font-semibold tabular-nums mt-1">{summary.total}</div>
            </div>
            <div className="surface-card p-4">
              <div className="text-xs text-[#15803D]">Positive</div>
              <div className="text-2xl font-semibold tabular-nums mt-1">{summary.positive}</div>
            </div>
            <div className="surface-card p-4">
              <div className="text-xs text-[#DC2626]">Negative</div>
              <div className="text-2xl font-semibold tabular-nums mt-1">{summary.negative}</div>
            </div>
            <div className="surface-card p-4">
              <div className="text-xs text-[#B45309]">Uncertain / Needs Review</div>
              <div className="text-2xl font-semibold tabular-nums mt-1">
                {summary.needs_review_count}
              </div>
            </div>
          </div>
        )}

        {total > 0 && (
          <div className="surface-card p-4 space-y-2">
            <div className="flex justify-between text-xs text-[var(--text-secondary)]">
              <span>Sentiment Distribution</span>
              <span className="tabular-nums">
                {posPct}% Positive • {negPct}% Negative • {uncPct}% Uncertain
              </span>
            </div>
            <div className="h-2.5 rounded-full overflow-hidden flex bg-[var(--bg-subtle)]">
              <div className="bg-[#15803D]" style={{ width: `${posPct}%` }} />
              <div className="bg-[#DC2626]" style={{ width: `${negPct}%` }} />
              <div className="bg-[#B45309]" style={{ width: `${uncPct}%` }} />
            </div>
          </div>
        )}

        {/* Submit Feedback Form */}
        <form onSubmit={handleSubmit} className="surface-card p-5 space-y-4">
          <div className="text-sm font-semibold">Log Customer Feedback</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <select
              value={selectedCustomerId}
              onChange={(e) => {
                setSelectedCustomerId(e.target.value);
                const c = customers.find((x) => String(x.id) === e.target.value);
                if (c) setCustomerName(c.name);
              }}
              className="input-base px-3 py-2"
            >
              <option value="">Existing customer (optional)</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              required={!selectedCustomerId}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Customer name *"
              className="input-base px-3 py-2"
            />
            <select
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              className="input-base px-3 py-2"
            >
              <option value="">Product (optional)</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              value={rating}
              onChange={(e) => setRating(e.target.value)}
              className="input-base px-3 py-2"
            >
              {[5, 4, 3, 2, 1].map((r) => (
                <option key={r} value={r}>
                  {r} Star{r > 1 ? "s" : ""}
                </option>
              ))}
            </select>
            <button type="submit" className="btn-primary px-4 py-2 text-sm cursor-pointer">
              Analyze &amp; Save
            </button>
          </div>
          <input
            required
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Enter customer review or feedback comment..."
            className="input-base w-full px-3 py-2"
          />
        </form>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {["", "Positive", "Negative", "Uncertain"].map((st) => (
              <button
                key={st || "all"}
                type="button"
                onClick={() => setFilterSentiment(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                  filterSentiment === st
                    ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                    : "btn-secondary"
                }`}
              >
                {st || "All"}
              </button>
            ))}
            <label className="ml-2 flex items-center gap-1.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={needsReviewOnly}
                onChange={(e) => setNeedsReviewOnly(e.target.checked)}
              />
              Needs Manual Review
            </label>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search feedback..."
              className="input-base pl-9 pr-3 py-1.5 w-56 text-xs"
            />
          </div>
        </div>

        {/* Feedback Table */}
        <div className="surface-card overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-color)] text-xs uppercase text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Review Comment</th>
                <th className="px-4 py-3">Model Prediction</th>
                <th className="px-4 py-3">Final Sentiment</th>
                {canReview && <th className="px-4 py-3 text-right">Manual Review</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <EmptyState
                      icon={MessageSquareHeart}
                      title="No feedback matches your filters"
                      description="Try clearing the sentiment filter or logging a new customer review."
                    />
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--bg-hover)]">
                    <td className="px-4 py-3">
                      <div className="font-medium">{item.customer_name}</div>
                      {item.rating && (
                        <div className="text-xs text-[var(--text-secondary)]">
                          {item.rating}/5 stars
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs max-w-md leading-relaxed">{item.comment}</td>
                    <td className="px-4 py-3 text-xs text-[var(--text-secondary)] tabular-nums">
                      {item.predicted_sentiment} ({Math.round(item.confidence * 100)}%)
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge
                          variant={
                            item.final_sentiment === "Positive"
                              ? "success"
                              : item.final_sentiment === "Negative"
                              ? "danger"
                              : "warning"
                          }
                        >
                          {item.final_sentiment}
                        </Badge>
                        {item.needs_review && <Badge variant="ai">Needs Review</Badge>}
                      </div>
                    </td>
                    {canReview && (
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap text-xs">
                        <button
                          type="button"
                          onClick={() => void handleReview(item.id, "Positive")}
                          className="font-medium text-[#15803D] hover:underline cursor-pointer"
                        >
                          Mark Positive
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReview(item.id, "Negative")}
                          className="font-medium text-[#DC2626] hover:underline cursor-pointer"
                        >
                          Mark Negative
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
