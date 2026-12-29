"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, TrendingUp } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Badge, EmptyState } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { useRealtimeSync } from "@/lib/useRealtimeSync";
import type { ForecastDashboard, Product } from "@/lib/types";

export default function ForecastingPage() {
  const { activeOrgId } = useAuth();
  const { toast } = useToast();
  const [data, setData] = useState<ForecastDashboard | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [granularity, setGranularity] = useState<"monthly" | "daily">("monthly");
  const [preset, setPreset] = useState("all");
  const [productId, setProductId] = useState("");
  const [horizon, setHorizon] = useState("3");
  const [threshold, setThreshold] = useState("15");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const loadDashboard = useCallback(async () => {
    const params = new URLSearchParams({
      granularity,
      preset,
      horizon,
      decline_threshold_percent: threshold,
    });
    if (productId) params.set("product_id", productId);
    if (preset === "custom") {
      if (startDate) params.set("start_date", startDate);
      if (endDate) params.set("end_date", endDate);
    }
    try {
      const [fc, prods] = await Promise.all([
        apiFetch<ForecastDashboard>(`/api/forecasting?${params.toString()}`),
        apiFetch<Product[]>("/api/products"),
      ]);
      setData(fc);
      setProducts(prods);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load forecast", "error");
    }
  }, [activeOrgId, granularity, preset, productId, horizon, threshold, startDate, endDate, toast]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useRealtimeSync(loadDashboard);

  const series = data?.series || [];
  const maxRev = Math.max(100, ...series.map((p) => p.revenue));
  const svgW = 760;
  const svgH = 250;
  const padL = 56;
  const padR = 24;
  const padT = 18;
  const padB = 30;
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
      <div className="max-w-[1440px] mx-auto space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h1 className="text-[26px] font-semibold tracking-tight">
              Sales Forecasting &amp; Analytics
            </h1>
            <p className="text-sm text-[var(--text-secondary)] mt-0.5">
              Compare historical revenue against projected demand and monitor decline thresholds.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 items-center text-xs">
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value)}
              className="input-base px-3 py-2"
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
            <select
              value={granularity}
              onChange={(e) => setGranularity(e.target.value as "monthly" | "daily")}
              className="input-base px-3 py-2"
            >
              <option value="monthly">Monthly</option>
              <option value="daily">Daily</option>
            </select>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="input-base px-3 py-2"
            >
              <option value="">All Products</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {preset === "custom" && (
              <>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="input-base px-2.5 py-2"
                  title="Start date"
                />
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="input-base px-2.5 py-2"
                  title="End date"
                />
              </>
            )}
            <select
              value={horizon}
              onChange={(e) => setHorizon(e.target.value)}
              className="input-base px-3 py-2"
            >
              <option value="3">Forecast 3 periods</option>
              <option value="6">Forecast 6 periods</option>
            </select>
            <div className="flex items-center gap-1">
              <span className="text-[var(--text-secondary)]">Alert %:</span>
              <input
                type="number"
                min="1"
                max="90"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value || "15")}
                className="input-base w-16 px-2 py-2"
              />
            </div>
          </div>
        </div>

        {data && (
          <>
            {/* Alert Banner */}
            {data.falling_sales_alert.has_alert ? (
              <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-red-900 dark:bg-red-950/40 dark:border-red-800 dark:text-red-200 flex items-start gap-3 text-sm">
                <AlertTriangle className="w-5 h-5 shrink-0 text-[#DC2626] mt-0.5" />
                <div>
                  <div className="font-semibold">
                    Falling-Sales Alert ({data.falling_sales_alert.severity.toUpperCase()})
                  </div>
                  <div className="text-xs mt-0.5">{data.falling_sales_alert.message}</div>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200 flex items-start gap-3 text-sm">
                <CheckCircle2 className="w-5 h-5 shrink-0 text-[#15803D] mt-0.5" />
                <div>
                  <div className="font-semibold">Sales Performance Healthy</div>
                  <div className="text-xs mt-0.5">{data.falling_sales_alert.message}</div>
                </div>
              </div>
            )}

            {/* KPIs */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="surface-card p-5">
                <div className="text-xs text-[var(--text-secondary)]">Historical Revenue</div>
                <div className="text-2xl font-semibold tabular-nums mt-1">
                  {formatINR(data.total_historical_revenue)}
                </div>
              </div>
              <div className="surface-card p-5">
                <div className="text-xs text-[var(--text-secondary)]">Historical Orders</div>
                <div className="text-2xl font-semibold tabular-nums mt-1">
                  {data.total_historical_orders}
                </div>
              </div>
              <div className="surface-card p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[var(--text-secondary)]">Data Sufficiency</span>
                  <Badge variant={data.insufficient_data ? "warning" : "success"}>
                    {data.insufficient_data ? "Insufficient Data" : "Sufficient"}
                  </Badge>
                </div>
                <div className="text-xs text-[var(--text-secondary)] mt-2 flex items-start gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{data.limitations_note}</span>
                </div>
              </div>
            </div>

            {/* SVG Line Chart */}
            <div className="surface-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[18px] font-semibold">
                    Actual vs. Predicted Revenue ({data.granularity})
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Solid line = historical results; dashed line = forecasted periods.
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-0.5 bg-[#0F766E] inline-block" /> Actual Revenue
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-0.5 border-t-2 border-dashed border-[#475569] inline-block" />{" "}
                    Forecast
                  </span>
                </div>
              </div>

              {coords.length === 0 ? (
                <EmptyState
                  icon={TrendingUp}
                  title="No sales data for selected filters"
                  description="Record sales or widen your date range to generate forecasts."
                />
              ) : (
                <div>
                  <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-64 overflow-visible">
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
                          r={hoveredIdx === i ? 6 : 4}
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
                  <div className="mt-2 pt-2 border-t border-[var(--border-color)] text-xs text-[var(--text-secondary)] flex justify-between">
                    <span>
                      {hoveredIdx !== null && coords[hoveredIdx]
                        ? `${coords[hoveredIdx].period}: ${formatINR(coords[hoveredIdx].revenue)} (${coords[hoveredIdx].quantity} units • ${coords[hoveredIdx].is_forecast ? "Forecast" : "Actual"})`
                        : "Hover over data points to inspect period revenue and units"}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Product Demand Estimates */}
            <div className="surface-card overflow-x-auto">
              <div className="px-4 py-3 border-b border-[var(--border-color)] text-sm font-semibold">
                Product Demand Estimates
              </div>
              <table className="w-full text-sm text-left">
                <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-color)] text-xs uppercase text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3 text-right">Historical Qty</th>
                    <th className="px-4 py-3 text-right">Est. Next-Period Qty</th>
                    <th className="px-4 py-3 text-right">Historical Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {data.product_demand.map((pd, i) => (
                    <tr key={i} className="hover:bg-[var(--bg-hover)]">
                      <td className="px-4 py-3 font-medium">{pd.product_name}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{pd.historical_qty}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#0F766E]">
                        {pd.estimated_next_period_qty}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatINR(pd.historical_revenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
