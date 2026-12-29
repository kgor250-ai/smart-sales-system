"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Lightbulb, Mail, Sparkles, Users } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Badge, EmptyState } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { useRealtimeSync } from "@/lib/useRealtimeSync";
import type {
  CustomerRecommendations,
  SegmentConfig,
  SegmentationSummary,
} from "@/lib/types";

type IntelPageTab = "segments" | "recommendations";

function IntelligenceInner() {
  const { user, activeOrgId } = useAuth();
  const { toast } = useToast();
  const searchParams = useSearchParams();

  const urlTab = (searchParams.get("tab") as IntelPageTab | null) || "segments";
  const [tab, setTab] = useState<IntelPageTab>(
    urlTab === "recommendations" ? "recommendations" : "segments"
  );
  useEffect(() => {
    if (urlTab === "segments" || urlTab === "recommendations") {
      setTab(urlTab);
    }
  }, [urlTab]);

  const [segFilter, setSegFilter] = useState<string>("All");
  const [summary, setSummary] = useState<SegmentationSummary | null>(null);
  const [cfg, setCfg] = useState<SegmentConfig | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [recs, setRecs] = useState<CustomerRecommendations | null>(null);

  const loadSegments = useCallback(async () => {
    try {
      const data = await apiFetch<SegmentationSummary>("/api/segments");
      setSummary(data);
      setCfg(data.config);
      if (!selectedCustomerId && data.customers.length > 0) {
        setSelectedCustomerId(data.customers[0].customer_id);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load segments", "error");
    }
  }, [activeOrgId, selectedCustomerId, toast]);

  useEffect(() => {
    void loadSegments();
  }, [loadSegments]);

  useRealtimeSync(loadSegments);

  useEffect(() => {
    if (!selectedCustomerId) return;
    void (async () => {
      try {
        const data = await apiFetch<CustomerRecommendations>(
          `/api/recommendations/customer/${selectedCustomerId}`
        );
        setRecs(data);
      } catch {
        setRecs(null);
      }
    })();
  }, [selectedCustomerId]);

  const segmentStats = useMemo(() => {
    const all = summary?.customers || [];
    const defs: Record<string, string> = {
      "High-value": `Spend >= $${cfg?.high_value_min_spend ?? 1500} or >= ${cfg?.high_value_min_orders ?? 2} orders`,
      Regular: `>= ${cfg?.regular_min_orders ?? 2} orders within active window`,
      New: `Added or first purchase within ${cfg?.new_customer_days ?? 30} days`,
      Inactive: `No purchase in > ${cfg?.inactive_days ?? 60} days`,
    };
    return (["High-value", "Regular", "New", "Inactive"] as const).map((seg) => {
      const list = all.filter((c) => c.segment === seg);
      const rev = list.reduce((s, c) => s + c.total_spend, 0);
      const avg = list.length > 0 ? rev / list.length : 0;
      return {
        segment: seg,
        count: list.length,
        revenue: rev,
        avgSpend: avg,
        definition: defs[seg],
      };
    });
  }, [summary, cfg]);

  const filteredCustomers = useMemo(
    () =>
      (summary?.customers || []).filter(
        (c) => segFilter === "All" || c.segment === segFilter
      ),
    [summary, segFilter]
  );

  return (
    <AppShell>
      <div className="max-w-[1440px] mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[26px] font-semibold tracking-tight">
              Customer Intelligence
            </h1>
            <p className="text-sm text-[var(--text-secondary)] mt-0.5">
              Rule-based customer segmentation and co-purchase product recommendations.
            </p>
          </div>
          {(user?.role === "admin" || user?.role === "marketing") && (
            <Link href="/settings" className="btn-secondary px-3 py-1.5 text-xs">
              Configure Rules in Settings →
            </Link>
          )}
        </div>

        <div className="flex gap-1 border-b border-[var(--border-color)] overflow-x-auto">
          {(
            [
              { id: "segments", label: "Customer Segments", icon: Users },
              { id: "recommendations", label: "Product Recommendations", icon: Lightbulb },
            ] as { id: IntelPageTab; label: string; icon: React.ComponentType<{ className?: string }> }[]
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap cursor-pointer ${
                  tab === t.id
                    ? "border-[var(--primary)] text-[var(--primary)]"
                    : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        {tab === "segments" && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {segmentStats.map((st) => (
                <div
                  key={st.segment}
                  onClick={() => setSegFilter(segFilter === st.segment ? "All" : st.segment)}
                  className={`surface-card p-5 space-y-3 cursor-pointer transition ${
                    segFilter === st.segment ? "border-[var(--primary)] ring-1 ring-[var(--primary)]" : ""
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Badge
                      variant={
                        st.segment === "High-value"
                          ? "primary"
                          : st.segment === "Regular"
                          ? "success"
                          : st.segment === "New"
                          ? "ai"
                          : "neutral"
                      }
                    >
                      {st.segment}
                    </Badge>
                    <span className="text-xl font-semibold tabular-nums">{st.count}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                    <div>
                      <div className="text-[var(--text-secondary)]">Revenue</div>
                      <div className="font-semibold tabular-nums">{formatINR(st.revenue, 0)}</div>
                    </div>
                    <div>
                      <div className="text-[var(--text-secondary)]">Avg Spend</div>
                      <div className="font-semibold tabular-nums">{formatINR(st.avgSpend, 0)}</div>
                    </div>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">{st.definition}</div>
                  {(user?.role === "admin" || user?.role === "marketing") && (
                    <Link
                      href={`/campaigns?create=1&segment=${encodeURIComponent(st.segment)}`}
                      onClick={(e) => e.stopPropagation()}
                      className="btn-secondary w-full py-1.5 text-xs inline-flex items-center justify-center gap-1.5"
                    >
                      <Mail className="w-3.5 h-3.5" /> Create Campaign
                    </Link>
                  )}
                </div>
              ))}
            </div>

            <div className="surface-card overflow-x-auto">
              <div className="px-4 py-3 border-b border-[var(--border-color)] flex items-center justify-between text-xs">
                <span className="font-semibold text-sm">
                  {segFilter === "All" ? "All Segmented Customers" : `${segFilter} Customers`} (
                  {filteredCustomers.length})
                </span>
                {segFilter !== "All" && (
                  <button
                    type="button"
                    onClick={() => setSegFilter("All")}
                    className="text-[var(--primary)] hover:underline cursor-pointer"
                  >
                    Show All
                  </button>
                )}
              </div>
              <table className="w-full text-sm text-left">
                <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-color)] text-xs uppercase text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Segment</th>
                    <th className="px-4 py-3 text-right">Orders</th>
                    <th className="px-4 py-3 text-right">Total Spend</th>
                    <th className="px-4 py-3">Segment Reason</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {filteredCustomers.map((c) => (
                    <tr key={c.customer_id} className="hover:bg-[var(--bg-hover)]">
                      <td className="px-4 py-3">
                        <Link
                          href={`/customers/${c.customer_id}`}
                          className="font-medium text-[var(--primary)] hover:underline"
                        >
                          {c.name}
                        </Link>
                        <div className="text-xs text-[var(--text-secondary)]">{c.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={
                            c.segment === "High-value"
                              ? "primary"
                              : c.segment === "Regular"
                              ? "success"
                              : c.segment === "New"
                              ? "ai"
                              : "neutral"
                          }
                        >
                          {c.segment}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{c.order_count}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {formatINR(c.total_spend)}
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">{c.reason}</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId(c.customer_id);
                            setTab("recommendations");
                          }}
                          className="text-xs font-medium text-[#4F46A5] hover:underline cursor-pointer"
                        >
                          Recommendations →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "recommendations" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-4 surface-card p-4 space-y-3">
              <div className="text-sm font-semibold">Select Customer</div>
              <div className="divide-y divide-[var(--border-color)] max-h-[460px] overflow-y-auto">
                {summary?.customers.map((c) => (
                  <button
                    key={c.customer_id}
                    type="button"
                    onClick={() => setSelectedCustomerId(c.customer_id)}
                    className={`w-full text-left py-2.5 px-3 rounded-lg text-xs transition cursor-pointer ${
                      selectedCustomerId === c.customer_id
                        ? "bg-[#EEF2FF] dark:bg-indigo-950/40 text-[#4F46A5] font-semibold"
                        : "hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <div className="flex justify-between">
                      <span>{c.name}</span>
                      <span className="tabular-nums">{formatINR(c.total_spend, 0)}</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">{c.segment}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-8 surface-card p-6 space-y-4">
              {!recs ? (
                <EmptyState
                  icon={Sparkles}
                  title="Select a customer"
                  description="Choose a customer on the left to view co-purchase and fallback product recommendations."
                />
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] pb-4">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#4F46A5]">
                        <Sparkles className="w-4 h-4" /> Rule-Based Recommendation Engine
                      </div>
                      <h2 className="text-lg font-semibold mt-0.5">{recs.customer_name}</h2>
                    </div>
                    <Link
                      href={`/customers/${recs.customer_id}`}
                      className="btn-secondary px-3 py-1.5 text-xs"
                    >
                      View Customer Profile
                    </Link>
                  </div>

                  <div className="surface-subtle p-3 text-xs">
                    <span className="font-medium">Purchase History Context: </span>
                    {recs.purchased_products.length > 0
                      ? recs.purchased_products.join(", ")
                      : "No prior purchases (using popular-product fallback)"}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {recs.recommendations.map((r) => (
                      <div key={r.product_id} className="surface-card p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold">{r.name}</div>
                            <div className="text-xs text-[var(--text-secondary)]">{r.sku}</div>
                          </div>
                          <span className="text-sm font-semibold tabular-nums">
                            {formatINR(r.unit_price)}
                          </span>
                        </div>
                        <Badge variant={r.source === "co-purchase" ? "ai" : "warning"}>
                          {r.source === "co-purchase" ? "Co-Purchase Pattern" : "Popular Fallback"}
                        </Badge>
                        <p className="text-xs text-[var(--text-secondary)]">{r.evidence}</p>
                        {(user?.role === "admin" || user?.role === "sales") && (
                          <div className="pt-1 flex gap-2">
                            <Link
                              href={`/quotations?create=1&customer_id=${recs.customer_id}`}
                              className="btn-primary px-3 py-1.5 text-xs"
                            >
                              Add to Quotation
                            </Link>
                            <Link href="/data?tab=products" className="btn-secondary px-3 py-1.5 text-xs">
                              View Product
                            </Link>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

export default function IntelligencePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[var(--bg-app)] text-sm text-[var(--text-secondary)]">
          Loading...
        </div>
      }
    >
      <IntelligenceInner />
    </Suspense>
  );
}
