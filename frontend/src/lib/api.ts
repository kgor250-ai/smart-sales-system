export function getApiBase(): string {
  if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
  if (
    typeof window !== "undefined" &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1"
  ) {
    return "";
  }
  return "http://127.0.0.1:8000";
}

const TOKEN_KEY = "smart_sales_token";
const ORG_KEY = "smart_sales_org_id";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function getActiveOrgId(): number {
  if (typeof window === "undefined") return 1;
  const raw = localStorage.getItem(ORG_KEY);
  const parsed = raw ? parseInt(raw, 10) : 1;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export function setActiveOrgId(orgId: number): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(ORG_KEY, String(orgId));
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const orgId = getActiveOrgId();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!headers.has("X-Organization-Id")) {
    headers.set("X-Organization-Id", String(orgId));
  }
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${getApiBase()}${path}`, {
    cache: "no-store",
    ...options,
    headers,
    credentials: "include",
  });

  const method = (options.method || "GET").toUpperCase();

  if (res.status === 204) {
    if (typeof window !== "undefined" && method !== "GET") {
      window.dispatchEvent(new CustomEvent("smart-sales:sync", { detail: { path, method } }));
    }
    return undefined as T;
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      (data && (data.detail || data.message)) ||
      `Request failed with status ${res.status}`;
    throw new Error(typeof message === "string" ? message : JSON.stringify(message));
  }
  if (typeof window !== "undefined" && method !== "GET") {
    window.dispatchEvent(new CustomEvent("smart-sales:sync", { detail: { path, method } }));
  }
  return data as T;
}

export async function downloadFile(path: string, filename: string): Promise<void> {
  const token = getToken();
  const orgId = getActiveOrgId();
  const headers = new Headers();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  headers.set("X-Organization-Id", String(orgId));
  const res = await fetch(`${getApiBase()}${path}`, {
    headers,
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
