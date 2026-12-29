"use client";

import { useSearchParams } from "next/navigation";
import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Mail, Monitor, Plus, Send, Smartphone } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Badge, ConfirmDialog, EmptyState } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch, getApiBase } from "@/lib/api";
import { useRealtimeSync } from "@/lib/useRealtimeSync";
import type { Campaign, CampaignPreview } from "@/lib/types";

function CampaignsInner() {
  const { user, activeOrgId } = useAuth();
  const { toast } = useToast();
  const searchParams = useSearchParams();

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [preview, setPreview] = useState<CampaignPreview | null>(null);
  const [showWizard, setShowWizard] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [confirmSendId, setConfirmSendId] = useState<Campaign | null>(null);

  const [name, setName] = useState("");
  const [targetSegment, setTargetSegment] = useState("All");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");

  useEffect(() => {
    if (searchParams.get("create") === "1") setShowWizard(true);
    const seg = searchParams.get("segment");
    if (seg) setTargetSegment(seg);
  }, [searchParams]);

  const loadCampaigns = useCallback(async () => {
    if (!user || (user.role !== "admin" && user.role !== "marketing")) return;
    try {
      const [list, prev] = await Promise.all([
        apiFetch<Campaign[]>("/api/campaigns"),
        apiFetch<CampaignPreview>(
          `/api/campaigns/preview?target_segment=${encodeURIComponent(targetSegment)}`
        ),
      ]);
      setCampaigns(list);
      setPreview(prev);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load campaigns", "error");
    }
  }, [user, activeOrgId, targetSegment, toast]);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  useRealtimeSync(loadCampaigns);

  const metrics = useMemo(() => {
    const totalSent = campaigns.reduce((s, c) => s + c.sent_count, 0);
    const totalOpens = campaigns.reduce((s, c) => s + c.open_count, 0);
    const totalClicks = campaigns.reduce((s, c) => s + c.click_count, 0);
    return {
      totalCampaigns: campaigns.length,
      totalSent,
      openRate: totalSent > 0 ? Math.round((totalOpens / totalSent) * 100) : 0,
      clickRate: totalSent > 0 ? Math.round((totalClicks / totalSent) * 100) : 0,
    };
  }, [campaigns]);

  const handleCreateDraft = async () => {
    try {
      await apiFetch<Campaign>("/api/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name,
          subject,
          message,
          target_segment: targetSegment,
          cta_url: ctaUrl || null,
        }),
      });
      toast("Campaign draft created.", "success");
      setShowWizard(false);
      setStep(1);
      setName("");
      setSubject("");
      setMessage("");
      setCtaUrl("");
      await loadCampaigns();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to create campaign", "error");
    }
  };

  const handleSendCampaign = async () => {
    if (!confirmSendId) return;
    try {
      const res = await apiFetch<Campaign>(`/api/campaigns/${confirmSendId.id}/send`, {
        method: "POST",
      });
      toast(`Campaign "${res.name}" sent to ${res.sent_count} eligible recipient(s).`, "success");
      setConfirmSendId(null);
      await loadCampaigns();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to send campaign", "error");
      setConfirmSendId(null);
    }
  };

  const simulateEvent = async (url: string, label: string) => {
    await fetch(url, { method: "GET", redirect: "manual" });
    toast(`${label} recorded.`, "info");
    window.dispatchEvent(new CustomEvent("smart-sales:sync", { detail: { path: url } }));
    await loadCampaigns();
  };

  if (user && user.role === "sales") {
    return (
      <AppShell>
        <div className="surface-card p-8 text-center text-sm text-[var(--text-secondary)]">
          Email campaigns are managed by Admin and Marketing roles.
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="max-w-[1440px] mx-auto space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-[26px] font-semibold tracking-tight">Email Campaigns</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-0.5">
              Target customer segments, preview emails, and monitor tracked opens, clicks, and unsubscribes.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowWizard((v) => !v)}
            className="btn-primary px-3.5 py-2 text-sm inline-flex items-center gap-1.5 cursor-pointer self-start"
          >
            <Plus className="w-4 h-4" />
            {showWizard ? "Close Wizard" : "New Campaign"}
          </button>
        </div>

        {/* Metrics Strip (Only real tracked metrics) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="surface-card p-4">
            <div className="text-xs text-[var(--text-secondary)]">Total Campaigns</div>
            <div className="text-2xl font-semibold tabular-nums mt-1">{metrics.totalCampaigns}</div>
          </div>
          <div className="surface-card p-4">
            <div className="text-xs text-[var(--text-secondary)]">Emails Sent</div>
            <div className="text-2xl font-semibold tabular-nums mt-1">{metrics.totalSent}</div>
          </div>
          <div className="surface-card p-4">
            <div className="text-xs text-[var(--text-secondary)]">Tracked Open Rate</div>
            <div className="text-2xl font-semibold tabular-nums mt-1">{metrics.openRate}%</div>
          </div>
          <div className="surface-card p-4">
            <div className="text-xs text-[var(--text-secondary)]">Tracked Click Rate</div>
            <div className="text-2xl font-semibold tabular-nums mt-1">{metrics.clickRate}%</div>
          </div>
        </div>

        {/* Multi-Step Campaign Creation Wizard */}
        {showWizard && (
          <div className="surface-card p-6 space-y-5">
            <div className="flex flex-wrap gap-2 text-xs font-medium">
              {[
                { s: 1, label: "1. Details" },
                { s: 2, label: "2. Audience" },
                { s: 3, label: "3. Design Email" },
                { s: 4, label: "4. Preview & Save" },
              ].map((st) => (
                <button
                  key={st.s}
                  type="button"
                  onClick={() => setStep(st.s as 1 | 2 | 3 | 4)}
                  className={`px-3 py-1.5 rounded-lg border cursor-pointer ${
                    step === st.s
                      ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                      : "btn-secondary"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {step === 1 && (
              <div className="space-y-4 max-w-lg">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Campaign Name *
                  </label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Spring Accessory Promotion"
                    className="input-base w-full px-3 py-2"
                  />
                </div>
                <button
                  type="button"
                  disabled={!name.trim()}
                  onClick={() => setStep(2)}
                  className="btn-primary px-4 py-2 text-sm cursor-pointer"
                >
                  Next: Select Audience →
                </button>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <div className="max-w-sm">
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Target Customer Segment
                  </label>
                  <select
                    value={targetSegment}
                    onChange={(e) => setTargetSegment(e.target.value)}
                    className="input-base w-full px-3 py-2"
                  >
                    <option value="All">All Subscribed Customers</option>
                    <option value="High-value">High-value</option>
                    <option value="Regular">Regular</option>
                    <option value="New">New</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
                {preview && (
                  <div className="surface-subtle p-4 text-xs space-y-1">
                    <div>
                      Eligible subscribed recipients:{" "}
                      <strong className="text-[#15803D]">{preview.eligible_count}</strong>
                    </div>
                    <div>
                      Excluded (unsubscribed):{" "}
                      <strong className="text-[#B45309]">
                        {preview.excluded_unsubscribed_count}
                      </strong>
                    </div>
                  </div>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="btn-secondary px-4 py-2 text-sm cursor-pointer"
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="btn-primary px-4 py-2 text-sm cursor-pointer"
                  >
                    Next: Design Email →
                  </button>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4 max-w-xl">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Subject Line *
                  </label>
                  <input
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Exclusive 15% offer on compatible accessories"
                    className="input-base w-full px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Email Body *
                  </label>
                  <textarea
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Write your campaign message..."
                    className="input-base w-full px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    CTA Link URL (optional)
                  </label>
                  <input
                    value={ctaUrl}
                    onChange={(e) => setCtaUrl(e.target.value)}
                    placeholder="https://example.com/offer"
                    className="input-base w-full px-3 py-2"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="btn-secondary px-4 py-2 text-sm cursor-pointer"
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    disabled={!subject.trim() || !message.trim()}
                    onClick={() => setStep(4)}
                    className="btn-primary px-4 py-2 text-sm cursor-pointer"
                  >
                    Next: Preview &amp; Review →
                  </button>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                    Email Preview
                  </span>
                  <div className="inline-flex rounded-lg border border-[var(--border-color)] p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setPreviewDevice("desktop")}
                      className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 cursor-pointer ${
                        previewDevice === "desktop" ? "bg-[var(--bg-subtle)] font-semibold" : ""
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" /> Desktop
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDevice("mobile")}
                      className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 cursor-pointer ${
                        previewDevice === "mobile" ? "bg-[var(--bg-subtle)] font-semibold" : ""
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" /> Mobile
                    </button>
                  </div>
                </div>

                <div
                  className={`mx-auto surface-subtle p-5 space-y-3 ${
                    previewDevice === "mobile" ? "max-w-xs" : "max-w-2xl"
                  }`}
                >
                  <div className="text-xs text-[var(--text-secondary)]">
                    Audience: <strong>{targetSegment}</strong> ({preview?.eligible_count || 0}{" "}
                    recipients)
                  </div>
                  <div className="text-base font-semibold border-b border-[var(--border-color)] pb-2">
                    {subject}
                  </div>
                  <div className="text-sm whitespace-pre-wrap leading-relaxed">{message}</div>
                  {ctaUrl && (
                    <div className="pt-2">
                      <span className="inline-block px-4 py-2 rounded-lg bg-[var(--primary)] text-white text-xs font-medium">
                        View Offer
                      </span>
                    </div>
                  )}
                  <div className="pt-3 border-t border-[var(--border-color)] text-[11px] text-[var(--text-secondary)]">
                    An unsubscribe link is automatically included in every campaign email.
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="btn-secondary px-4 py-2 text-sm cursor-pointer"
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCreateDraft()}
                    className="btn-primary px-5 py-2 text-sm cursor-pointer"
                  >
                    Save Campaign Draft
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Campaigns Table */}
        <div className="surface-card overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-color)] text-xs uppercase text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3">Campaign</th>
                <th className="px-4 py-3">Segment</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Sent</th>
                <th className="px-4 py-3 text-right">Opens</th>
                <th className="px-4 py-3 text-right">Clicks</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {campaigns.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={Mail}
                      title="No campaigns yet"
                      description="Create a targeted email campaign to engage a customer segment."
                    />
                  </td>
                </tr>
              ) : (
                campaigns.map((c) => (
                  <tr key={c.id} className="hover:bg-[var(--bg-hover)]">
                    <td className="px-4 py-3">
                      <div className="font-medium">{c.name}</div>
                      <div className="text-xs text-[var(--text-secondary)]">{c.subject}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge>{c.target_segment}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          c.status === "Completed" || c.status === "Sent"
                            ? "success"
                            : c.status === "Running"
                            ? "primary"
                            : c.status === "Scheduled"
                            ? "ai"
                            : c.status === "Cancelled"
                            ? "danger"
                            : "warning"
                        }
                      >
                        {c.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{c.sent_count}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{c.open_count}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{c.click_count}</td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap text-xs">
                      {c.status === "Draft" || c.status === "Scheduled" ? (
                        <button
                          type="button"
                          onClick={() => setConfirmSendId(c)}
                          className="font-medium text-[var(--primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" /> Send
                        </button>
                      ) : (
                        c.recipients.length > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void simulateEvent(
                                  `${getApiBase()}/api/campaigns/track/open/${c.recipients[0].tracking_token}`,
                                  "Test open"
                                )
                              }
                              className="text-[var(--text-secondary)] hover:underline cursor-pointer"
                            >
                              Test Open
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void simulateEvent(
                                  `${getApiBase()}/api/campaigns/track/click/${c.recipients[0].tracking_token}`,
                                  "Test click"
                                )
                              }
                              className="text-[var(--primary)] hover:underline cursor-pointer"
                            >
                              Test Click
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void simulateEvent(
                                  `${getApiBase()}/api/campaigns/unsubscribe/${c.recipients[0].tracking_token}`,
                                  `Unsubscribed ${c.recipients[0].recipient_email}`
                                )
                              }
                              className="text-[#DC2626] hover:underline cursor-pointer"
                            >
                              Test Unsub
                            </button>
                          </>
                        )
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <p className="text-[11px] text-[var(--text-secondary)]">
          Note: Open and click metrics are engagement indicators and may be affected by email-client privacy features.
        </p>
      </div>

      <ConfirmDialog
        open={Boolean(confirmSendId)}
        title={`Send "${confirmSendId?.name}"?`}
        description={`This will send the campaign to all eligible subscribed customers in the "${confirmSendId?.target_segment}" segment (unsubscribed customers are automatically excluded).`}
        confirmLabel="Confirm & Send"
        onConfirm={() => void handleSendCampaign()}
        onCancel={() => setConfirmSendId(null)}
      />
    </AppShell>
  );
}

export default function CampaignsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[var(--bg-app)] text-sm text-[var(--text-secondary)]">
          Loading...
        </div>
      }
    >
      <CampaignsInner />
    </Suspense>
  );
}
