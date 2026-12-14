import axios from "axios";

export const API_BASE = import.meta.env.VITE_API_BASE ?? "http://localhost:8000";

export const api = axios.create({
  baseURL: API_BASE,
});

// ---- Sesión: el token se guarda en el navegador y se envía en cada petición ----
export const TOKEN_KEY = "nac_token";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* almacenamiento bloqueado: la sesión dura solo mientras la pestaña esté abierta en memoria */
  }
}

api.interceptors.request.use((cfg) => {
  const t = getToken();
  if (t) cfg.headers.set("Authorization", `Bearer ${t}`);
  return cfg;
});

api.interceptors.response.use(
  (r) => r,
  (err) => {
    const url = String(err?.config?.url ?? "");
    // 401 fuera del login = sesión vencida o revocada: se cierra la sesión local.
    if (err?.response?.status === 401 && !url.includes("/api/auth/login")) {
      setToken(null);
      window.dispatchEvent(new Event("nac:unauthorized"));
    }
    return Promise.reject(err);
  },
);

/** Mensaje legible de un error de la API (usa `detail` del backend si existe). */
export function apiError(e: any, fallback: string): string {
  const d = e?.response?.data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d) && d[0]?.msg) return String(d[0].msg);
  if (!e?.response) return "No se pudo conectar con el servidor.";
  return e?.message ?? fallback;
}

export type PageKey = "dashboard" | "search" | "reincidences" | "blocks" | "update";

export type AuthUser = {
  id: number;
  username: string;
  full_name: string;
  role: "admin" | "user";
  permissions: PageKey[];
  is_active: boolean;
  must_change_password: boolean;
  created_at: string;
  last_login: string | null;
};

export type TokenResp = { access_token: string; token_type: string; user: AuthUser };

export type AlertOut = {
  id: number;
  received_time: string;
  folder: string;
  alert: string;
  hostname: string;
  ip: string;
  mac: string;
  user: string;
  segment: string;
  policy_name?: string | null;
  domain?: string | null;
  gateway?: string | null;
  recurrence?: number | null;
  has_confirmation?: boolean | null;
  confirmation_time?: string | null;
   os?: string | null;
   nic_vendor?: string | null;
};

export type Dashboard = {
  total_alerts: number;
  top_alerts: { label: string; count: number; severity?: string | null }[];
  top_reincidences: { label: string; count: number }[];
  severity_breakdown: { label: string; count: number }[];
  latest_blocks: AlertOut[];
  /** Conteos reales por día (label YYYY-MM-DD), últimos 7 días */
  alerts_by_day: { label: string; count: number }[];
  blocks_by_day: { label: string; count: number }[];
  /** Hostnames con al menos 2 alertas en toda la base */
  hosts_with_reincidence: number;
};

export type OpsDashboard = {
  kpis: {
    window_days: number;
    pending_hours: number;
    total_blocks_window: number;
    confirmed_blocks_window: number;
    confirm_rate_window: number; // 0..1
    backlog_pending: number;
    backlog_over_24h: number;
    backlog_over_48h: number;
    p50_time_to_confirm_minutes?: number | null;
    p90_time_to_confirm_minutes?: number | null;
  };
  top_segments_pending: { label: string; count: number }[];
  pending_blocks: {
    received_time: string;
    age_minutes: number;
    recurrence: number;
    ip: string;
    mac: string;
    hostname: string;
    segment: string;
    policy_name?: string | null;
    os: string;
    nic_vendor: string;
    gateway?: string | null;
  }[];
  data_quality: {
    window_days: number;
    total_rows: number;
    pct_with_segment: number;
    pct_with_hostname: number;
    pct_with_ip: number;
    pct_with_mac: number;
    pct_with_os: number;
    pct_with_nic_vendor: number;
  };
};

export function formatDateTimeCO(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  return d.toLocaleString("es-CO", {
    hour12: true,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

