"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  Download,
  FileText,
  Kanban,
  Mail,
  Plus,
  Search,
  Table as TableIcon,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Badge, EmptyState, Skeleton } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch, downloadFile } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { useRealtimeSync } from "@/lib/useRealtimeSync";
import type {
  Customer,
  Product,
  Quotation,
  QuoteStatus,
  RemindersResponse,
} from "@/lib/types";

interface DraftItem {
  product_id: string;
  quantity: number;
  discount_percent: number;
}

type ViewMode = "table" | "kanban" | "followups";

function QuotationsInner() {
  const { user, activeOrgId } = useAuth();
  const { toast } = useToast();
  const searchParams = useSearchParams();

  const initialView = (searchParams.get("view") as ViewMode | null) || "table";
  const [viewMode, setViewMode] = useState<ViewMode>(initialView);
  useEffect(() => {
    const v = searchParams.get("view") as ViewMode | null;
    if (v && ["table", "kanban", "followups"].includes(v)) setViewMode(v);
  }, [searchParams]);

  const [loading, setLoading] = useState(true);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [reminders, setReminders] = useState<RemindersResponse | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  // Two-column Builder
  const [showBuilder, setShowBuilder] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [quoteDiscount, setQuoteDiscount] = useState("0");
  const [validUntil, setValidUntil] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [followUpNotes, setFollowUpNotes] = useState("");
  const [notes, setNotes] = useState("Standard payment terms: Net 14 days.");
  const [items, setItems] = useState<DraftItem[]>([
    { product_id: "", quantity: 1, discount_percent: 0 },
  ]);
  const [saving, setSaving] = useState(false);

  // Email modal
  const [emailTarget, setEmailTarget] = useState<Quotation | null>(null);
  const [emailTo, setEmailTo] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailMessage, setEmailMessage] = useState("");

  // Reschedule follow-up state
  const [rescheduleId, setRescheduleId] = useState<number | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState("");

  useEffect(() => {
    if (searchParams.get("create") === "1") {
      setShowBuilder(true);
      const cid = searchParams.get("customer_id");
      if (cid) setCustomerId(cid);
    }
  }, [searchParams]);

  const loadData = useCallback(async () => {
    if (!user || (user.role !== "admin" && user.role !== "sales")) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (searchQuery.trim()) params.set("q", searchQuery.trim());
      const qs = params.toString() ? `?${params.toString()}` : "";
      const [q, r, c, p] = await Promise.all([
        apiFetch<Quotation[]>(`/api/quotations${qs}`),
        apiFetch<RemindersResponse>("/api/quotations/reminders"),
        apiFetch<Customer[]>("/api/customers"),
        apiFetch<Product[]>("/api/products"),
      ]);
      setQuotations(q);
      setReminders(r);
      setCustomers(c);
      setProducts(p);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load quotations", "error");
    } finally {
      setLoading(false);
    }
  }, [user, activeOrgId, statusFilter, searchQuery, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useRealtimeSync(loadData);

  const productMap = useMemo(() => new Map(products.map((p) => [String(p.id), p])), [products]);
  const selectedCustomer = useMemo(
    () => customers.find((c) => String(c.id) === customerId),
    [customers, customerId]
  );

  const computedSubtotal = items.reduce((sum, item) => {
    const prod = productMap.get(item.product_id);
    if (!prod) return sum;
    return sum + prod.unit_price * item.quantity * (1 - item.discount_percent / 100);
  }, 0);
  const discPct = parseFloat(quoteDiscount || "0") || 0;
  const computedDiscount = computedSubtotal * (discPct / 100);
  const computedTotal = computedSubtotal - computedDiscount;

  const summary = useMemo(() => {
    const pending = quotations.filter((q) => q.status === "Pending");
    const won = quotations.filter((q) => q.status === "Won");
    const lost = quotations.filter((q) => q.status === "Lost");
    return {
      pendingVal: pending.reduce((s, q) => s + q.total_amount, 0),
      wonVal: won.reduce((s, q) => s + q.total_amount, 0),
      lostVal: lost.reduce((s, q) => s + q.total_amount, 0),
      pendingCount: pending.length,
      wonCount: won.length,
      lostCount: lost.length,
    };
  }, [quotations]);

  const todayStr = new Date().toISOString().slice(0, 10);

  const handleCreateQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validUntil && validUntil < todayStr) {
      toast("Expiry date (Valid Until) cannot be in the past.", "error");
      return;
    }
    if (followUpDate && followUpDate < todayStr) {
      toast("Follow-up date cannot be in the past.", "error");
      return;
    }
    if (validUntil && followUpDate && followUpDate > validUntil) {
      toast("Follow-up date must be on or before the expiry date.", "error");
      return;
    }
    setSaving(true);
    try {
      await apiFetch("/api/quotations", {
        method: "POST",
        body: JSON.stringify({
          customer_id: Number(customerId),
          discount_percent: discPct,
          valid_until: validUntil || null,
          follow_up_date: followUpDate || null,
          follow_up_notes: followUpNotes || null,
          notes: notes || null,
          items: items.map((i) => ({
            product_id: Number(i.product_id),
            quantity: i.quantity,
            discount_percent: i.discount_percent,
          })),
        }),
      });
      toast("Quotation created successfully.", "success");
      setShowBuilder(false);
      setCustomerId("");
      setQuoteDiscount("0");
      setValidUntil("");
      setFollowUpDate("");
      setFollowUpNotes("");
      setItems([{ product_id: "", quantity: 1, discount_percent: 0 }]);
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to create quotation", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (q: Quotation, newStatus: QuoteStatus, convertToSale = false) => {
    try {
      await apiFetch(`/api/quotations/${q.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: newStatus,
          convert_to_sale: convertToSale,
          payment_status: "Paid",
        }),
      });
      toast(
        convertToSale
          ? `${q.quote_number} marked Won and converted to Sale.`
          : `${q.quote_number} marked ${newStatus}.`,
        "success"
      );
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Status update failed", "error");
    }
  };

  const handleConvertToSale = async (q: Quotation) => {
    try {
      await apiFetch(`/api/quotations/${q.id}/convert-to-sale`, { method: "POST" });
      toast(`${q.quote_number} converted to a linked Sale.`, "success");
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Conversion failed", "error");
    }
  };

  const handleReschedule = async (q: Quotation) => {
    if (!rescheduleDate) return;
    if (rescheduleDate < todayStr) {
      toast("Follow-up date cannot be in the past.", "error");
      return;
    }
    try {
      await apiFetch(`/api/quotations/${q.id}`, {
        method: "PATCH",
        body: JSON.stringify({ follow_up_date: rescheduleDate }),
      });
      toast(`Rescheduled ${q.quote_number} follow-up to ${rescheduleDate}.`, "success");
      setRescheduleId(null);
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Reschedule failed", "error");
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailTarget) return;
    try {
      await apiFetch(`/api/quotations/${emailTarget.id}/send-email`, {
        method: "POST",
        body: JSON.stringify({
          recipient_email: emailTo || null,
          subject: emailSubject || null,
          message: emailMessage || null,
        }),
      });
      toast(`Quotation ${emailTarget.quote_number} sent/logged.`, "success");
      setEmailTarget(null);
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to send email", "error");
    }
  };

  if (user && user.role === "marketing") {
    return (
      <AppShell>
        <div className="surface-card p-8 text-center text-sm text-[var(--text-secondary)]">
          Quotations &amp; Follow-ups are restricted to Admin and Sales roles.
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="max-w-[1440px] mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-[26px] font-semibold tracking-tight">Quotations &amp; Follow-ups</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-0.5">
              Prepare quotations with live preview, track pipeline stages, and manage follow-up schedules.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] p-0.5 text-xs">
              {(
                [
                  { id: "table", label: "Table", icon: TableIcon },
                  { id: "kanban", label: "Kanban", icon: Kanban },
                  { id: "followups", label: "Follow-ups", icon: CalendarClock },
                ] as { id: ViewMode; label: string; icon: React.ComponentType<{ className?: string }> }[]
              ).map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setViewMode(m.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium cursor-pointer transition ${
                      viewMode === m.id
                        ? "bg-[#0F766E] text-white"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {m.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setShowBuilder((v) => !v)}
              className="btn-primary px-3.5 py-2 text-sm inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {showBuilder ? "Close Builder" : "New Quotation"}
            </button>
          </div>
        </div>

        {/* Pipeline Value Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="surface-card p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-[var(--text-secondary)]">Pending Pipeline</div>
              <div className="text-xl font-semibold tabular-nums mt-0.5">
                {formatINR(summary.pendingVal)}
              </div>
            </div>
            <Badge variant="warning">{summary.pendingCount} Pending</Badge>
          </div>
          <div className="surface-card p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-[var(--text-secondary)]">Won Value</div>
              <div className="text-xl font-semibold tabular-nums mt-0.5">
                {formatINR(summary.wonVal)}
              </div>
            </div>
            <Badge variant="success">{summary.wonCount} Won</Badge>
          </div>
          <div className="surface-card p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-[var(--text-secondary)]">Lost Value</div>
              <div className="text-xl font-semibold tabular-nums mt-0.5">
                {formatINR(summary.lostVal)}
              </div>
            </div>
            <Badge variant="danger">{summary.lostCount} Lost</Badge>
          </div>
        </div>

        {/* TWO-COLUMN QUOTATION BUILDER & LIVE DOCUMENT PREVIEW */}
        {showBuilder && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleCreateQuotation}
              className="lg:col-span-7 surface-card p-5 space-y-4"
            >
              <div className="text-base font-semibold">Quotation Editor</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Customer *
                  </label>
                  <select
                    required
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className="input-base w-full px-3 py-2"
                  >
                    <option value="">Select customer...</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.email})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Quote Discount %
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={quoteDiscount}
                    onChange={(e) => setQuoteDiscount(e.target.value)}
                    className="input-base w-full px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Expiry Date (Valid Until)
                  </label>
                  <input
                    type="date"
                    min={todayStr}
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                    className="input-base w-full px-3 py-2"
                  />
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                    Last date this quote pricing remains valid for the customer.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Follow-up Date
                  </label>
                  <input
                    type="date"
                    min={todayStr}
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    className="input-base w-full px-3 py-2"
                  />
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                    Reminder date to contact the customer before expiry.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-[var(--text-secondary)]">Line Items</div>
                {items.map((item, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      required
                      value={item.product_id}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx].product_id = e.target.value;
                        setItems(next);
                      }}
                      className="input-base col-span-6 px-3 py-2"
                    >
                      <option value="">Select product...</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({formatINR(p.unit_price)})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="1"
                      required
                      value={item.quantity}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx].quantity = Math.max(1, parseInt(e.target.value || "1", 10));
                        setItems(next);
                      }}
                      placeholder="Qty"
                      className="input-base col-span-2 px-2.5 py-2"
                    />
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={item.discount_percent}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx].discount_percent = parseFloat(e.target.value || "0") || 0;
                        setItems(next);
                      }}
                      placeholder="Disc%"
                      className="input-base col-span-3 px-2.5 py-2"
                    />
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setItems(items.filter((_, i) => i !== idx))}
                        className="col-span-1 text-red-600 flex justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setItems([...items, { product_id: "", quantity: 1, discount_percent: 0 }])
                  }
                  className="text-xs font-medium text-[var(--primary)] hover:underline cursor-pointer"
                >
                  + Add Line Item
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={followUpNotes}
                  onChange={(e) => setFollowUpNotes(e.target.value)}
                  placeholder="Follow-up reminder notes"
                  className="input-base px-3 py-2"
                />
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Terms & conditions"
                  className="input-base px-3 py-2"
                />
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-primary px-5 py-2 text-sm cursor-pointer"
                >
                  {saving ? "Saving..." : "Save Quotation"}
                </button>
              </div>
            </form>

            {/* Live Document Preview */}
            <div className="lg:col-span-5 surface-card p-6 flex flex-col justify-between space-y-4">
              <div className="space-y-4">
                <div className="flex items-start justify-between border-b border-[var(--border-color)] pb-4">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-[var(--primary)]">
                      Live Quotation Preview
                    </div>
                    <div className="text-lg font-semibold mt-0.5">Smart Sales System</div>
                  </div>
                  <div className="text-right text-xs text-[var(--text-secondary)]">
                    <div>Issue: {new Date().toISOString().slice(0, 10)}</div>
                    <div>Valid Until: {validUntil || "—"}</div>
                  </div>
                </div>

                <div className="text-xs space-y-0.5">
                  <div className="text-[var(--text-secondary)] uppercase font-semibold">Bill To</div>
                  <div className="text-sm font-medium">
                    {selectedCustomer ? selectedCustomer.name : "Select a customer"}
                  </div>
                  {selectedCustomer && (
                    <div className="text-[var(--text-secondary)]">
                      {selectedCustomer.company ? `${selectedCustomer.company} • ` : ""}
                      {selectedCustomer.email}
                    </div>
                  )}
                </div>

                <div className="border-t border-b border-[var(--border-color)] py-2 space-y-1.5 text-xs">
                  {items.map((item, i) => {
                    const p = productMap.get(item.product_id);
                    if (!p) return null;
                    const line =
                      p.unit_price * item.quantity * (1 - item.discount_percent / 100);
                    return (
                      <div key={i} className="flex justify-between">
                        <span>
                          {p.name} × {item.quantity}
                          {item.discount_percent > 0 ? ` (-${item.discount_percent}%)` : ""}
                        </span>
                        <span className="font-medium tabular-nums">{formatINR(line)}</span>
                      </div>
                    );
                  })}
                  {items.every((i) => !i.product_id) && (
                    <div className="text-[var(--text-secondary)] py-2">
                      Add products to preview line items...
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1.5 text-xs pt-2">
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatINR(computedSubtotal)}</span>
                </div>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>Discount ({discPct}%)</span>
                  <span className="tabular-nums">-{formatINR(computedDiscount)}</span>
                </div>
                <div className="flex justify-between text-base font-semibold pt-2 border-t border-[var(--border-color)]">
                  <span>Grand Total</span>
                  <span className="tabular-nums text-[var(--primary)]">
                    {formatINR(computedTotal)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Filter Bar (for Table & Kanban) */}
        {viewMode !== "followups" && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-1.5">
              {["", "Pending", "Won", "Lost"].map((st) => (
                <button
                  key={st || "all"}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    statusFilter === st
                      ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                      : "btn-secondary"
                  }`}
                >
                  {st || "All"}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search quote # or customer..."
                className="input-base pl-9 pr-3 py-1.5 w-60 text-xs"
              />
            </div>
          </div>
        )}

        {/* TABLE VIEW */}
        {viewMode === "table" && (
          <div className="surface-card overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-color)] text-xs uppercase text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-3">Quote #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Follow-up</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="p-4">
                      <Skeleton className="h-6 w-full" />
                    </td>
                  </tr>
                ) : quotations.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState
                        icon={FileText}
                        title="No quotations found"
                        description="Create a new quotation to start tracking deals and follow-ups."
                      />
                    </td>
                  </tr>
                ) : (
                  quotations.map((q) => (
                    <tr key={q.id} className="hover:bg-[var(--bg-hover)]">
                      <td className="px-4 py-3 font-mono text-xs">
                        <div>{q.quote_number}</div>
                        {q.sent_at && (
                          <div className="text-[11px] text-[#15803D] font-sans">
                            Emailed ({q.email_logs.length})
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{q.customer_name}</div>
                        <div className="text-xs text-[var(--text-secondary)]">{q.customer_email}</div>
                      </td>
                      <td className="px-4 py-3">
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
                        {q.linked_sale_id && (
                          <div className="text-[11px] text-[var(--primary)] mt-0.5">
                            Sale #{q.linked_sale_id}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                        <div className="tabular-nums">{q.follow_up_date || "—"}</div>
                        {q.follow_up_notes && (
                          <div className="truncate max-w-[180px]">{q.follow_up_notes}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {formatINR(q.total_amount)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap text-xs">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void downloadFile(`/api/quotations/${q.id}/pdf`, `${q.quote_number}.pdf`)
                            }
                            className="btn-secondary px-2.5 py-1 text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" /> PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEmailTarget(q);
                              setEmailTo(q.customer_email || "");
                              setEmailSubject(`Quotation ${q.quote_number}`);
                              setEmailMessage("");
                            }}
                            className="px-2.5 py-1 rounded-md border border-[var(--primary)]/30 bg-[var(--primary-soft)] text-[var(--primary)] font-medium hover:opacity-90 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Mail className="w-3.5 h-3.5" /> Email
                          </button>
                          {q.status === "Pending" && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleStatusChange(q, "Won", true)}
                                className="px-2.5 py-1 rounded-md border border-emerald-600/30 bg-emerald-50 text-[#15803D] font-medium hover:bg-emerald-100 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" /> Mark Won &amp; Sale
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleStatusChange(q, "Lost", false)}
                                className="px-2.5 py-1 rounded-md border border-red-600/30 bg-red-50 text-[#DC2626] font-medium hover:bg-red-100 cursor-pointer"
                              >
                                Mark Lost
                              </button>
                            </>
                          )}
                          {q.status === "Won" && !q.linked_sale_id && (
                            <button
                              type="button"
                              onClick={() => void handleConvertToSale(q)}
                              className="px-2.5 py-1 rounded-md border border-emerald-600/30 bg-emerald-50 text-[#15803D] font-medium hover:bg-emerald-100 cursor-pointer"
                            >
                              Convert to Sale
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* KANBAN VIEW */}
        {viewMode === "kanban" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(["Pending", "Won", "Lost"] as QuoteStatus[]).map((stage) => {
              const stageQuotes = quotations.filter((q) => q.status === stage);
              return (
                <div key={stage} className="surface-subtle p-3.5 space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs font-semibold uppercase tracking-wide">{stage}</span>
                    <Badge
                      variant={
                        stage === "Won" ? "success" : stage === "Lost" ? "danger" : "warning"
                      }
                    >
                      {stageQuotes.length}
                    </Badge>
                  </div>
                  <div className="space-y-2.5">
                    {stageQuotes.map((q) => (
                      <div key={q.id} className="surface-card p-3.5 space-y-2 text-xs">
                        <div className="flex justify-between font-medium">
                          <span className="font-mono">{q.quote_number}</span>
                          <span className="font-semibold tabular-nums">
                            {formatINR(q.total_amount)}
                          </span>
                        </div>
                        <div className="text-[var(--text-secondary)]">{q.customer_name}</div>
                        {q.follow_up_date && (
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            Follow-up: {q.follow_up_date}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2 pt-1 border-t border-[var(--border-color)]">
                          <button
                            type="button"
                            onClick={() =>
                              void downloadFile(
                                `/api/quotations/${q.id}/pdf`,
                                `${q.quote_number}.pdf`
                              )
                            }
                            className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            PDF
                          </button>
                          {stage === "Pending" && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleStatusChange(q, "Won", true)}
                                className="text-[#15803D] font-medium cursor-pointer"
                              >
                                Win &amp; Sale
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleStatusChange(q, "Lost", false)}
                                className="text-[#DC2626] font-medium cursor-pointer"
                              >
                                Mark Lost
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                    {stageQuotes.length === 0 && (
                      <div className="py-6 text-center text-xs text-[var(--text-secondary)]">
                        No {stage.toLowerCase()} quotes
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* FOLLOW-UPS VIEW */}
        {viewMode === "followups" && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { title: "Overdue", items: reminders?.overdue || [], variant: "danger" as const },
              { title: "Due Today", items: reminders?.due_today || [], variant: "warning" as const },
              { title: "Upcoming", items: reminders?.upcoming || [], variant: "primary" as const },
              {
                title: "Completed (Won/Lost)",
                items: quotations.filter((q) => q.status !== "Pending"),
                variant: "success" as const,
              },
            ].map((col) => (
              <div key={col.title} className="surface-subtle p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase">{col.title}</span>
                  <Badge variant={col.variant}>{col.items.length}</Badge>
                </div>
                <div className="space-y-2">
                  {col.items.map((q) => (
                    <div key={q.id} className="surface-card p-3 space-y-1.5 text-xs">
                      <div className="flex justify-between font-medium">
                        <span>{q.quote_number}</span>
                        <span className="tabular-nums">{formatINR(q.total_amount)}</span>
                      </div>
                      <div className="text-[var(--text-secondary)]">{q.customer_name}</div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        {q.follow_up_date || "No date"} • {q.follow_up_notes || q.status}
                      </div>
                      {q.status === "Pending" && (
                        <div className="space-y-2 pt-2 border-t border-[var(--border-color)]">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleStatusChange(q, "Won", true)}
                              className="px-2 py-1 rounded-md border border-emerald-600/30 bg-emerald-50 text-[#15803D] font-medium inline-flex items-center gap-1 hover:bg-emerald-100 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Mark Won &amp; Sale
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleStatusChange(q, "Lost", false)}
                              className="px-2 py-1 rounded-md border border-red-600/30 bg-red-50 text-[#DC2626] font-medium hover:bg-red-100 cursor-pointer"
                            >
                              Mark Lost
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRescheduleId(q.id);
                                const nextDate =
                                  q.follow_up_date && q.follow_up_date >= todayStr
                                    ? q.follow_up_date
                                    : todayStr;
                                setRescheduleDate(nextDate);
                              }}
                              className="px-2 py-1 rounded-md border border-[var(--primary)]/30 bg-[var(--primary-soft)] text-[var(--primary)] font-medium hover:opacity-90 cursor-pointer"
                            >
                              Reschedule
                            </button>
                            <Link
                              href={`/customers/${q.customer_id}`}
                              className="btn-secondary px-2 py-1 text-[11px] font-medium"
                            >
                              View Customer
                            </Link>
                          </div>
                          {rescheduleId === q.id && (
                            <div className="flex gap-1 items-center pt-1">
                              <input
                                type="date"
                                min={todayStr}
                                value={rescheduleDate}
                                onChange={(e) => setRescheduleDate(e.target.value)}
                                className="input-base px-2 py-1 text-[11px] flex-1"
                              />
                              <button
                                type="button"
                                onClick={() => void handleReschedule(q)}
                                className="btn-primary px-2 py-1 text-[11px] cursor-pointer"
                              >
                                Save
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {col.items.length === 0 && (
                    <div className="py-6 text-center text-xs text-[var(--text-secondary)]">
                      Empty
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Email Modal */}
      {emailTarget && (
        <div className="fixed inset-0 bg-slate-950/50 flex items-center justify-center p-4 z-50">
          <form onSubmit={handleSendEmail} className="surface-card max-w-md w-full p-6 space-y-4">
            <div className="text-base font-semibold">Send {emailTarget.quote_number}</div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Recipient
              </label>
              <input
                type="email"
                required
                value={emailTo}
                onChange={(e) => setEmailTo(e.target.value)}
                className="input-base w-full px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Subject
              </label>
              <input
                required
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                className="input-base w-full px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Message (optional)
              </label>
              <textarea
                rows={3}
                value={emailMessage}
                onChange={(e) => setEmailMessage(e.target.value)}
                className="input-base w-full px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEmailTarget(null)}
                className="btn-secondary px-4 py-2 text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary px-4 py-2 text-sm cursor-pointer">
                Send Email
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}

export default function QuotationsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[var(--bg-app)] text-sm text-[var(--text-secondary)]">
          Loading...
        </div>
      }
    >
      <QuotationsInner />
    </Suspense>
  );
}
