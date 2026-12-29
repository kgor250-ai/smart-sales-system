"use client";

import React, { useEffect } from "react";
import { X } from "lucide-react";

export type BadgeVariant = "neutral" | "primary" | "success" | "warning" | "danger" | "ai";

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  neutral: "bg-[#F1F5F3] text-[#334155] border-[#DCE5E1] dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700",
  primary: "bg-[#F0FDFA] text-[#0F766E] border-[#CCFBF1] dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800",
  success: "bg-[#F0FDF4] text-[#15803D] border-[#DCFCE7] dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
  warning: "bg-[#FFFBEB] text-[#B45309] border-[#FEF3C7] dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
  danger: "bg-[#FEF2F2] text-[#DC2626] border-[#FEE2E2] dark:bg-red-950/60 dark:text-red-300 dark:border-red-800",
  ai: "bg-[#EEF2FF] text-[#4F46A5] border-[#E0E7FF] dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800",
};

export function Badge({
  children,
  variant = "neutral",
  className = "",
}: {
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-medium whitespace-nowrap ${BADGE_CLASSES[variant]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded bg-slate-200/80 dark:bg-slate-800 ${className}`}
    />
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-12 px-6 text-center flex flex-col items-center justify-center">
      <div className="w-11 h-11 rounded-xl surface-subtle flex items-center justify-center text-[var(--text-secondary)] mb-3">
        <Icon className="w-5 h-5" />
      </div>
      <div className="text-sm font-semibold text-[var(--text-primary)]">{title}</div>
      <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-sm">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        className="surface-card max-w-md w-full p-6 space-y-4 shadow-xl"
      >
        <div className="text-base font-semibold text-[var(--text-primary)]">{title}</div>
        <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{description}</p>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="btn-secondary px-4 py-2 text-sm cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 rounded-lg text-sm font-medium text-white cursor-pointer transition ${
              danger
                ? "bg-red-600 hover:bg-red-700"
                : "bg-[var(--primary)] hover:bg-[var(--primary-hover)]"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Drawer({
  open,
  title,
  subtitle,
  onClose,
  children,
  widthClass = "max-w-xl",
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  widthClass?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]">
      <div className="flex-1" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full ${widthClass} bg-[var(--bg-card)] border-l border-[var(--border-color)] shadow-2xl flex flex-col h-full`}
      >
        <div className="px-6 py-4 border-b border-[var(--border-color)] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[var(--text-primary)] truncate">{title}</h2>
            {subtitle && (
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}

export function Sparkline({
  values,
  color = "#0F766E",
}: {
  values: number[];
  color?: string;
}) {
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;
  const w = 72;
  const h = 24;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - ((v - min) / range) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}
