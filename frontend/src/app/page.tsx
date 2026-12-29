"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  FileText,
  IndianRupee,
  Mail,
  MessageSquareHeart,
  Sparkles,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Badge, EmptyState, Skeleton, Sparkline } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { useRealtimeSync } from "@/lib/useRealtimeSync";
import type {
  Campaign,
  DashboardSummary,
  FeedbackSummary,
  ForecastDashboard,
  Quotation,
  RecommendedProduct,
  RemindersResponse,
  SegmentationSummary,
} from "@/lib/types";

type DatePreset =
  | "all"
  | "today"
  | "yesterday"
  | "7d"
  | "30d"
  | "this_month"
  | "last_month"
  | "this_year"
  | "custom";

type IntelTab = "products" | "customers" | "segments" | "campaigns" | "forecast" | "activity";

export default function DashboardPage() {
  const { user, activeOrgId } = useAuth();
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [granularity, setGranularity] = useState<"monthly" | "daily">("monthly");
  const [intelTab, setIntelTab] = useState<IntelTab>("products");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [reminders, setReminders] = useState<RemindersResponse | null>(null);
  const [segments, setSegments] = useState<SegmentationSummary | null>(null);
  const [forecast, setForecast] = useState<ForecastDashboard | null>(null);
  const [feedback, setFeedback] = useState<FeedbackSummary | null>(null);
  const [popular, setPopular] = useState<RecommendedProduct[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);

  const loadDashboard = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const params = new URLSearchParams({ preset: datePreset });
    if (datePreset === "custom") {
      if (customStart) params.set("start_date", customStart);
      if (customEnd) params.set("end_date", customEnd);
    }
    const fcParams = new URLSearchParams(params);
    fcParams.set("granularity", granularity);
    fcParams.set("horizon", "3");

    try {
      const [sum, seg, fc, fb, pop] = await Promise.all([
        apiFetch<DashboardSummary>(`/api/dashboard/summary?${params.toString()}`),
        apiFetch<SegmentationSummary>("/api/segments"),
        apiFetch<ForecastDashboard>(`/api/forecasting?${fcParams.toString()}`),
        apiFetch<FeedbackSummary>("/api/feedback"),
        apiFetch<RecommendedProduct[]>("/api/recommendations/popular?limit=5"),
      ]);
      setSummary(sum);
      setSegments(seg);
      setForecast(fc);
      setFeedback(fb);
      setPopular(pop);

      if (user.role === "admin" || user.role === "sales") {
        const [q, r] = await Promise.all([
          apiFetch<Quotation[]>("/api/quotations"),
          apiFetch<RemindersResponse>("/api/quotations/reminders"),
        ]);
        setQuotations(q);
        setReminders(r);
      }
      if (user.role === "admin" || user.role === "marketing") {
        const camp = await apiFetch<Campaign[]>("/api/campaigns");
        setCampaigns(camp);
      }
    } finally {
      setLoading(false);
    }
  }, [user, activeOrgId, datePreset, customStart, customEnd, granularity]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useRealtimeSync(loadDashboard);

  const actualSeries = useMemo(
    () => forecast?.series.filter((p) => !p.is_forecast) || [],
    [forecast]
  );

  const pendingValue = summary?.pending_quotation_value ?? 0;
  const wonValue = summary?.won_quotation_value ?? 0;
  const lostValue = summary?.lost_quotation_value ?? 0;
  const totalFilteredQuotes =
    (summary?.pending_quotations || 0) +
    (summary?.won_quotations || 0) +
    (summary?.lost_quotations || 0);

  const inactiveCustomers = useMemo(
    () => segments?.customers.filter((c) => c.segment === "Inactive") || [],
    [segments]
  );
  const highValueCustomers = useMemo(
    () => segments?.customers.filter((c) => c.segment === "High-value") || [],
    [segments]
  );

  const actionItems = useMemo(() => {
    const items: {
      id: string;
      badge: string;
      variant: "danger" | "warning" | "primary" | "ai";
      title: string;
      subtitle: string;
      href: string;
      actionLabel: string;
    }[] = [];

    if (user?.role === "admin" || user?.role === "sales") {
      for (const q of reminders?.overdue || []) {
        items.push({
          id: `od-${q.id}`,
          badge: "Overdue Quote",
          variant: "danger",
          title: `${q.quote_number} — ${q.customer_name}`,
          subtitle: `Follow-up was due ${q.follow_up_date} • ${formatINR(q.total_amount)}`,
          href: "/quotations?view=followups",
          actionLabel: "Follow Up",
        });
      }
      for (const q of reminders?.due_today || []) {
        items.push({
          id: `td-${q.id}`,
          badge: "Due Today",
          variant: "warning",
          title: `${q.quote_number} — ${q.customer_name}`,
          subtitle: q.follow_up_notes || `Scheduled for today • ${formatINR(q.total_amount)}`,
          href: "/quotations?view=followups",
          actionLabel: "Open Quote",
        });
      }
    }

    if (forecast?.falling_sales_alert.has_alert) {
      items.push({
        id: "falling-sales",
        badge: "Declining Sales",
        variant: "danger",
        title: `Revenue down ${Math.abs(forecast.falling_sales_alert.change_percent || 0).toFixed(1)}%`,
        subtitle: forecast.falling_sales_alert.message,
        href: "/forecasting",
        actionLabel: "Inspect Trend",
      });
    }

    for (const c of inactiveCustomers.slice(0, 2)) {
      items.push({
        id: `inact-${c.customer_id}`,
        badge: "Inactive Customer",
        variant: "warning",
        title: c.name,
        subtitle: c.reason,
        href: `/customers/${c.customer_id}`,
        actionLabel: "View Profile",
      });
    }

    if ((feedback?.needs_review_count || 0) > 0) {
      items.push({
        id: "fb-review",
        badge: "Feedback Review",
        variant: "ai",
        title: `${feedback?.needs_review_count} uncertain review(s) need verification`,
        subtitle: "Sentiment classifier flagged ambiguous feedback for human review.",
        href: "/feedback",
        actionLabel: "Review Now",
      });
    }

    return items;
  }, [user, reminders, forecast, inactiveCustomers, feedback]);

  const series = forecast?.series || [];
  const maxRev = Math.max(100, ...series.map((p) => p.revenue));
  const svgW = 640;
  const svgH = 220;
  const padL = 64;
  const padR = 20;
  const padT = 16;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const coords = series.map((pt, i) => {
    const x = series.length > 1 ? padL + (i / (series.length - 1)) * plotW : padL + plotW / 2;
    const y = padT + plotH - (pt.revenue / maxRev) * plotH;
    return { ...pt, x, y };
  });
  const actualCoords = coords.filter((c) => !c.is_forecast);
  const forecastCoords =
    actualCoords.length > 0 && coords.some((c) => c.is_forecast)
      ? [actualCoords[actualCoords.length - 1], ...coords.filter((c) => c.is_forecast)]
      : coords.filter((c) => c.is_forecast);

  const toPath = (pts: typeof coords) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  return (
    <AppShell>
      <div className="max-w-[1440px] mx-auto space-y-6">
        {/* Page Header + 8 Date Range Filters */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-[26px] font-semibold tracking-tight text-[var(--text-primary)]">
                  {user?.role === "admin"
                    ? "Executive Dashboard"
                    : user?.role === "sales"
                    ? "Sales Workspace"
                    : "Marketing Intelligence"}
                </h1>
                {summary?.is_demo && <Badge variant="ai">Demo Workspace</Badge>}
              </div>
              <p className="text-sm text-[var(--text-secondary)] mt-0.5">
                Live database metrics • Auto-synchronized across active sessions.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Calendar className="w-4 h-4 text-[var(--text-secondary)] hidden sm:block" />
            <select
              value={datePreset}
              onChange={(e) => {
                const next = e.target.value as DatePreset;
                setDatePreset(next);
                if (next === "today" || next === "yesterday" || next === "7d" || next === "30d") {
                  setGranularity("daily");
                } else if (next === "all" || next === "this_year" || next === "last_month") {
                  setGranularity("monthly");
                }
              }}
              aria-label="Dashboard date range"
              className="input-base px-3 py-1.5 font-medium"
            >
              <option value="all">All Time</option>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="this_month">This Month</option>
              <option value="last_month">Last Month</option>
              <option value="this_year">This Year</option>
              <option value="custom">Custom Range</option>
            </select>
            {datePreset === "custom" && (
              <>
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="input-base px-2.5 py-1.5"
                />
                <span className="text-[var(--text-secondary)]">to</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="input-base px-2.5 py-1.5"
                />
              </>
            )}
          </div>
        </div>

        {/* FIRST ROW — KPI METRICS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* KPI 1: Total Revenue */}
          <Link
            href="/data?tab=sales"
            className="surface-card p-5 hover:border-[#0F766E] transition block group"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Total Revenue</span>
              <div className="w-8 h-8 rounded-lg bg-[#F0FDFA] text-[#0F766E] flex items-center justify-center">
                <IndianRupee className="w-4 h-4" />
              </div>
            </div>
            {loading || !summary ? (
              <Skeleton className="h-8 w-32 mt-2" />
            ) : (
              <div className="mt-2 flex items-end justify-between gap-2">
                <div className="text-[26px] leading-none font-semibold tabular-nums">
                  {formatINR(summary.total_revenue, 0)}
                </div>
                <Sparkline values={actualSeries.map((p) => p.revenue)} />
              </div>
            )}
            <div className="mt-3 flex items-center justify-between text-xs">
              {summary?.monthly_growth !== null && summary?.monthly_growth !== undefined ? (
                <span
                  className={`inline-flex items-center gap-0.5 font-medium tabular-nums ${
                    summary.monthly_growth >= 0 ? "text-[#15803D]" : "text-[#DC2626]"
                  }`}
                >
                  {summary.monthly_growth >= 0 ? (
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowDownRight className="w-3.5 h-3.5" />
                  )}
                  {Math.abs(summary.monthly_growth).toFixed(1)}% monthly growth
                </span>
              ) : (
                <span className="text-[var(--text-secondary)]">
                  AOV: {formatINR(summary?.average_order_value || 0, 0)} ({summary?.total_sales || 0} sales)
                </span>
              )}
              <span className="text-[var(--primary)] opacity-0 group-hover:opacity-100 transition">
                View →
              </span>
            </div>
          </Link>

          {/* KPI 2: Total Customers */}
          <Link
            href="/data?tab=customers"
            className="surface-card p-5 hover:border-[#0F766E] transition block group"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Total Customers
              </span>
              <div className="w-8 h-8 rounded-lg bg-[#EEF2FF] text-[#4F46A5] flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
            </div>
            {loading || !summary ? (
              <Skeleton className="h-8 w-20 mt-2" />
            ) : (
              <div className="mt-2 text-[26px] leading-none font-semibold tabular-nums">
                {summary.total_customers}
              </div>
            )}
            <div className="mt-3 flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>
                {summary?.active_customers || 0} active • {summary?.inactive_customers || 0} inactive
              </span>
              <span className="text-[var(--primary)] opacity-0 group-hover:opacity-100 transition">
                View →
              </span>
            </div>
          </Link>

          {/* KPI 3: Pending Quotation Value OR Campaigns */}
          {user?.role === "marketing" ? (
            <Link
              href="/campaigns"
              className="surface-card p-5 hover:border-[#0F766E] transition block group"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Campaign Emails Sent
                </span>
                <div className="w-8 h-8 rounded-lg bg-[#F0FDFA] text-[#0F766E] flex items-center justify-center">
                  <Mail className="w-4 h-4" />
                </div>
              </div>
              {loading || !summary ? (
                <Skeleton className="h-8 w-24 mt-2" />
              ) : (
                <div className="mt-2 text-[26px] leading-none font-semibold tabular-nums">
                  {summary.campaign_sent}
                </div>
              )}
              <div className="mt-3 flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>
                  {summary?.campaign_opens || 0} opens • {summary?.campaign_clicks || 0} clicks
                </span>
                <span className="text-[var(--primary)] opacity-0 group-hover:opacity-100 transition">
                  View →
                </span>
              </div>
            </Link>
          ) : (
            <Link
              href="/quotations"
              className="surface-card p-5 hover:border-[#0F766E] transition block group"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Pending Quotation Value
                </span>
                <div className="w-8 h-8 rounded-lg bg-[#FFFBEB] text-[#B45309] flex items-center justify-center">
                  <FileText className="w-4 h-4" />
                </div>
              </div>
              {loading || !summary ? (
                <Skeleton className="h-8 w-28 mt-2" />
              ) : (
                <div className="mt-2 text-[26px] leading-none font-semibold tabular-nums">
                  {formatINR(summary.pending_quotation_value, 0)}
                </div>
              )}
              <div className="mt-3 flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>{summary?.pending_quotations || 0} open quotations</span>
                <span className="text-[var(--primary)] opacity-0 group-hover:opacity-100 transition">
                  View →
                </span>
              </div>
            </Link>
          )}

          {/* KPI 4: Conversion Rate OR Customer Satisfaction */}
          {user?.role === "marketing" ? (
            <Link
              href="/feedback"
              className="surface-card p-5 hover:border-[#0F766E] transition block group"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Customer Satisfaction
                </span>
                <div className="w-8 h-8 rounded-lg bg-[#F0FDF4] text-[#15803D] flex items-center justify-center">
                  <MessageSquareHeart className="w-4 h-4" />
                </div>
              </div>
              {loading || !summary ? (
                <Skeleton className="h-8 w-20 mt-2" />
              ) : (
                <div className="mt-2 text-[26px] leading-none font-semibold tabular-nums">
                  {summary.customer_satisfaction_percent !== null
                    ? `${summary.customer_satisfaction_percent}%`
                    : "—"}
                </div>
              )}
              <div className="mt-3 flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>{feedback?.total || 0} reviews analyzed</span>
                <span className="text-[var(--primary)] opacity-0 group-hover:opacity-100 transition">
                  View →
                </span>
              </div>
            </Link>
          ) : (
            <Link
              href="/quotations"
              className="surface-card p-5 hover:border-[#0F766E] transition block group"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Quotation Conversion
                </span>
                <div className="w-8 h-8 rounded-lg bg-[#F0FDF4] text-[#15803D] flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>
              {loading || !summary ? (
                <Skeleton className="h-8 w-20 mt-2" />
              ) : (
                <div className="mt-2 text-[26px] leading-none font-semibold tabular-nums">
                  {summary.conversion_rate !== null ? `${summary.conversion_rate}%` : "—"}
                </div>
              )}
              <div className="mt-3 flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>
                  {summary?.won_quotations || 0} won /{" "}
                  {(summary?.won_quotations || 0) + (summary?.lost_quotations || 0)} closed
                </span>
                <span className="text-[var(--primary)] opacity-0 group-hover:opacity-100 transition">
                  View →
                </span>
              </div>
            </Link>
          )}
        </div>

        {/* SECOND ROW — BUSINESS PERFORMANCE (65% / 35%) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 surface-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
                  Revenue Trend &amp; Forecast
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Solid line = actual revenue; dashed line = forecasted periods.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-[var(--border-color)] p-0.5 text-xs">
                {(["monthly", "daily"] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGranularity(g)}
                    className={`px-2.5 py-1 rounded-md capitalize cursor-pointer ${
                      granularity === g
                        ? "bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            {coords.length === 0 ? (
              <EmptyState
                icon={IndianRupee}
                title="No revenue history in this range"
                description="Record a sale or adjust the date filter to view revenue trends."
              />
            ) : (
              <div className="relative">
                <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-56 overflow-visible">
                  {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                    const y = padT + plotH - t * plotH;
                    return (
                      <g key={t}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={svgW - padR}
                          y2={y}
                          stroke="var(--border-color)"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={padL - 8}
                          y={y + 4}
                          textAnchor="end"
                          className="fill-[var(--text-secondary)] text-[10px] tabular-nums"
                        >
                          ₹{Math.round(maxRev * t).toLocaleString("en-IN")}
                        </text>
                      </g>
                    );
                  })}
                  {actualCoords.length > 1 && (
                    <path
                      d={toPath(actualCoords)}
                      fill="none"
                      stroke="#0F766E"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {forecastCoords.length > 1 && (
                    <path
                      d={toPath(forecastCoords)}
                      fill="none"
                      stroke="#475569"
                      strokeWidth="2.5"
                      strokeDasharray="6 4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {coords.map((pt, i) => (
                    <g
                      key={pt.period}
                      onMouseEnter={() => setHoveredIdx(i)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={hoveredIdx === i ? 5.5 : 3.5}
                        fill={pt.is_forecast ? "#475569" : "#0F766E"}
                        stroke="var(--bg-card)"
                        strokeWidth="2"
                      />
                      <text
                        x={pt.x}
                        y={svgH - 6}
                        textAnchor="middle"
                        className="fill-[var(--text-secondary)] text-[10px]"
                      >
                        {pt.period}
                      </text>
                    </g>
                  ))}
                </svg>

                <div className="mt-2 pt-2 border-t border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-4">
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <span className="w-3 h-0.5 bg-[#0F766E] inline-block" /> Actual Revenue
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <span className="w-3 h-0.5 border-t-2 border-dashed border-[#475569] inline-block" />{" "}
                      Forecast
                    </span>
                  </div>
                  {hoveredIdx !== null && coords[hoveredIdx] ? (
                    <div className="font-medium tabular-nums">
                      {coords[hoveredIdx].period}:{" "}
                      <strong>{formatINR(coords[hoveredIdx].revenue)}</strong> (
                      {coords[hoveredIdx].quantity} units •{" "}
                      {coords[hoveredIdx].is_forecast ? "Predicted" : "Actual"})
                    </div>
                  ) : (
                    <div className="text-[var(--text-secondary)]">
                      Hover over any point to inspect period values
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-4 surface-card p-5 flex flex-col justify-between space-y-4">
            {user?.role === "marketing" ? (
              <>
                <div>
                  <h2 className="text-[18px] font-semibold">Audience Segments</h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Rule-based customer distribution
                  </p>
                </div>
                <div className="space-y-3 flex-1">
                  {(
                    [
                      { key: "High-value", color: "bg-[#4F46A5]" },
                      { key: "Regular", color: "bg-[#15803D]" },
                      { key: "New", color: "bg-[#0F766E]" },
                      { key: "Inactive", color: "bg-[#64748B]" },
                    ] as const
                  ).map((seg) => {
                    const count = segments?.counts[seg.key] || 0;
                    const tot = summary?.total_customers || 0;
                    const pct = tot > 0 ? Math.round((count / tot) * 100) : 0;
                    return (
                      <div key={seg.key} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium">{seg.key}</span>
                          <span className="tabular-nums text-[var(--text-secondary)]">
                            {count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                          <div className={`h-full rounded-full ${seg.color}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <Link href="/campaigns" className="btn-secondary w-full py-2 text-xs text-center block">
                  Create Targeted Campaign →
                </Link>
              </>
            ) : (
              <>
                <div>
                  <h2 className="text-[18px] font-semibold">Quotation Pipeline</h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Status breakdown &amp; conversion health
                  </p>
                </div>
                <div className="space-y-3.5 flex-1">
                  {[
                    {
                      label: "Pending",
                      count: summary?.pending_quotations || 0,
                      val: pendingValue,
                      color: "bg-[#B45309]",
                    },
                    {
                      label: "Won",
                      count: summary?.won_quotations || 0,
                      val: wonValue,
                      color: "bg-[#15803D]",
                    },
                    {
                      label: "Lost",
                      count: summary?.lost_quotations || 0,
                      val: lostValue,
                      color: "bg-[#DC2626]",
                    },
                  ].map((st) => {
                    const pct =
                      totalFilteredQuotes > 0
                        ? Math.round((st.count / totalFilteredQuotes) * 100)
                        : 0;
                    return (
                      <div key={st.label} className="space-y-1.5">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium">
                            {st.label} ({st.count})
                          </span>
                          <span className="font-semibold tabular-nums">{formatINR(st.val)}</span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${st.color}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="pt-3 border-t border-[var(--border-color)] flex items-center justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Win Conversion Rate</span>
                  <span className="font-semibold tabular-nums">
                    {summary?.conversion_rate !== null && summary?.conversion_rate !== undefined
                      ? `${summary.conversion_rate}%`
                      : "No closed quotes"}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* THIRD ROW — ACTION REQUIRED */}
        <div className="surface-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#B45309]" />
              <h2 className="text-[18px] font-semibold">Action Required Today</h2>
            </div>
            <Badge variant={actionItems.length > 0 ? "warning" : "success"}>
              {actionItems.length} item{actionItems.length === 1 ? "" : "s"}
            </Badge>
          </div>

          {actionItems.length === 0 ? (
            <div className="py-4 text-sm text-[var(--text-secondary)] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
              All caught up — no overdue follow-ups, declining sales alerts, or pending reviews.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-color)]">
              {actionItems.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <Badge variant={item.variant}>{item.badge}</Badge>
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{item.title}</div>
                      <div className="text-xs text-[var(--text-secondary)] truncate">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <Link
                    href={item.href}
                    className="btn-secondary px-3 py-1.5 text-xs shrink-0 inline-flex items-center gap-1 self-start sm:self-auto"
                  >
                    {item.actionLabel}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* FOURTH ROW — BUSINESS INTELLIGENCE & RECENT ACTIVITY */}
        <div className="surface-card overflow-hidden">
          <div className="px-5 pt-4 border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 pb-3 sm:pb-0">
              <Sparkles className="w-4 h-4 text-[#4F46A5]" />
              <h2 className="text-[18px] font-semibold">Business Intelligence</h2>
            </div>
            <div className="flex gap-1 overflow-x-auto">
              {(
                [
                  { id: "products", label: "Top Products" },
                  { id: "customers", label: "High-Value Customers" },
                  { id: "segments", label: "Segmentation" },
                  ...(user?.role === "admin" || user?.role === "marketing"
                    ? [{ id: "campaigns", label: "Campaigns" }]
                    : []),
                  { id: "forecast", label: "Forecast Summary" },
                  { id: "activity", label: "Recent Activity" },
                ] as { id: IntelTab; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setIntelTab(t.id)}
                  className={`px-3 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap transition cursor-pointer ${
                    intelTab === t.id
                      ? "border-[#0F766E] text-[#0F766E]"
                      : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-5">
            {intelTab === "products" && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs uppercase text-[var(--text-secondary)] border-b border-[var(--border-color)]">
                    <tr>
                      <th className="py-2 pr-4">Product</th>
                      <th className="py-2 px-4">SKU</th>
                      <th className="py-2 px-4">Evidence</th>
                      <th className="py-2 pl-4 text-right">Price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)]">
                    {popular.map((p) => (
                      <tr key={p.product_id}>
                        <td className="py-2.5 pr-4 font-medium">{p.name}</td>
                        <td className="py-2.5 px-4 font-mono text-xs text-[var(--text-secondary)]">
                          {p.sku}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-[var(--text-secondary)]">
                          {p.evidence}
                        </td>
                        <td className="py-2.5 pl-4 text-right font-semibold tabular-nums">
                          {formatINR(p.unit_price)}
                        </td>
                      </tr>
                    ))}
                    {popular.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-4 text-xs text-[var(--text-secondary)]">
                          No sales history yet to rank top products.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {intelTab === "customers" && (
              <div className="divide-y divide-[var(--border-color)]">
                {highValueCustomers.map((c) => (
                  <div key={c.customer_id} className="py-2.5 flex items-center justify-between text-sm">
                    <div>
                      <Link
                        href={`/customers/${c.customer_id}`}
                        className="font-medium hover:text-[var(--primary)]"
                      >
                        {c.name}
                      </Link>
                      <div className="text-xs text-[var(--text-secondary)]">{c.reason}</div>
                    </div>
                    <div className="font-semibold tabular-nums">{formatINR(c.total_spend)}</div>
                  </div>
                ))}
                {highValueCustomers.length === 0 && (
                  <div className="text-xs text-[var(--text-secondary)] py-4">
                    No high-value customers match current thresholds.
                  </div>
                )}
              </div>
            )}

            {intelTab === "segments" && segments && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {(["High-value", "Regular", "New", "Inactive"] as const).map((s) => (
                  <Link
                    key={s}
                    href="/intelligence?tab=segments"
                    className="surface-subtle p-4 hover:border-[#0F766E] transition block"
                  >
                    <div className="text-xs text-[var(--text-secondary)]">{s}</div>
                    <div className="text-2xl font-semibold tabular-nums mt-1">
                      {segments.counts[s] || 0}
                    </div>
                  </Link>
                ))}
              </div>
            )}

            {intelTab === "campaigns" && (
              <div className="divide-y divide-[var(--border-color)]">
                {campaigns.slice(0, 5).map((c) => (
                  <div key={c.id} className="py-2.5 flex items-center justify-between text-sm">
                    <div>
                      <div className="font-medium">{c.name}</div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        {c.target_segment} • {c.status}
                      </div>
                    </div>
                    <div className="text-xs tabular-nums text-[var(--text-secondary)]">
                      {c.sent_count} sent • {c.open_count} opens • {c.click_count} clicks
                    </div>
                  </div>
                ))}
                {campaigns.length === 0 && (
                  <div className="text-xs text-[var(--text-secondary)] py-4">
                    No campaigns created yet.
                  </div>
                )}
              </div>
            )}

            {intelTab === "forecast" && forecast && (
              <div className="space-y-3">
                <div className="text-xs text-[var(--text-secondary)]">{forecast.limitations_note}</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {forecast.series
                    .filter((p) => p.is_forecast)
                    .map((p) => (
                      <div key={p.period} className="surface-subtle p-3">
                        <div className="text-xs text-[#475569] font-medium">
                          Forecast • {p.period}
                        </div>
                        <div className="text-lg font-semibold tabular-nums mt-1">
                          {formatINR(p.revenue)}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          Est. {p.quantity} units
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {intelTab === "activity" && (
              <div className="divide-y divide-[var(--border-color)]">
                {summary?.recent_activities.map((act) => (
                  <div key={act.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Activity className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                      <span className="font-medium truncate">{act.summary}</span>
                    </div>
                    <span className="text-[var(--text-secondary)] shrink-0">
                      {act.user_name}
                    </span>
                  </div>
                ))}
                {(!summary || summary.recent_activities.length === 0) && (
                  <div className="text-xs text-[var(--text-secondary)] py-4">
                    No recent activity recorded yet.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
