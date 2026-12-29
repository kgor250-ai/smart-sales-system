"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Badge, Skeleton } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch } from "@/lib/api";
import { useRealtimeSync } from "@/lib/useRealtimeSync";
import type { RoleType, User } from "@/lib/types";

export default function UsersPage() {
  const { user: currentUser, activeOrgId } = useAuth();
  const { toast } = useToast();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<RoleType>("sales");
  const [creating, setCreating] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<User[]>("/api/users");
      setUsers(data);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load users", "error");
    } finally {
      setLoading(false);
    }
  }, [activeOrgId, toast]);

  useEffect(() => {
    if (currentUser?.role === "admin") {
      void loadUsers();
    } else if (currentUser) {
      setLoading(false);
    }
  }, [currentUser, loadUsers]);

  useRealtimeSync(loadUsers);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiFetch<User>("/api/users", {
        method: "POST",
        body: JSON.stringify({ full_name: fullName, email, password, role }),
      });
      setFullName("");
      setEmail("");
      setPassword("");
      setRole("sales");
      toast("User account created.", "success");
      await loadUsers();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to create user", "error");
    } finally {
      setCreating(false);
    }
  };

  const handleRoleChange = async (userId: number, newRole: RoleType) => {
    try {
      await apiFetch<User>(`/api/users/${userId}`, {
        method: "PATCH",
        body: JSON.stringify({ role: newRole }),
      });
      toast("User role updated.", "success");
      await loadUsers();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to update role", "error");
    }
  };

  const handleToggleActive = async (u: User) => {
    try {
      await apiFetch<User>(`/api/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !u.is_active }),
      });
      toast(`User ${u.is_active ? "deactivated" : "activated"}.`, "success");
      await loadUsers();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to update status", "error");
    }
  };

  if (currentUser && currentUser.role !== "admin") {
    return (
      <AppShell>
        <div className="surface-card p-8 text-center text-sm text-[var(--text-secondary)]">
          Access denied. Only Admin users can manage accounts and role permissions.
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-6 h-6 text-[var(--primary)]" />
          <div>
            <h1 className="text-[26px] font-semibold tracking-tight">Users &amp; Roles</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-0.5">
              Manage system accounts, role assignments, and backend access permissions.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleCreate}
          className="surface-card p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Full Name
            </label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Jane Doe"
              className="input-base w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jane@smartsales.local"
              className="input-base w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Password
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 6 chars"
              className="input-base w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Role
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as RoleType)}
              className="input-base w-full px-3 py-2"
            >
              <option value="sales">Sales</option>
              <option value="marketing">Marketing</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <button type="submit" disabled={creating} className="btn-primary py-2 px-4 text-sm cursor-pointer">
            {creating ? "Adding..." : "Add User"}
          </button>
        </form>

        <div className="surface-card overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-color)] text-xs uppercase text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-4">
                    <Skeleton className="h-6 w-full" />
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-[var(--bg-hover)]">
                    <td className="px-4 py-3 font-medium">{u.full_name}</td>
                    <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">{u.email}</td>
                    <td className="px-4 py-3">
                      <select
                        value={u.role}
                        disabled={u.id === currentUser?.id}
                        onChange={(e) => void handleRoleChange(u.id, e.target.value as RoleType)}
                        className="input-base px-2.5 py-1 text-xs disabled:opacity-50"
                      >
                        <option value="admin">admin</option>
                        <option value="sales">sales</option>
                        <option value="marketing">marketing</option>
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={u.is_active ? "success" : "neutral"}>
                        {u.is_active ? "Active" : "Inactive"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={u.id === currentUser?.id}
                        onClick={() => void handleToggleActive(u)}
                        className="text-xs font-medium text-[var(--primary)] hover:underline disabled:opacity-40 cursor-pointer"
                      >
                        {u.is_active ? "Deactivate" : "Activate"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
