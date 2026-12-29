"use client";

import React, { useState } from "react";
import { Eye, EyeOff, Lock, Mail, TrendingUp } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

const DEMO_ACCOUNTS = [
  {
    label: "Admin",
    desc: "Full platform & user permissions",
    email: "admin@smartsales.local",
    pass: "Admin@123",
  },
  {
    label: "Sales",
    desc: "Customers, sales, quotations & follow-ups",
    email: "sales@smartsales.local",
    pass: "Sales@123",
  },
  {
    label: "Marketing",
    desc: "Segments, campaigns, feedback & forecasting",
    email: "marketing@smartsales.local",
    pass: "Marketing@123",
  },
];

export default function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid email or password.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-app)] p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-center gap-2.5">
          <div className="w-9 h-9 rounded-[10px] bg-[#0F766E] flex items-center justify-center">
            <TrendingUp className="w-5 h-5 text-[#6EE7B7]" />
          </div>
          <div>
            <div className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
              Smart Sales System
            </div>
          </div>
        </div>

        <div className="surface-card p-8 space-y-6">
          <div>
            <h1 className="text-xl font-semibold text-[var(--text-primary)]">
              Sign in to your account
            </h1>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Enter your credentials to access your role-based workspace.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 dark:bg-red-950/40 dark:border-red-800 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
              >
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@smartsales.local"
                  className="input-base w-full pl-9 pr-3 py-2.5"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="input-base w-full pl-9 pr-10 py-2.5"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary w-full py-2.5 text-sm cursor-pointer"
            >
              {submitting ? "Signing in..." : "Sign In"}
            </button>
          </form>

          <div className="pt-5 border-t border-[var(--border-color)] space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Demo Accounts (Click to Fill)
            </div>
            <div className="space-y-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.label}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.pass);
                    setError(null);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-[var(--border-color)] hover:bg-[var(--bg-subtle)] text-left transition cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-semibold">{acc.label}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">{acc.desc}</div>
                  </div>
                  <span className="text-[11px] font-medium text-[var(--primary)]">Use</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
