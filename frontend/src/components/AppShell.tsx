"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Bell,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  LayoutDashboard,
  Lightbulb,
  LineChart,
  LogOut,
  Mail,
  Menu,
  MessageSquareHeart,
  Moon,
  Package,
  Plus,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { useRealtimeSync } from "@/lib/useRealtimeSync";
import type { AppNotification, Customer, Product, Quotation, RemindersResponse, Sale } from "@/lib/types";

const SIDEBAR_KEY = "smart_sales_sidebar_collapsed";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: string[];
  match: (pathname: string, tab: string | null, view: string | null) => boolean;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const { user, loading, logout, organizations, activeOrgId, switchOrganization } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();

  const tab = searchParams.get("tab");
  const view = searchParams.get("view");

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const [searchResults, setSearchResults] = useState<{
    customers: Customer[];
    products: Product[];
    quotations: Quotation[];
    sales: Sale[];
  }>({ customers: [], products: [], quotations: [], sales: [] });
  const [reminders, setReminders] = useState<RemindersResponse | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const searchRef = useRef<HTMLDivElement>(null);
  const quickRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const saved = localStorage.getItem(SIDEBAR_KEY);
    if (saved === "true") setCollapsed(true);
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, tab, view]);

  // Close dropdowns on outside click
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (searchRef.current && !searchRef.current.contains(target)) setSearchOpen(false);
      if (quickRef.current && !quickRef.current.contains(target)) setQuickCreateOpen(false);
      if (notifRef.current && !notifRef.current.contains(target)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(target)) setProfileOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // Load notifications (follow-up reminders + persistent notifications) & subscribe to real-time sync
  const loadReminders = React.useCallback(async () => {
    if (!user) return;
    try {
      const notifs = await apiFetch<AppNotification[]>("/api/notifications");
      setNotifications(notifs);
      if (user.role === "admin" || user.role === "sales") {
        const r = await apiFetch<RemindersResponse>("/api/quotations/reminders");
        setReminders(r);
      }
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    void loadReminders();
  }, [loadReminders, pathname]);

  useRealtimeSync(loadReminders);

  // Debounced global search
  useEffect(() => {
    if (!user || !searchQuery.trim()) {
      setSearchResults({ customers: [], products: [], quotations: [], sales: [] });
      return;
    }
    const timer = setTimeout(() => {
      void (async () => {
        const q = encodeURIComponent(searchQuery.trim());
        try {
          const [c, p, s, qt] = await Promise.all([
            apiFetch<Customer[]>(`/api/customers?q=${q}`),
            apiFetch<Product[]>(`/api/products?q=${q}`),
            apiFetch<Sale[]>(`/api/sales?q=${q}`),
            user.role === "admin" || user.role === "sales"
              ? apiFetch<Quotation[]>(`/api/quotations?q=${q}`)
              : Promise.resolve([]),
          ]);
          setSearchResults({
            customers: c.slice(0, 4),
            products: p.slice(0, 4),
            sales: s.slice(0, 4),
            quotations: qt.slice(0, 4),
          });
        } catch {
          // ignore
        }
      })();
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery, user]);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem(SIDEBAR_KEY, String(next));
      return next;
    });
  };

  const navGroups: NavGroup[] = useMemo(
    () => [
      {
        title: "OVERVIEW",
        items: [
          {
            href: "/",
            label: "Dashboard",
            icon: LayoutDashboard,
            roles: ["admin", "sales", "marketing"],
            match: (p) => p === "/",
          },
        ],
      },
      {
        title: "SALES MANAGEMENT",
        items: [
          {
            href: "/data?tab=customers",
            label: "Customers",
            icon: Users,
            roles: ["admin", "sales", "marketing"],
            match: (p, t) => p === "/data" && (!t || t === "customers"),
          },
          {
            href: "/data?tab=products",
            label: "Products",
            icon: Package,
            roles: ["admin", "sales", "marketing"],
            match: (p, t) => p === "/data" && t === "products",
          },
          {
            href: "/data?tab=sales",
            label: "Sales Records",
            icon: Receipt,
            roles: ["admin", "sales", "marketing"],
            match: (p, t) => p === "/data" && (t === "sales" || t === "import"),
          },
          {
            href: "/quotations",
            label: "Quotations",
            icon: FileText,
            roles: ["admin", "sales"],
            match: (p, _t, v) => p === "/quotations" && v !== "followups",
          },
          {
            href: "/quotations?view=followups",
            label: "Follow-ups",
            icon: CalendarClock,
            roles: ["admin", "sales"],
            match: (p, _t, v) => p === "/quotations" && v === "followups",
          },
        ],
      },
      {
        title: "MARKETING",
        items: [
          {
            href: "/intelligence?tab=segments",
            label: "Customer Segments",
            icon: Sparkles,
            roles: ["admin", "sales", "marketing"],
            match: (p, t) => p === "/intelligence" && (!t || t === "segments"),
          },
          {
            href: "/campaigns",
            label: "Email Campaigns",
            icon: Mail,
            roles: ["admin", "marketing"],
            match: (p) => p === "/campaigns",
          },
          {
            href: "/feedback",
            label: "Customer Feedback",
            icon: MessageSquareHeart,
            roles: ["admin", "sales", "marketing"],
            match: (p) => p === "/feedback",
          },
        ],
      },
      {
        title: "INTELLIGENCE",
        items: [
          {
            href: "/intelligence?tab=recommendations",
            label: "Recommendations",
            icon: Lightbulb,
            roles: ["admin", "sales", "marketing"],
            match: (p, t) => p === "/intelligence" && t === "recommendations",
          },
          {
            href: "/forecasting",
            label: "Sales Forecasting",
            icon: LineChart,
            roles: ["admin", "sales", "marketing"],
            match: (p) => p === "/forecasting",
          },
        ],
      },
      {
        title: "ADMINISTRATION",
        items: [
          {
            href: "/users",
            label: "Users and Roles",
            icon: ShieldCheck,
            roles: ["admin"],
            match: (p) => p === "/users",
          },
          {
            href: "/settings",
            label: "Settings",
            icon: Settings,
            roles: ["admin", "marketing"],
            match: (p) => p === "/settings",
          },
        ],
      },
    ],
    []
  );

  const breadcrumbLabel = useMemo(() => {
    if (pathname === "/") return "Dashboard";
    if (pathname.startsWith("/customers/")) return "Customer Profile";
    if (pathname === "/data") {
      if (tab === "products") return "Products";
      if (tab === "sales") return "Sales Records";
      if (tab === "import") return "Data Import";
      return "Customers";
    }
    if (pathname === "/quotations") return view === "followups" ? "Follow-ups" : "Quotations";
    if (pathname === "/intelligence") {
      if (tab === "recommendations") return "Product Recommendations";
      return "Customer Segments";
    }
    if (pathname === "/settings") return "Settings";
    if (pathname === "/campaigns") return "Email Campaigns";
    if (pathname === "/feedback") return "Customer Feedback";
    if (pathname === "/forecasting") return "Sales Forecasting & Analytics";
    if (pathname === "/users") return "Users & Roles";
    return "Workspace";
  }, [pathname, tab, view]);

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-app)]">
        <div className="flex items-center gap-3 text-sm font-medium text-[var(--text-secondary)]">
          <div className="w-5 h-5 border-2 border-[var(--primary)] border-t-transparent rounded-full animate-spin" />
          Loading Smart Sales System...
        </div>
      </div>
    );
  }

  const urgentNotifs = [
    ...(reminders?.overdue.map((q) => ({ ...q, kind: "Overdue" as const })) || []),
    ...(reminders?.due_today.map((q) => ({ ...q, kind: "Due Today" as const })) || []),
  ];

  const initials = user.full_name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const renderSidebarContent = (isMobile = false) => {
    const isCompact = collapsed && !isMobile;
    return (
      <div className="flex flex-col h-full bg-[#102D2A] text-[#D5E5E1] select-none">
        {/* Brand */}
        <div className="h-14 px-3.5 border-b border-[#18413D] flex items-center justify-between gap-2 shrink-0">
          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-[10px] bg-[#18564F] border border-[#246E66] flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4 text-[#6EE7B7]" />
            </div>
            {!isCompact && (
              <div className="min-w-0">
                <div className="text-sm font-semibold tracking-tight text-white truncate">
                  Smart Sales
                </div>
                <div className="text-[11px] text-[#9BB7B0] truncate">Intelligence CRM</div>
              </div>
            )}
          </Link>
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="p-1.5 rounded-lg text-[#9BB7B0] hover:text-white hover:bg-[#18564F]/60 cursor-pointer"
              aria-label="Close navigation"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleCollapse}
              className="p-1.5 rounded-lg text-[#9BB7B0] hover:text-white hover:bg-[#18564F]/60 cursor-pointer"
              aria-label={isCompact ? "Expand sidebar" : "Collapse sidebar"}
              title={isCompact ? "Expand sidebar" : "Collapse sidebar"}
            >
              {isCompact ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 px-2.5 py-4 space-y-5 overflow-y-auto">
          {navGroups.map((group) => {
            const visible = group.items.filter((item) => item.roles.includes(user.role));
            if (visible.length === 0) return null;
            return (
              <div key={group.title}>
                {!isCompact && (
                  <div className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#7FA098]">
                    {group.title}
                  </div>
                )}
                <div className="space-y-0.5">
                  {visible.map((item) => {
                    const active = item.match(pathname, tab, view);
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        title={isCompact ? item.label : undefined}
                        className={`flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-[13px] font-medium transition-colors duration-150 ${
                          active
                            ? "bg-[#18564F] text-white shadow-sm"
                            : "text-[#D5E5E1] hover:bg-[#163D39] hover:text-white"
                        } ${isCompact ? "justify-center" : ""}`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? "text-[#6EE7B7]" : "text-[#9BB7B0]"
                          }`}
                        />
                        {!isCompact && <span className="truncate">{item.label}</span>}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Bottom User Profile */}
        <div className="p-3 border-t border-[#18413D]">
          <div className={`flex items-center gap-2.5 ${isCompact ? "justify-center" : ""}`}>
            <div className="w-8 h-8 rounded-[10px] bg-[#18564F] border border-[#246E66] flex items-center justify-center text-xs font-semibold text-[#6EE7B7] shrink-0">
              {initials}
            </div>
            {!isCompact && (
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white truncate">{user.full_name}</div>
                <div className="text-[11px] text-[#9BB7B0] capitalize truncate">{user.role}</div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden md:block shrink-0 border-r border-[#18413D] transition-all duration-200 ${
          collapsed ? "w-[68px]" : "w-64"
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="w-64 h-full shadow-2xl">{renderSidebarContent(true)}</div>
          <div
            className="flex-1 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navigation */}
        <header className="h-14 bg-[var(--bg-card)] border-b border-[var(--border-color)] px-4 md:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="md:hidden p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm min-w-0">
              <Link
                href="/"
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] hidden sm:inline"
              >
                Smart Sales
              </Link>
              <span className="text-[var(--text-secondary)] hidden sm:inline">/</span>
              <span className="font-semibold text-[var(--text-primary)] truncate">
                {breadcrumbLabel}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {/* Workspace Switcher (Production vs Demo) */}
            {organizations.length > 0 && (
              <select
                value={activeOrgId}
                onChange={(e) => switchOrganization(Number(e.target.value))}
                aria-label="Select Workspace"
                className="input-base px-2.5 py-1.5 text-xs font-medium max-w-[190px]"
              >
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.is_demo ? "Demo Workspace" : "Business Workspace"}
                  </option>
                ))}
              </select>
            )}

            {/* Global Search */}
            <div ref={searchRef} className="relative hidden sm:block">
              <div className="relative">
                <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onFocus={() => setSearchOpen(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                  }}
                  placeholder="Search customers, quotes, SKUs..."
                  className="input-base pl-9 pr-3 py-1.5 w-52 lg:w-72 text-xs"
                />
              </div>

              {searchOpen && searchQuery.trim().length > 0 && (
                <div className="absolute right-0 mt-1.5 w-80 surface-card shadow-xl p-2 z-50 max-h-96 overflow-y-auto space-y-2">
                  {searchResults.customers.length > 0 && (
                    <div>
                      <div className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
                        Customers
                      </div>
                      {searchResults.customers.map((c) => (
                        <Link
                          key={c.id}
                          href={`/customers/${c.id}`}
                          onClick={() => setSearchOpen(false)}
                          className="block px-2.5 py-1.5 rounded-md hover:bg-[var(--bg-subtle)] text-xs"
                        >
                          <div className="font-medium">{c.name}</div>
                          <div className="text-[11px] text-[var(--text-secondary)]">{c.email}</div>
                        </Link>
                      ))}
                    </div>
                  )}
                  {searchResults.products.length > 0 && (
                    <div>
                      <div className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
                        Products
                      </div>
                      {searchResults.products.map((p) => (
                        <Link
                          key={p.id}
                          href="/data?tab=products"
                          onClick={() => setSearchOpen(false)}
                          className="flex justify-between px-2.5 py-1.5 rounded-md hover:bg-[var(--bg-subtle)] text-xs"
                        >
                          <span className="font-medium truncate">{p.name}</span>
                          <span className="tabular-nums text-[var(--text-secondary)]">
                            {formatINR(p.unit_price)}
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                  {searchResults.quotations.length > 0 && (
                    <div>
                      <div className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
                        Quotations
                      </div>
                      {searchResults.quotations.map((q) => (
                        <Link
                          key={q.id}
                          href="/quotations"
                          onClick={() => setSearchOpen(false)}
                          className="flex justify-between px-2.5 py-1.5 rounded-md hover:bg-[var(--bg-subtle)] text-xs"
                        >
                          <span className="font-medium">{q.quote_number}</span>
                          <span className="tabular-nums">{formatINR(q.total_amount)}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                  {searchResults.customers.length === 0 &&
                    searchResults.products.length === 0 &&
                    searchResults.quotations.length === 0 &&
                    searchResults.sales.length === 0 && (
                      <div className="px-3 py-4 text-center text-xs text-[var(--text-secondary)]">
                        No matching records found.
                      </div>
                    )}
                </div>
              )}
            </div>

            {/* Quick Create */}
            {(user.role === "admin" || user.role === "sales" || user.role === "marketing") && (
              <div ref={quickRef} className="relative">
                <button
                  type="button"
                  onClick={() => setQuickCreateOpen((v) => !v)}
                  className="btn-primary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Quick Create</span>
                </button>
                {quickCreateOpen && (
                  <div className="absolute right-0 mt-1.5 w-48 surface-card shadow-lg p-1.5 z-50 text-xs">
                    {(user.role === "admin" || user.role === "sales") && (
                      <>
                        <Link
                          href="/data?tab=customers&create=1"
                          onClick={() => setQuickCreateOpen(false)}
                          className="block px-3 py-2 rounded-md hover:bg-[var(--bg-subtle)] font-medium"
                        >
                          New Customer
                        </Link>
                        <Link
                          href="/data?tab=sales&create=1"
                          onClick={() => setQuickCreateOpen(false)}
                          className="block px-3 py-2 rounded-md hover:bg-[var(--bg-subtle)] font-medium"
                        >
                          Record Sale
                        </Link>
                        <Link
                          href="/quotations?create=1"
                          onClick={() => setQuickCreateOpen(false)}
                          className="block px-3 py-2 rounded-md hover:bg-[var(--bg-subtle)] font-medium"
                        >
                          New Quotation
                        </Link>
                      </>
                    )}
                    {(user.role === "admin" || user.role === "marketing") && (
                      <Link
                        href="/campaigns?create=1"
                        onClick={() => setQuickCreateOpen(false)}
                        className="block px-3 py-2 rounded-md hover:bg-[var(--bg-subtle)] font-medium"
                      >
                        New Email Campaign
                      </Link>
                    )}
                    <Link
                      href="/feedback"
                      onClick={() => setQuickCreateOpen(false)}
                      className="block px-3 py-2 rounded-md hover:bg-[var(--bg-subtle)] font-medium"
                    >
                      Log Feedback
                    </Link>
                  </div>
                )}
              </div>
            )}

            {/* Notifications */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] relative cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {(urgentNotifs.length > 0 || notifications.some((n) => !n.is_read)) && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-600" />
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-1.5 w-80 surface-card shadow-xl p-3 z-50 space-y-2">
                  <div className="flex items-center justify-between border-b border-[var(--border-color)] pb-2">
                    <span className="text-xs font-semibold">Notifications &amp; Reminders</span>
                    <Link
                      href="/quotations?view=followups"
                      onClick={() => setNotifOpen(false)}
                      className="text-[11px] text-[var(--primary)] hover:underline"
                    >
                      Follow-ups
                    </Link>
                  </div>
                  {urgentNotifs.length === 0 && notifications.length === 0 ? (
                    <div className="py-4 text-center text-xs text-[var(--text-secondary)]">
                      No notifications or follow-up reminders.
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-72 overflow-y-auto">
                      {urgentNotifs.slice(0, 4).map((n) => (
                        <Link
                          key={`fu-${n.id}`}
                          href="/quotations?view=followups"
                          onClick={() => setNotifOpen(false)}
                          className="block p-2 rounded-md hover:bg-[var(--bg-subtle)] text-xs"
                        >
                          <div className="flex justify-between font-medium">
                            <span>{n.quote_number}</span>
                            <span
                              className={n.kind === "Overdue" ? "text-red-600" : "text-amber-600"}
                            >
                              {n.kind}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] truncate">
                            {n.customer_name} • {n.follow_up_date}
                          </div>
                        </Link>
                      ))}
                      {notifications.slice(0, 8).map((n) => (
                        <Link
                          key={`nt-${n.id}`}
                          href={n.link || "/"}
                          onClick={() => {
                            setNotifOpen(false);
                            if (!n.is_read) {
                              void apiFetch(`/api/notifications/${n.id}/read`, { method: "PATCH" }).then(
                                () => void loadReminders()
                              );
                            }
                          }}
                          className={`block p-2 rounded-md hover:bg-[var(--bg-subtle)] text-xs ${
                            n.is_read ? "opacity-65" : "bg-[#F0FDFA]/60 dark:bg-teal-950/30"
                          }`}
                        >
                          <div className="flex justify-between font-medium">
                            <span className="truncate">{n.title}</span>
                            {!n.is_read && (
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--primary)] mt-1 shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] truncate">
                            {n.message}
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Theme Switcher */}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              aria-label="Toggle light or dark theme"
              title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
            >
              {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            {/* User Profile Dropdown */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                className="flex items-center gap-2 pl-2 pr-2.5 py-1 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <div className="w-7 h-7 rounded-[8px] bg-[#F0FDFA] border border-[#CCFBF1] text-[#0F766E] dark:bg-teal-950/60 dark:border-teal-800 dark:text-[#6EE7B7] flex items-center justify-center text-xs font-semibold">
                  {initials}
                </div>
                <span className="hidden lg:inline text-xs font-medium">{user.full_name}</span>
                <ChevronDown className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              </button>
              {profileOpen && (
                <div className="absolute right-0 mt-1.5 w-52 surface-card shadow-xl p-1.5 z-50 text-xs">
                  <div className="px-3 py-2 border-b border-[var(--border-color)]">
                    <div className="font-semibold truncate">{user.full_name}</div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">
                      {user.email}
                    </div>
                  </div>
                  {user.role === "admin" && (
                    <Link
                      href="/users"
                      onClick={() => setProfileOpen(false)}
                      className="block px-3 py-2 rounded-md hover:bg-[var(--bg-subtle)] font-medium mt-1"
                    >
                      Users &amp; Roles
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="w-full text-left px-3 py-2 rounded-md hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 font-medium flex items-center gap-2 cursor-pointer mt-0.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 lg:p-8 overflow-x-hidden">{children}</main>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[var(--bg-app)] text-sm text-[var(--text-secondary)]">
          Loading workspace...
        </div>
      }
    >
      <AppShellInner>{children}</AppShellInner>
    </Suspense>
  );
}
