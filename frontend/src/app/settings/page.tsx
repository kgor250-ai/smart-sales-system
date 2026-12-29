"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Database, RefreshCw, Settings, Sliders, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ConfirmDialog, Skeleton } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch } from "@/lib/api";
import { useRealtimeSync } from "@/lib/useRealtimeSync";
import type { DemoStatus, SegmentConfig, SegmentationSummary } from "@/lib/types";

export default function SettingsPage() {
  const { user, activeOrgId, switchOrganization } = useAuth();
  const { toast } = useToast();
  const canEditSeg = user?.role === "admin" || user?.role === "marketing";
  const isAdmin = user?.role === "admin";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cfg, setCfg] = useState<SegmentConfig | null>(null);
  const [segCounts, setSegCounts] = useState<Record<string, number> | null>(null);

  const [demoStatus, setDemoStatus] = useState<DemoStatus | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);
  const [confirmResetDemo, setConfirmResetDemo] = useState(false);

  const loadSettings = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const seg = await apiFetch<SegmentationSummary>("/api/segments");
      setCfg(seg.config);
      setSegCounts(seg.counts);

      if (isAdmin) {
        const ds = await apiFetch<DemoStatus>("/api/demo/status");
        setDemoStatus(ds);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load settings", "error");
    } finally {
      setLoading(false);
    }
  }, [user, isAdmin, activeOrgId, toast]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useRealtimeSync(loadSettings);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfg) return;
    setSaving(true);
    try {
      await apiFetch<SegmentConfig>("/api/segments/config", {
        method: "PUT",
        body: JSON.stringify(cfg),
      });
      // Immediately fetch recalculated segments so counts reflect updated thresholds
      const refreshed = await apiFetch<SegmentationSummary>("/api/segments");
      setCfg(refreshed.config);
      setSegCounts(refreshed.counts);
      toast("Segmentation rules saved and customer segments recalculated.", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save segmentation rules", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDemoAction = async (action: "load" | "reset" | "clear" | "regenerate-dates") => {
    setDemoBusy(true);
    try {
      const res = await apiFetch<DemoStatus>(`/api/demo/${action}`, { method: "POST" });
      setDemoStatus(res);
      setConfirmClearDemo(false);
      setConfirmResetDemo(false);
      toast(
        action === "clear"
          ? "Demo workspace cleared."
          : action === "regenerate-dates"
          ? "Demo follow-up dates regenerated relative to today."
          : `Demo workspace ${action === "load" ? "loaded" : "reset"} (250 customers, 100 products, 1,500 sales, 150 quotes).`,
        "success"
      );
      window.dispatchEvent(new CustomEvent("smart-sales:sync"));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Demo operation failed", "error");
    } finally {
      setDemoBusy(false);
    }
  };

  if (user && !canEditSeg) {
    return (
      <AppShell>
        <div className="surface-card p-8 text-center text-sm text-[var(--text-secondary)]">
          Access denied. Settings are restricted to Admin and Marketing roles.
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center gap-3">
          <Settings className="w-6 h-6 text-[var(--primary)]" />
          <div>
            <h1 className="text-[26px] font-semibold tracking-tight">Settings</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-0.5">
              Centralized system configuration for segmentation rules and workspace data.
            </p>
          </div>
        </div>

        {/* Business Profile */}
        <div className="surface-card p-6 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <div className="text-[var(--text-secondary)]">Currency</div>
            <div className="text-sm font-semibold mt-0.5">INR (₹)</div>
          </div>
          <div>
            <div className="text-[var(--text-secondary)]">Time Zone</div>
            <div className="text-sm font-semibold mt-0.5">Asia/Kolkata (IST)</div>
          </div>
          <div>
            <div className="text-[var(--text-secondary)]">Email Mode (Demo)</div>
            <div className="text-sm font-semibold mt-0.5">Disabled (Safe Simulation)</div>
          </div>
        </div>

        {/* Segmentation Rules */}
        <div className="surface-card p-6 space-y-5">
          <div className="flex items-start gap-3 border-b border-[var(--border-color)] pb-4">
            <div className="w-9 h-9 rounded-lg bg-[#F0FDFA] text-[#0F766E] flex items-center justify-center shrink-0">
              <Sliders className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold">Segmentation Rules</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Configure thresholds used to automatically classify customers into High-Value, Regular, New, and Inactive segments. Saving recalculates all customer segments and updates dashboard statistics.
              </p>
            </div>
          </div>

          {loading || !cfg ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <form onSubmit={handleSaveConfig} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    High-Value Minimum Spend (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    required
                    value={cfg.high_value_min_spend}
                    onChange={(e) =>
                      setCfg({ ...cfg, high_value_min_spend: parseFloat(e.target.value) || 0 })
                    }
                    className="input-base w-full px-3 py-2 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    High-Value Minimum Orders
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={cfg.high_value_min_orders}
                    onChange={(e) =>
                      setCfg({ ...cfg, high_value_min_orders: parseInt(e.target.value || "1", 10) })
                    }
                    className="input-base w-full px-3 py-2 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Regular Minimum Orders
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={cfg.regular_min_orders}
                    onChange={(e) =>
                      setCfg({ ...cfg, regular_min_orders: parseInt(e.target.value || "1", 10) })
                    }
                    className="input-base w-full px-3 py-2 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Inactive Threshold (Days)
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={cfg.inactive_days}
                    onChange={(e) =>
                      setCfg({ ...cfg, inactive_days: parseInt(e.target.value || "1", 10) })
                    }
                    className="input-base w-full px-3 py-2 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    New Customer Window (Days)
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={cfg.new_customer_days}
                    onChange={(e) =>
                      setCfg({ ...cfg, new_customer_days: parseInt(e.target.value || "1", 10) })
                    }
                    className="input-base w-full px-3 py-2 tabular-nums"
                  />
                </div>
              </div>

              {segCounts && (
                <div className="surface-subtle p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  {(["High-value", "Regular", "New", "Inactive"] as const).map((s) => (
                    <div key={s}>
                      <div className="text-[var(--text-secondary)]">{s}</div>
                      <div className="text-base font-semibold tabular-nums">{segCounts[s] || 0}</div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-primary px-5 py-2 text-sm cursor-pointer"
                >
                  {saving ? "Saving & Recalculating..." : "Save Segmentation Rules"}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Demo Workspace Data Management (Admin only) */}
        {isAdmin && (
          <div className="surface-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] pb-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-[#EEF2FF] text-[#4F46A5] flex items-center justify-center shrink-0">
                  <Database className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold">Demo Workspace Data</h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Manage the isolated Indian demo dataset (250 customers, 100 products, 15 categories, 1,500 sales, 150 quotations, 80 follow-ups, 30 campaigns, 300 reviews). Business Workspace records are never modified.
                  </p>
                </div>
              </div>
              {demoStatus && (
                <button
                  type="button"
                  onClick={() => {
                    switchOrganization(demoStatus.demo_org_id);
                    toast("Switched to Demo Workspace.", "info");
                  }}
                  className="btn-secondary px-3 py-1.5 text-xs cursor-pointer"
                >
                  Open Demo Workspace
                </button>
              )}
            </div>

            {demoStatus && (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-xs">
                {[
                  { label: "Customers", val: demoStatus.customers },
                  { label: "Products", val: demoStatus.products },
                  { label: "Categories", val: demoStatus.categories ?? 0 },
                  { label: "Sales", val: demoStatus.sales },
                  { label: "Quotations", val: demoStatus.quotations },
                  { label: "Follow-ups", val: demoStatus.follow_ups },
                  { label: "Campaigns", val: demoStatus.campaigns },
                  { label: "Reviews", val: demoStatus.feedback },
                  { label: "Team", val: demoStatus.team_members ?? 0 },
                  { label: "Notifications", val: demoStatus.notifications ?? 0 },
                  { label: "Activity Logs", val: demoStatus.activity_logs ?? 0 },
                ].map((s) => (
                  <div key={s.label} className="surface-subtle p-2.5">
                    <div className="text-[var(--text-secondary)]">{s.label}</div>
                    <div className="text-base font-semibold tabular-nums">{s.val}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={demoBusy || (demoStatus?.customers ?? 0) > 0}
                onClick={() => void handleDemoAction("load")}
                className="btn-primary px-4 py-2 text-xs cursor-pointer"
              >
                Load Demo Data
              </button>
              <button
                type="button"
                disabled={demoBusy}
                onClick={() => setConfirmResetDemo(true)}
                className="btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Reset Demo Data
              </button>
              <button
                type="button"
                disabled={demoBusy || (demoStatus?.quotations ?? 0) === 0}
                onClick={() => void handleDemoAction("regenerate-dates")}
                className="btn-secondary px-4 py-2 text-xs cursor-pointer"
              >
                Regenerate Demo Dates
              </button>
              <button
                type="button"
                disabled={demoBusy || (demoStatus?.customers ?? 0) === 0}
                onClick={() => setConfirmClearDemo(true)}
                className="px-4 py-2 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear Demo Data
              </button>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmResetDemo}
        title="Reset Demo Workspace?"
        description="This will replace any edits inside the Demo Workspace with the fresh 250-customer, 1,500-sale dataset. Your Business Workspace data will remain untouched."
        confirmLabel="Reset Demo Data"
        onConfirm={() => void handleDemoAction("reset")}
        onCancel={() => setConfirmResetDemo(false)}
      />

      <ConfirmDialog
        open={confirmClearDemo}
        title="Clear Demo Workspace?"
        description="This deletes all records inside the isolated Demo Workspace. Your Business Workspace data will remain untouched."
        confirmLabel="Clear Demo Data"
        danger
        onConfirm={() => void handleDemoAction("clear")}
        onCancel={() => setConfirmClearDemo(false)}
      />
    </AppShell>
  );
}
