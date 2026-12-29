"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  Columns3,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Package,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Badge, ConfirmDialog, Drawer, EmptyState, Skeleton } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch, downloadFile } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { useRealtimeSync } from "@/lib/useRealtimeSync";
import type {
  Customer,
  CustomerRecommendations,
  CustomerSegmentItem,
  FeedbackSummary,
  ImportCommitResponse,
  ImportPreviewResponse,
  PaymentStatus,
  Product,
  Quotation,
  Sale,
  SegmentationSummary,
} from "@/lib/types";

type Tab = "customers" | "products" | "sales" | "import";

function DataManagementInner() {
  const { user, activeOrgId } = useAuth();
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const canEdit = user?.role === "admin" || user?.role === "sales";

  const urlTab = (searchParams.get("tab") as Tab | null) || "customers";
  const [tab, setTab] = useState<Tab>(urlTab);
  useEffect(() => {
    if (urlTab && ["customers", "products", "sales", "import"].includes(urlTab)) {
      setTab(urlTab);
    }
  }, [urlTab]);

  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [segmentFilter, setSegmentFilter] = useState<string>("All");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [saleStart, setSaleStart] = useState("");
  const [saleEnd, setSaleEnd] = useState("");
  const [saleStatusFilter, setSaleStatusFilter] = useState("");

  const [sortBy, setSortBy] = useState<"name" | "spend" | "last_purchase">("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [showColsMenu, setShowColsMenu] = useState(false);
  const [visibleCols, setVisibleCols] = useState({
    contact: true,
    segment: true,
    purchases: true,
    lastPurchase: true,
    pendingQuotes: true,
    nextFollowUp: true,
  });

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [segments, setSegments] = useState<SegmentationSummary | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [feedback, setFeedback] = useState<FeedbackSummary | null>(null);

  // Drawers & Modals
  const [drawerCustomer, setDrawerCustomer] = useState<Customer | null>(null);
  const [drawerRecs, setDrawerRecs] = useState<CustomerRecommendations | null>(null);
  const [drawerProduct, setDrawerProduct] = useState<Product | null>(null);
  const [drawerSale, setDrawerSale] = useState<Sale | null>(null);
  const [showCustomerForm, setShowCustomerForm] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [showSaleForm, setShowSaleForm] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{
    type: "customer" | "product" | "sale";
    id: number;
    label: string;
  } | null>(null);

  // Customer form fields
  const [cName, setCName] = useState("");
  const [cEmail, setCEmail] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cCompany, setCCompany] = useState("");
  const [cAddress, setCAddress] = useState("");
  const [cNotes, setCNotes] = useState("");

  // Product form fields
  const [pSku, setPSku] = useState("");
  const [pName, setPName] = useState("");
  const [pCategory, setPCategory] = useState("General");
  const [pPrice, setPPrice] = useState("");
  const [pStock, setPStock] = useState("0");
  const [pDesc, setPDesc] = useState("");

  // Sale form fields (multi-item)
  const [sCustomerId, setSCustomerId] = useState("");
  const [sDate, setSDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [sStatus, setSStatus] = useState<PaymentStatus>("Paid");
  const [sNotes, setSNotes] = useState("");
  const [sItems, setSItems] = useState<{ product_id: string; quantity: number }[]>([
    { product_id: "", quantity: 1 },
  ]);

  // Import Wizard state
  const [importStep, setImportStep] = useState<1 | 2 | 3>(1);
  const [importEntity, setImportEntity] = useState<"customers" | "products" | "sales">("customers");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [dupStrategy, setDupStrategy] = useState<"skip" | "update">("skip");
  const [commitResult, setCommitResult] = useState<ImportCommitResponse | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput), 220);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    if (searchParams.get("create") === "1" && canEdit) {
      if (tab === "customers") setShowCustomerForm(true);
      if (tab === "products") setShowProductForm(true);
      if (tab === "sales") setShowSaleForm(true);
    }
  }, [searchParams, tab, canEdit]);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const qs = debouncedSearch.trim() ? `?q=${encodeURIComponent(debouncedSearch.trim())}` : "";
    try {
      const [c, p, s, seg, fb] = await Promise.all([
        apiFetch<Customer[]>(`/api/customers${qs}`),
        apiFetch<Product[]>(`/api/products${qs}`),
        apiFetch<Sale[]>(`/api/sales${qs}`),
        apiFetch<SegmentationSummary>("/api/segments"),
        apiFetch<FeedbackSummary>("/api/feedback"),
      ]);
      setCustomers(c);
      setProducts(p);
      setSales(s);
      setSegments(seg);
      setFeedback(fb);

      if (user.role === "admin" || user.role === "sales") {
        const q = await apiFetch<Quotation[]>("/api/quotations");
        setQuotations(q);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load data", "error");
    } finally {
      setLoading(false);
    }
  }, [user, activeOrgId, debouncedSearch, toast]);

  useEffect(() => {
    setSelectedIds([]);
    setPage(1);
  }, [activeOrgId, tab]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useRealtimeSync(loadAll);

  // Open customer drawer + load recommendations
  const openCustomerDrawer = async (c: Customer) => {
    setDrawerCustomer(c);
    setDrawerRecs(null);
    try {
      const r = await apiFetch<CustomerRecommendations>(
        `/api/recommendations/customer/${c.id}?limit=4`
      );
      setDrawerRecs(r);
    } catch {
      // ignore
    }
  };

  // Enrich customers with segment + quotation metrics
  const segmentMap = useMemo(() => {
    const m = new Map<number, CustomerSegmentItem>();
    for (const s of segments?.customers || []) m.set(s.customer_id, s);
    return m;
  }, [segments]);

  const enrichedCustomers = useMemo(() => {
    return customers
      .map((c) => {
        const seg = segmentMap.get(c.id);
        const custQuotes = quotations.filter((q) => q.customer_id === c.id && q.status === "Pending");
        const nextFollowUp = custQuotes
          .map((q) => q.follow_up_date)
          .filter(Boolean)
          .sort()[0] || null;
        return {
          ...c,
          segment: seg?.segment || "New",
          orderCount: seg?.order_count || 0,
          totalSpend: seg?.total_spend || 0,
          lastPurchase: seg?.last_purchase_date || null,
          pendingQuotes: custQuotes.length,
          nextFollowUp,
        };
      })
      .filter((c) => segmentFilter === "All" || c.segment === segmentFilter)
      .sort((a, b) => {
        const dir = sortDir === "asc" ? 1 : -1;
        if (sortBy === "spend") return (a.totalSpend - b.totalSpend) * dir;
        if (sortBy === "last_purchase") {
          return ((a.lastPurchase || "") > (b.lastPurchase || "") ? 1 : -1) * dir;
        }
        return a.name.localeCompare(b.name) * dir;
      });
  }, [customers, segmentMap, quotations, segmentFilter, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(enrichedCustomers.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pagedCustomers = enrichedCustomers.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const sanitizeCsvCell = (val: string | number | null | undefined): string => {
    const str = String(val ?? "");
    const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const exportCustomersCsv = () => {
    const rowsToExport =
      selectedIds.length > 0
        ? enrichedCustomers.filter((c) => selectedIds.includes(c.id))
        : enrichedCustomers;
    const header = "Name,Email,Phone,Company,Segment,Orders,TotalSpend,LastPurchase\n";
    const body = rowsToExport
      .map((c) =>
        [
          sanitizeCsvCell(c.name),
          sanitizeCsvCell(c.email),
          sanitizeCsvCell(c.phone || ""),
          sanitizeCsvCell(c.company || ""),
          sanitizeCsvCell(c.segment),
          c.orderCount,
          c.totalSpend.toFixed(2),
          sanitizeCsvCell(c.lastPurchase || ""),
        ].join(",")
      )
      .join("\n");
    const blob = new Blob([header + body], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "customers_export.csv";
    a.click();
    URL.revokeObjectURL(url);
    toast(`Exported ${rowsToExport.length} customer(s) to CSV.`, "success");
  };

  // Product sales performance lookup
  const productPerf = useMemo(() => {
    const map = new Map<number, { qty: number; rev: number }>();
    for (const s of sales) {
      for (const item of s.items) {
        if (!item.product_id) continue;
        const cur = map.get(item.product_id) || { qty: 0, rev: 0 };
        cur.qty += item.quantity;
        cur.rev += item.line_total;
        map.set(item.product_id, cur);
      }
    }
    return map;
  }, [sales]);

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(products.map((p) => p.category)))],
    [products]
  );
  const filteredProducts = useMemo(
    () => products.filter((p) => categoryFilter === "All" || p.category === categoryFilter),
    [products, categoryFilter]
  );

  const filteredSales = useMemo(() => {
    return sales.filter((s) => {
      if (saleStart && s.sale_date < saleStart) return false;
      if (saleEnd && s.sale_date > saleEnd) return false;
      if (saleStatusFilter && s.payment_status !== saleStatusFilter) return false;
      return true;
    });
  }, [sales, saleStart, saleEnd, saleStatusFilter]);
  const filteredSalesTotal = useMemo(
    () => filteredSales.reduce((sum, s) => sum + s.total_amount, 0),
    [filteredSales]
  );

  // Handlers
  const openEditCustomer = (c: Customer | null) => {
    setEditingCustomer(c);
    setCName(c?.name || "");
    setCEmail(c?.email || "");
    setCPhone(c?.phone || "");
    setCCompany(c?.company || "");
    setCAddress(c?.address || "");
    setCNotes(c?.notes || "");
    setShowCustomerForm(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingCustomer) {
        await apiFetch(`/api/customers/${editingCustomer.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: cName,
            email: cEmail,
            phone: cPhone || null,
            company: cCompany || null,
            address: cAddress || null,
            notes: cNotes || null,
          }),
        });
        toast("Customer updated.", "success");
      } else {
        await apiFetch("/api/customers", {
          method: "POST",
          body: JSON.stringify({
            name: cName,
            email: cEmail,
            phone: cPhone || null,
            company: cCompany || null,
            address: cAddress || null,
            notes: cNotes || null,
          }),
        });
        toast("Customer created.", "success");
      }
      setShowCustomerForm(false);
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save customer", "error");
    }
  };

  const openEditProduct = (p: Product | null) => {
    setEditingProduct(p);
    setPSku(p?.sku || "");
    setPName(p?.name || "");
    setPCategory(p?.category || "General");
    setPPrice(p ? String(p.unit_price) : "");
    setPStock(p ? String(p.stock_qty) : "0");
    setPDesc(p?.description || "");
    setShowProductForm(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const body = {
        sku: pSku,
        name: pName,
        category: pCategory,
        unit_price: parseFloat(pPrice),
        stock_qty: parseInt(pStock || "0", 10),
        description: pDesc || null,
      };
      if (editingProduct) {
        await apiFetch(`/api/products/${editingProduct.id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        toast("Product updated.", "success");
      } else {
        await apiFetch("/api/products", {
          method: "POST",
          body: JSON.stringify(body),
        });
        toast("Product added.", "success");
      }
      setShowProductForm(false);
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save product", "error");
    }
  };

  const productMap = new Map(products.map((p) => [String(p.id), p]));
  const saleDraftTotal = sItems.reduce((sum, i) => {
    const p = productMap.get(i.product_id);
    return sum + (p ? p.unit_price * i.quantity : 0);
  }, 0);

  const handleCreateSale = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/sales", {
        method: "POST",
        body: JSON.stringify({
          customer_id: Number(sCustomerId),
          sale_date: sDate || null,
          payment_status: sStatus,
          notes: sNotes || null,
          items: sItems.map((i) => ({ product_id: Number(i.product_id), quantity: i.quantity })),
        }),
      });
      toast("Sale transaction recorded.", "success");
      setShowSaleForm(false);
      setSItems([{ product_id: "", quantity: 1 }]);
      setSNotes("");
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to record sale", "error");
    }
  };

  const handleUpdateSaleStatus = async (sale: Sale, payment_status: string) => {
    try {
      const updated = await apiFetch<Sale>(`/api/sales/${sale.id}`, {
        method: "PATCH",
        body: JSON.stringify({ payment_status }),
      });
      toast(`Payment status updated to ${payment_status}.`, "success");
      if (drawerSale?.id === sale.id) {
        setDrawerSale(updated);
      }
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to update payment status", "error");
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    try {
      const endpoint =
        target.type === "customer"
          ? `/api/customers/${target.id}`
          : target.type === "product"
          ? `/api/products/${target.id}`
          : `/api/sales/${target.id}`;
      await apiFetch(endpoint, { method: "DELETE" });
      if (target.type === "customer") {
        setCustomers((prev) => prev.filter((c) => c.id !== target.id));
        if (drawerCustomer?.id === target.id) setDrawerCustomer(null);
      } else if (target.type === "product") {
        setProducts((prev) => prev.filter((p) => p.id !== target.id));
        if (drawerProduct?.id === target.id) setDrawerProduct(null);
      } else {
        setSales((prev) => prev.filter((s) => s.id !== target.id));
        if (drawerSale?.id === target.id) setDrawerSale(null);
      }
      setSelectedIds((prev) => prev.filter((id) => id !== target.id));
      setConfirmDelete(null);
      toast(`${target.label} deleted.`, "success");
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Delete failed", "error");
    }
  };

  const handlePreviewImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importFile) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append("file", importFile);
      const res = await apiFetch<ImportPreviewResponse>(
        `/api/imports/preview?entity=${importEntity}`,
        { method: "POST", body: fd }
      );
      setPreview(res);
      setImportStep(2);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Validation preview failed", "error");
    } finally {
      setImporting(false);
    }
  };

  const handleCommitImport = async () => {
    if (!preview) return;
    setImporting(true);
    try {
      const res = await apiFetch<ImportCommitResponse>("/api/imports/commit", {
        method: "POST",
        body: JSON.stringify({
          entity: preview.entity,
          rows: preview.valid_rows,
          duplicate_strategy: dupStrategy,
        }),
      });
      setCommitResult(res);
      setImportStep(3);
      toast("Import completed successfully.", "success");
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Import commit failed", "error");
    } finally {
      setImporting(false);
    }
  };

  return (
    <AppShell>
      <div className="max-w-[1440px] mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-[26px] font-semibold tracking-tight">
              {tab === "customers"
                ? "Customers"
                : tab === "products"
                ? "Products"
                : tab === "sales"
                ? "Sales Records"
                : "Data Import"}
            </h1>
            <p className="text-sm text-[var(--text-secondary)] mt-0.5">
              Manage customer profiles, product catalog, sales transactions, and bulk Excel/CSV imports.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setPage(1);
                }}
                placeholder="Search records..."
                className="input-base pl-9 pr-3 py-2 w-56"
              />
            </div>
            {canEdit && tab === "customers" && (
              <button
                type="button"
                onClick={() => openEditCustomer(null)}
                className="btn-primary px-3.5 py-2 text-sm inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add Customer
              </button>
            )}
            {canEdit && tab === "products" && (
              <button
                type="button"
                onClick={() => openEditProduct(null)}
                className="btn-primary px-3.5 py-2 text-sm inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add Product
              </button>
            )}
            {canEdit && tab === "sales" && (
              <button
                type="button"
                onClick={() => setShowSaleForm(true)}
                className="btn-primary px-3.5 py-2 text-sm inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Record Sale
              </button>
            )}
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex gap-1 border-b border-[var(--border-color)] overflow-x-auto">
          {(
            [
              { id: "customers", label: "Customers", icon: Users },
              { id: "products", label: "Products", icon: Package },
              { id: "sales", label: "Sales Records", icon: Receipt },
              ...(canEdit ? [{ id: "import", label: "Excel / CSV Import", icon: FileSpreadsheet }] : []),
            ] as { id: Tab; label: string; icon: React.ComponentType<{ className?: string }> }[]
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition cursor-pointer ${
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

        {/* CUSTOMERS TAB */}
        {tab === "customers" && (
          <div className="space-y-4">
            {/* Filter & Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {["All", "High-value", "Regular", "New", "Inactive"].map((seg) => (
                  <button
                    key={seg}
                    type="button"
                    onClick={() => {
                      setSegmentFilter(seg);
                      setPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition ${
                      segmentFilter === seg
                        ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                        : "btn-secondary"
                    }`}
                  >
                    {seg}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 relative">
                {selectedIds.length > 0 && (
                  <Badge variant="primary">{selectedIds.length} selected</Badge>
                )}
                <button
                  type="button"
                  onClick={exportCustomersCsv}
                  className="btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => setShowColsMenu((v) => !v)}
                  className="btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Columns3 className="w-3.5 h-3.5" /> Columns
                </button>
                {showColsMenu && (
                  <div className="absolute right-0 top-10 w-48 surface-card shadow-lg p-2 z-30 text-xs space-y-1">
                    {(
                      [
                        { key: "contact", label: "Contact Info" },
                        { key: "segment", label: "Segment" },
                        { key: "purchases", label: "Total Purchases" },
                        { key: "lastPurchase", label: "Last Purchase" },
                        { key: "pendingQuotes", label: "Pending Quotes" },
                        { key: "nextFollowUp", label: "Next Follow-up" },
                      ] as const
                    ).map((col) => (
                      <label
                        key={col.key}
                        className="flex items-center gap-2 px-2 py-1 rounded hover:bg-[var(--bg-subtle)] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={visibleCols[col.key]}
                          onChange={(e) =>
                            setVisibleCols({ ...visibleCols, [col.key]: e.target.checked })
                          }
                        />
                        {col.label}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="surface-card overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-color)] text-xs uppercase text-[var(--text-secondary)] sticky top-0">
                  <tr>
                    <th className="px-4 py-3 w-10">
                      <input
                        type="checkbox"
                        checked={
                          pagedCustomers.length > 0 &&
                          pagedCustomers.every((c) => selectedIds.includes(c.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds(pagedCustomers.map((c) => c.id));
                          } else {
                            setSelectedIds([]);
                          }
                        }}
                      />
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => {
                          setSortBy("name");
                          setSortDir(sortDir === "asc" ? "desc" : "asc");
                        }}
                        className="inline-flex items-center gap-1 font-semibold cursor-pointer"
                      >
                        Customer <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    {visibleCols.contact && <th className="px-4 py-3">Contact</th>}
                    {visibleCols.segment && <th className="px-4 py-3">Segment</th>}
                    {visibleCols.purchases && (
                      <th className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSortBy("spend");
                            setSortDir(sortDir === "asc" ? "desc" : "asc");
                          }}
                          className="inline-flex items-center gap-1 font-semibold cursor-pointer"
                        >
                          Total Purchases <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                    )}
                    {visibleCols.lastPurchase && <th className="px-4 py-3">Last Purchase</th>}
                    {visibleCols.pendingQuotes && <th className="px-4 py-3 text-right">Pending Quotes</th>}
                    {visibleCols.nextFollowUp && <th className="px-4 py-3">Next Follow-up</th>}
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {loading ? (
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i}>
                        <td colSpan={9} className="px-4 py-3">
                          <Skeleton className="h-5 w-full" />
                        </td>
                      </tr>
                    ))
                  ) : pagedCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={9}>
                        <EmptyState
                          icon={Users}
                          title="No customers match your filters"
                          description="Try clearing the search query or adding a new customer."
                        />
                      </td>
                    </tr>
                  ) : (
                    pagedCustomers.map((c) => (
                      <tr
                        key={c.id}
                        className={`hover:bg-[var(--bg-hover)] transition ${
                          selectedIds.includes(c.id) ? "bg-[#F0FDFA] dark:bg-teal-950/20" : ""
                        }`}
                      >
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(c.id)}
                            onChange={(e) => {
                              if (e.target.checked) setSelectedIds([...selectedIds, c.id]);
                              else setSelectedIds(selectedIds.filter((id) => id !== c.id));
                            }}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => void openCustomerDrawer(c)}
                            className="font-medium text-[var(--primary)] hover:underline text-left cursor-pointer"
                          >
                            {c.name}
                          </button>
                          <div className="text-xs text-[var(--text-secondary)]">
                            {c.company || "Individual"}
                          </div>
                        </td>
                        {visibleCols.contact && (
                          <td className="px-4 py-3 text-xs">
                            <div>{c.email}</div>
                            <div className="text-[var(--text-secondary)]">{c.phone || "—"}</div>
                          </td>
                        )}
                        {visibleCols.segment && (
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-1">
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
                              {c.is_unsubscribed && <Badge variant="danger">Unsubscribed</Badge>}
                            </div>
                          </td>
                        )}
                        {visibleCols.purchases && (
                          <td className="px-4 py-3 text-right tabular-nums">
                            <div className="font-semibold">{formatINR(c.totalSpend)}</div>
                            <div className="text-xs text-[var(--text-secondary)]">
                              {c.orderCount} order{c.orderCount === 1 ? "" : "s"}
                            </div>
                          </td>
                        )}
                        {visibleCols.lastPurchase && (
                          <td className="px-4 py-3 text-xs text-[var(--text-secondary)] tabular-nums">
                            {c.lastPurchase || "—"}
                          </td>
                        )}
                        {visibleCols.pendingQuotes && (
                          <td className="px-4 py-3 text-right tabular-nums text-xs">
                            {c.pendingQuotes}
                          </td>
                        )}
                        {visibleCols.nextFollowUp && (
                          <td className="px-4 py-3 text-xs text-[var(--text-secondary)] tabular-nums">
                            {c.nextFollowUp || "—"}
                          </td>
                        )}
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          <Link
                            href={`/customers/${c.id}`}
                            className="text-xs font-medium text-[var(--primary)] hover:underline"
                          >
                            Profile
                          </Link>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditCustomer(c)}
                                className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDelete({ type: "customer", id: c.id, label: c.name })
                                }
                                className="text-xs font-medium text-[#DC2626] hover:underline cursor-pointer"
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              {totalPages > 1 && (
                <div className="px-4 py-3 border-t border-[var(--border-color)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span>
                    Page {currentPage} of {totalPages} ({enrichedCustomers.length} customers)
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="btn-secondary px-2.5 py-1 disabled:opacity-40 cursor-pointer"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={currentPage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="btn-secondary px-2.5 py-1 disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* PRODUCTS TAB */}
        {tab === "products" && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    categoryFilter === cat
                      ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                      : "btn-secondary"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="surface-card overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-color)] text-xs uppercase text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-3">SKU</th>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3 text-right">Unit Price</th>
                    <th className="px-4 py-3 text-right">Stock</th>
                    <th className="px-4 py-3 text-right">Units Sold</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {filteredProducts.map((p) => {
                    const perf = productPerf.get(p.id) || { qty: 0, rev: 0 };
                    return (
                      <tr key={p.id} className="hover:bg-[var(--bg-hover)]">
                        <td className="px-4 py-3 font-mono text-xs text-[var(--text-secondary)]">
                          {p.sku}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setDrawerProduct(p)}
                            className="font-medium text-[var(--primary)] hover:underline cursor-pointer"
                          >
                            {p.name}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <Badge>{p.category}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">
                          {formatINR(p.unit_price)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          <Badge variant={p.stock_qty > 5 ? "success" : "warning"}>
                            {p.stock_qty}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-xs text-[var(--text-secondary)]">
                          {perf.qty} ({formatINR(perf.rev, 0)})
                        </td>
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditProduct(p)}
                                className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDelete({ type: "product", id: p.id, label: p.name })
                                }
                                className="text-xs font-medium text-[#DC2626] hover:underline cursor-pointer"
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SALES TAB */}
        {tab === "sales" && (
          <div className="space-y-4">
            <div className="surface-card p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="date"
                  value={saleStart}
                  onChange={(e) => setSaleStart(e.target.value)}
                  className="input-base px-2.5 py-1.5"
                />
                <span className="text-[var(--text-secondary)]">to</span>
                <input
                  type="date"
                  value={saleEnd}
                  onChange={(e) => setSaleEnd(e.target.value)}
                  className="input-base px-2.5 py-1.5"
                />
                <select
                  value={saleStatusFilter}
                  onChange={(e) => setSaleStatusFilter(e.target.value)}
                  className="input-base px-2.5 py-1.5"
                >
                  <option value="">All Payment Statuses</option>
                  <option value="Paid">Paid</option>
                  <option value="Pending">Pending</option>
                  <option value="Partial">Partial</option>
                </select>
              </div>
              <div className="text-sm font-semibold tabular-nums">
                Filtered Revenue: {formatINR(filteredSalesTotal)} ({filteredSales.length} orders)
              </div>
            </div>

            <div className="surface-card overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-color)] text-xs uppercase text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-3">Sale #</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Items</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    {canEdit && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {filteredSales.map((s) => (
                    <tr
                      key={s.id}
                      onClick={() => setDrawerSale(s)}
                      className="hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <td className="px-4 py-3 font-mono text-xs">
                        {s.sale_number}
                        {s.quotation_id && (
                          <Badge variant="primary" className="ml-2">
                            From Quote
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium">{s.customer_name}</td>
                      <td className="px-4 py-3 text-xs tabular-nums text-[var(--text-secondary)]">
                        {s.sale_date}
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                        {s.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}
                      </td>
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        {canEdit ? (
                          <select
                            aria-label={`Payment status for ${s.sale_number}`}
                            value={s.payment_status}
                            onChange={(e) => handleUpdateSaleStatus(s, e.target.value)}
                            className="input-base px-2 py-1 text-xs"
                          >
                            <option value="Paid">Paid</option>
                            <option value="Pending">Pending</option>
                            <option value="Partial">Partial</option>
                          </select>
                        ) : (
                          <Badge
                            variant={
                              s.payment_status === "Paid"
                                ? "success"
                                : s.payment_status === "Pending"
                                ? "warning"
                                : "primary"
                            }
                          >
                            {s.payment_status}
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {formatINR(s.total_amount)}
                      </td>
                      {canEdit && (
                        <td
                          className="px-4 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDelete({
                                type: "sale",
                                id: s.id,
                                label: s.sale_number,
                              })
                            }
                            className="text-xs font-medium text-[var(--danger)] hover:underline cursor-pointer"
                          >
                            Delete
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* IMPORT WIZARD TAB */}
        {tab === "import" && canEdit && (
          <div className="surface-card p-6 space-y-6">
            {/* Stepper */}
            <div className="flex items-center gap-3 text-xs font-medium">
              {[
                { step: 1, label: "1. Upload File" },
                { step: 2, label: "2. Validate & Preview" },
                { step: 3, label: "3. Import Summary" },
              ].map((s) => (
                <div
                  key={s.step}
                  className={`px-3 py-1.5 rounded-lg border ${
                    importStep === s.step
                      ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                      : importStep > s.step
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "surface-subtle text-[var(--text-secondary)]"
                  }`}
                >
                  {s.label}
                </div>
              ))}
            </div>

            {importStep === 1 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold">Upload Excel (.xlsx) or CSV</h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Columns, required values, and duplicates are validated before any data is saved.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void downloadFile(
                        `/api/imports/template/${importEntity}`,
                        `${importEntity}_template.csv`
                      )
                    }
                    className="btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Download {importEntity} template
                  </button>
                </div>

                <form onSubmit={handlePreviewImport} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                        Dataset Type
                      </label>
                      <select
                        value={importEntity}
                        onChange={(e) =>
                          setImportEntity(e.target.value as "customers" | "products" | "sales")
                        }
                        className="input-base w-full px-3 py-2"
                      >
                        <option value="customers">Customers</option>
                        <option value="products">Products</option>
                        <option value="sales">Sales Records</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                        Select File (.csv or .xlsx)
                      </label>
                      <input
                        type="file"
                        accept=".csv,.xlsx"
                        required
                        onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                        className="input-base w-full px-3 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={!importFile || importing}
                    className="btn-primary px-4 py-2 text-sm inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    {importing ? "Validating..." : "Validate & Preview"}
                  </button>
                </form>
              </div>
            )}

            {importStep === 2 && preview && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="surface-subtle p-3">
                    <div className="text-xs text-[var(--text-secondary)]">Total Rows</div>
                    <div className="text-xl font-semibold tabular-nums">{preview.total_rows}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800">
                    <div className="text-xs text-[#15803D] dark:text-emerald-300">Valid Rows</div>
                    <div className="text-xl font-semibold tabular-nums">{preview.valid_count}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 dark:bg-red-950/40 dark:border-red-800">
                    <div className="text-xs text-[#DC2626] dark:text-red-300">Errors</div>
                    <div className="text-xl font-semibold tabular-nums">{preview.error_count}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 dark:bg-amber-950/40 dark:border-amber-800">
                    <div className="text-xs text-[#B45309] dark:text-amber-300">Duplicates</div>
                    <div className="text-xl font-semibold tabular-nums">{preview.duplicate_count}</div>
                  </div>
                </div>

                {preview.errors.length > 0 && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
                    <div className="font-semibold">Validation Errors (excluded from import):</div>
                    {preview.errors.map((err, i) => (
                      <div key={i}>
                        Row {err.row} ({err.field}): {err.message}
                      </div>
                    ))}
                  </div>
                )}

                {preview.duplicates.length > 0 && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-1">
                    <div className="font-semibold">Duplicate Records Detected:</div>
                    {preview.duplicates.map((d, i) => (
                      <div key={i}>
                        Row {d.row} ({d.field}): {d.message}
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setImportStep(1)}
                    className="btn-secondary px-4 py-2 text-xs cursor-pointer"
                  >
                    ← Back
                  </button>
                  {preview.valid_count > 0 && (
                    <div className="flex items-center gap-3">
                      <select
                        value={dupStrategy}
                        onChange={(e) => setDupStrategy(e.target.value as "skip" | "update")}
                        className="input-base px-3 py-2 text-xs"
                      >
                        <option value="skip">Skip duplicates</option>
                        <option value="update">Update existing records</option>
                      </select>
                      <button
                        type="button"
                        disabled={importing}
                        onClick={() => void handleCommitImport()}
                        className="btn-primary px-4 py-2 text-sm cursor-pointer"
                      >
                        {importing ? "Importing..." : `Confirm Import (${preview.valid_count} rows)`}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {importStep === 3 && commitResult && (
              <div className="space-y-4">
                <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
                  Import finished: <strong>{commitResult.inserted}</strong> inserted,{" "}
                  <strong>{commitResult.updated}</strong> updated,{" "}
                  <strong>{commitResult.skipped}</strong> skipped.
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setImportStep(1);
                    setPreview(null);
                    setImportFile(null);
                    setCommitResult(null);
                  }}
                  className="btn-primary px-4 py-2 text-sm cursor-pointer"
                >
                  Import Another File
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Customer Quick Preview Drawer */}
      <Drawer
        open={Boolean(drawerCustomer)}
        title={drawerCustomer?.name || ""}
        subtitle={drawerCustomer?.email}
        onClose={() => setDrawerCustomer(null)}
      >
        {drawerCustomer && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap gap-2">
              <Link
                href={`/customers/${drawerCustomer.id}`}
                className="btn-primary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
              >
                Full Profile <ExternalLink className="w-3.5 h-3.5" />
              </Link>
              {canEdit && (
                <>
                  <Link
                    href={`/quotations?create=1&customer_id=${drawerCustomer.id}`}
                    className="btn-secondary px-3 py-1.5 text-xs"
                  >
                    Create Quotation
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setSCustomerId(String(drawerCustomer.id));
                      setDrawerCustomer(null);
                      setTab("sales");
                      setShowSaleForm(true);
                    }}
                    className="btn-secondary px-3 py-1.5 text-xs cursor-pointer"
                  >
                    Record Sale
                  </button>
                </>
              )}
            </div>

            <div className="surface-subtle p-4 space-y-1.5 text-xs">
              <div>
                <span className="text-[var(--text-secondary)]">Company:</span>{" "}
                <strong>{drawerCustomer.company || "—"}</strong>
              </div>
              <div>
                <span className="text-[var(--text-secondary)]">Phone:</span>{" "}
                <strong>{drawerCustomer.phone || "—"}</strong>
              </div>
              <div>
                <span className="text-[var(--text-secondary)]">Address:</span>{" "}
                <strong>{drawerCustomer.address || "—"}</strong>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase text-[var(--text-secondary)] mb-2">
                Purchase History
              </h3>
              <div className="divide-y divide-[var(--border-color)] border border-[var(--border-color)] rounded-lg">
                {sales
                  .filter((s) => s.customer_id === drawerCustomer.id)
                  .slice(0, 4)
                  .map((s) => (
                    <div key={s.id} className="p-2.5 flex justify-between text-xs">
                      <span>
                        {s.sale_number} ({s.sale_date})
                      </span>
                      <span className="font-semibold tabular-nums">{formatINR(s.total_amount)}</span>
                    </div>
                  ))}
                {sales.filter((s) => s.customer_id === drawerCustomer.id).length === 0 && (
                  <div className="p-3 text-xs text-[var(--text-secondary)]">No sales recorded.</div>
                )}
              </div>
            </div>

            {drawerRecs && (
              <div>
                <h3 className="text-xs font-semibold uppercase text-[#4F46A5] mb-2 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> Recommended Products
                </h3>
                <div className="space-y-2">
                  {drawerRecs.recommendations.map((r) => (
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
            )}

            <div>
              <h3 className="text-xs font-semibold uppercase text-[var(--text-secondary)] mb-2">
                Recent Feedback
              </h3>
              <div className="space-y-2">
                {feedback?.items
                  .filter((f) => f.customer_id === drawerCustomer.id)
                  .map((f) => (
                    <div key={f.id} className="surface-subtle p-2.5 text-xs">
                      <div className="flex justify-between mb-1">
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
                      </div>
                      <div>{f.comment}</div>
                    </div>
                  ))}
                {!feedback?.items.some((f) => f.customer_id === drawerCustomer.id) && (
                  <div className="text-xs text-[var(--text-secondary)]">No feedback recorded.</div>
                )}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Product Details Drawer */}
      <Drawer
        open={Boolean(drawerProduct)}
        title={drawerProduct?.name || ""}
        subtitle={drawerProduct?.sku}
        onClose={() => setDrawerProduct(null)}
        widthClass="max-w-md"
      >
        {drawerProduct && (
          <div className="space-y-4 text-sm">
            <div className="surface-subtle p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Category</span>
                <span className="font-medium">{drawerProduct.category}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Unit Price</span>
                <span className="font-semibold tabular-nums">
                  {formatINR(drawerProduct.unit_price)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Stock Quantity</span>
                <span className="font-medium tabular-nums">{drawerProduct.stock_qty}</span>
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold uppercase text-[var(--text-secondary)] mb-1">
                Description
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                {drawerProduct.description || "No description provided."}
              </p>
            </div>
          </div>
        )}
      </Drawer>

      {/* Sale Details Drawer */}
      <Drawer
        open={Boolean(drawerSale)}
        title={drawerSale?.sale_number || ""}
        subtitle={drawerSale?.customer_name || undefined}
        onClose={() => setDrawerSale(null)}
        widthClass="max-w-md"
      >
        {drawerSale && (
          <div className="space-y-4 text-sm">
            <div className="surface-subtle p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Date</span>
                <span className="tabular-nums">{drawerSale.sale_date}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-[var(--text-secondary)]">Payment Status</span>
                {canEdit ? (
                  <select
                    aria-label="Update payment status"
                    value={drawerSale.payment_status}
                    onChange={(e) => handleUpdateSaleStatus(drawerSale, e.target.value)}
                    className="input-base px-2 py-1 text-xs"
                  >
                    <option value="Paid">Paid</option>
                    <option value="Pending">Pending</option>
                    <option value="Partial">Partial</option>
                  </select>
                ) : (
                  <Badge>{drawerSale.payment_status}</Badge>
                )}
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Total</span>
                <span className="font-semibold tabular-nums">
                  {formatINR(drawerSale.total_amount)}
                </span>
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold uppercase text-[var(--text-secondary)] mb-2">
                Line Items
              </div>
              <div className="divide-y divide-[var(--border-color)] border border-[var(--border-color)] rounded-lg">
                {drawerSale.items.map((item) => (
                  <div key={item.id} className="p-2.5 flex justify-between text-xs">
                    <span>
                      {item.product_name} × {item.quantity}
                    </span>
                    <span className="font-semibold tabular-nums">{formatINR(item.line_total)}</span>
                  </div>
                ))}
              </div>
            </div>
            {canEdit && (
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    setConfirmDelete({
                      type: "sale",
                      id: drawerSale.id,
                      label: drawerSale.sale_number,
                    })
                  }
                  className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--danger)] text-[var(--danger)] hover:bg-red-50 cursor-pointer"
                >
                  Delete Sale
                </button>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Add/Edit Customer Drawer */}
      <Drawer
        open={showCustomerForm}
        title={editingCustomer ? "Edit Customer" : "Add Customer"}
        onClose={() => setShowCustomerForm(false)}
        widthClass="max-w-md"
      >
        <form onSubmit={handleSaveCustomer} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Full Name *
            </label>
            <input
              required
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              className="input-base w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Email *
            </label>
            <input
              type="email"
              required
              value={cEmail}
              onChange={(e) => setCEmail(e.target.value)}
              className="input-base w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Phone
            </label>
            <input
              value={cPhone}
              onChange={(e) => setCPhone(e.target.value)}
              className="input-base w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Company
            </label>
            <input
              value={cCompany}
              onChange={(e) => setCCompany(e.target.value)}
              className="input-base w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Address
            </label>
            <input
              value={cAddress}
              onChange={(e) => setCAddress(e.target.value)}
              className="input-base w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Notes
            </label>
            <textarea
              rows={2}
              value={cNotes}
              onChange={(e) => setCNotes(e.target.value)}
              className="input-base w-full px-3 py-2"
            />
          </div>
          <button type="submit" className="btn-primary w-full py-2 text-sm cursor-pointer">
            {editingCustomer ? "Save Changes" : "Create Customer"}
          </button>
        </form>
      </Drawer>

      {/* Add/Edit Product Drawer */}
      <Drawer
        open={showProductForm}
        title={editingProduct ? "Edit Product" : "Add Product"}
        onClose={() => setShowProductForm(false)}
        widthClass="max-w-md"
      >
        <form onSubmit={handleSaveProduct} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              SKU *
            </label>
            <input
              required
              value={pSku}
              onChange={(e) => setPSku(e.target.value)}
              className="input-base w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Product Name *
            </label>
            <input
              required
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              className="input-base w-full px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Category
              </label>
              <input
                value={pCategory}
                onChange={(e) => setPCategory(e.target.value)}
                className="input-base w-full px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Unit Price (₹) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={pPrice}
                onChange={(e) => setPPrice(e.target.value)}
                className="input-base w-full px-3 py-2"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Stock Quantity
            </label>
            <input
              type="number"
              min="0"
              value={pStock}
              onChange={(e) => setPStock(e.target.value)}
              className="input-base w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Description
            </label>
            <textarea
              rows={2}
              value={pDesc}
              onChange={(e) => setPDesc(e.target.value)}
              className="input-base w-full px-3 py-2"
            />
          </div>
          <button type="submit" className="btn-primary w-full py-2 text-sm cursor-pointer">
            {editingProduct ? "Save Changes" : "Add Product"}
          </button>
        </form>
      </Drawer>

      {/* Record Sale Drawer */}
      <Drawer
        open={showSaleForm}
        title="Record Sale Transaction"
        onClose={() => setShowSaleForm(false)}
      >
        <form onSubmit={handleCreateSale} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Customer *
              </label>
              <select
                required
                value={sCustomerId}
                onChange={(e) => setSCustomerId(e.target.value)}
                className="input-base w-full px-3 py-2"
              >
                <option value="">Select customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Sale Date
              </label>
              <input
                type="date"
                value={sDate}
                onChange={(e) => setSDate(e.target.value)}
                className="input-base w-full px-3 py-2"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-secondary)]">Line Items</div>
            {sItems.map((item, idx) => (
              <div key={idx} className="flex gap-2 items-center">
                <select
                  required
                  value={item.product_id}
                  onChange={(e) => {
                    const next = [...sItems];
                    next[idx].product_id = e.target.value;
                    setSItems(next);
                  }}
                  className="input-base flex-1 px-3 py-2"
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
                    const next = [...sItems];
                    next[idx].quantity = Math.max(1, parseInt(e.target.value || "1", 10));
                    setSItems(next);
                  }}
                  className="input-base w-20 px-3 py-2"
                />
                {sItems.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setSItems(sItems.filter((_, i) => i !== idx))}
                    className="p-2 text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() => setSItems([...sItems, { product_id: "", quantity: 1 }])}
              className="text-xs font-medium text-[var(--primary)] hover:underline cursor-pointer"
            >
              + Add Product
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Payment Status
              </label>
              <select
                value={sStatus}
                onChange={(e) => setSStatus(e.target.value as PaymentStatus)}
                className="input-base w-full px-3 py-2"
              >
                <option value="Paid">Paid</option>
                <option value="Pending">Pending</option>
                <option value="Partial">Partial</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Notes
              </label>
              <input
                value={sNotes}
                onChange={(e) => setSNotes(e.target.value)}
                className="input-base w-full px-3 py-2"
              />
            </div>
          </div>

          <div className="surface-subtle p-3 flex justify-between items-center text-sm">
            <span>Calculated Total</span>
            <strong className="tabular-nums">{formatINR(saleDraftTotal)}</strong>
          </div>

          <button type="submit" className="btn-primary w-full py-2 text-sm cursor-pointer">
            Confirm &amp; Record Sale
          </button>
        </form>
      </Drawer>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title={`Delete ${confirmDelete?.label}?`}
        description="This action cannot be undone and will remove the record from the database."
        confirmLabel="Delete"
        danger
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setConfirmDelete(null)}
      />
    </AppShell>
  );
}

export default function DataManagementPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[var(--bg-app)] text-sm text-[var(--text-secondary)]">
          Loading...
        </div>
      }
    >
      <DataManagementInner />
    </Suspense>
  );
}
