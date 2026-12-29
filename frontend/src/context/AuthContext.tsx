"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, getActiveOrgId, getToken, setActiveOrgId, setToken } from "@/lib/api";
import type { Organization, User } from "@/lib/types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  organizations: Organization[];
  activeOrgId: number;
  switchOrganization: (orgId: number) => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeOrgId, setOrgIdState] = useState<number>(1);
  const router = useRouter();

  const loadOrgs = useCallback(async () => {
    try {
      const orgs = await apiFetch<Organization[]>("/api/organizations");
      setOrganizations(orgs);
      const saved = getActiveOrgId();
      if (orgs.some((o) => o.id === saved)) {
        setOrgIdState(saved);
      } else if (orgs.length > 0) {
        setActiveOrgId(orgs[0].id);
        setOrgIdState(orgs[0].id);
      }
    } catch {
      // ignore
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiFetch<User>("/api/auth/me");
      setUser(me);
      await loadOrgs();
    } catch {
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [loadOrgs]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  // Real-time Server-Sent Events (SSE) subscription across sessions
  useEffect(() => {
    const token = getToken();
    if (!user || !token) return;

    const es = new EventSource(`${API_BASE}/api/events/stream?token=${encodeURIComponent(token)}`);
    es.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data);
        if (parsed.type === "data_changed") {
          window.dispatchEvent(new CustomEvent("smart-sales:sync", { detail: parsed }));
        }
      } catch {
        // ignore keepalives
      }
    };
    return () => {
      es.close();
    };
  }, [user]);

  const switchOrganization = useCallback((orgId: number) => {
    setActiveOrgId(orgId);
    setOrgIdState(orgId);
    window.dispatchEvent(
      new CustomEvent("smart-sales:sync", { detail: { type: "org_switched", organization_id: orgId } })
    );
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiFetch<{ access_token: string; user: User }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setToken(res.access_token);
      setUser(res.user);
      await loadOrgs();
      router.push("/");
    },
    [router, loadOrgs]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    setToken(null);
    setUser(null);
    router.push("/login");
  }, [router]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        organizations,
        activeOrgId,
        switchOrganization,
        login,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
