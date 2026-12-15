import axios, { AxiosError } from "axios";

/**
 * Cliente de datos. La web ya no habla con un backend propio: usa Supabase
 * (Auth + Postgres vía RPC) y una Edge Function para administrar usuarios.
 * `api.get/post/patch/delete` conserva la forma anterior (rutas /api/...) y las
 * traduce a llamadas Supabase, así las páginas no cambian.
 */
export const SUPABASE_URL = ((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? "").replace(/\/+$/, "");
const SUPABASE_KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? "";

export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

const http = axios.create({ baseURL: SUPABASE_URL, headers: { apikey: SUPABASE_KEY } });

// ---------------------------------------------------------------------------
// Sesión (access token + refresh token en el navegador)
// ---------------------------------------------------------------------------
type Session = { access_token: string; refresh_token: string; expires_at: number; user_id: string };
const SESSION_KEY = "nac_session";
let memorySession: Session | null = null;

function readSession(): Session | null {
  if (memorySession) return memorySession;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) memorySession = JSON.parse(raw) as Session;
  } catch {
    /* almacenamiento bloqueado */
  }
  return memorySession;
}

function writeSession(s: Session | null): void {
  memorySession = s;
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* sesión solo en memoria */
  }
}

export function hasSession(): boolean {
  return !!readSession();
}

function toSession(d: any): Session {
  return {
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + Number(d.expires_in ?? 3600),
    user_id: d.user?.id ?? readSession()?.user_id ?? "",
  };
}

function authError(status: number, detail: string) {
  return Object.assign(new Error(detail), { response: { status, data: { detail } } });
}

function pgMessage(e: unknown, fallback = "Error de servidor"): { status: number; detail: string } {
  const ax = e as AxiosError<any>;
  if (!ax?.response) return { status: 0, detail: "No se pudo conectar con el servidor." };
  const d = ax.response.data ?? {};
  let detail: string = d.message || d.msg || d.error_description || d.error || fallback;
  if (d.code === "42501") detail = "No tienes permiso para esta sección.";
  if (/invalid login credentials/i.test(detail)) detail = "Usuario o contraseña incorrectos.";
  return { status: ax.response.status, detail };
}

let refreshing: Promise<Session | null> | null = null;

async function refreshSession(): Promise<Session | null> {
  const cur = readSession();
  if (!cur) return null;
  if (!refreshing) {
    refreshing = http
      .post("/auth/v1/token?grant_type=refresh_token", { refresh_token: cur.refresh_token })
      .then((r) => {
        const s = toSession(r.data);
        writeSession(s);
        return s;
      })
      .catch(() => {
        writeSession(null);
        window.dispatchEvent(new Event("nac:unauthorized"));
        return null;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

async function accessToken(): Promise<string> {
  let s = readSession();
  if (!s) throw authError(401, "Sesión no iniciada.");
  if (s.expires_at - 60 < Math.floor(Date.now() / 1000)) {
    s = await refreshSession();
    if (!s) throw authError(401, "Sesión vencida.");
  }
  return s.access_token;
}

async function call<T>(method: "get" | "post" | "patch" | "delete", url: string, data?: unknown, params?: Record<string, unknown>): Promise<T> {
  if (!supabaseConfigured) throw authError(0, "Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY.");
  const token = await accessToken();
  try {
    const r = await http.request<T>({
      method,
      url,
      data,
      params,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(method === "patch" || method === "delete" ? { Prefer: "return=minimal" } : {}),
      },
    });
    return r.data;
  } catch (e) {
    const { status, detail } = pgMessage(e);
    if (status === 401) {
      writeSession(null);
      window.dispatchEvent(new Event("nac:unauthorized"));
    }
    throw authError(status, detail);
  }
}

/** Llama a una función de Postgres (RPC). Solo se envían los argumentos con valor. */
export function rpc<T = any>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) if (v !== undefined && v !== null && v !== "") clean[k] = v;
  return call<T>("post", `/rest/v1/rpc/${name}`, clean);
}

// ---------------------------------------------------------------------------
// Autenticación
// ---------------------------------------------------------------------------
export async function signIn(email: string, password: string): Promise<void> {
  if (!supabaseConfigured) throw authError(0, "Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY.");
  try {
    const r = await http.post("/auth/v1/token?grant_type=password", { email: email.trim().toLowerCase(), password });
    writeSession(toSession(r.data));
  } catch (e) {
    const { status, detail } = pgMessage(e, "No se pudo iniciar sesión");
    throw authError(status, detail);
  }
}

export async function signOut(): Promise<void> {
  const s = readSession();
  writeSession(null);
  if (s && supabaseConfigured) {
    try {
      await http.post("/auth/v1/logout", null, { headers: { Authorization: `Bearer ${s.access_token}` } });
    } catch {
      /* ya se cerró localmente */
    }
  }
}

/** Cambia la contraseña del usuario actual (verifica antes la contraseña actual). */
export async function changePassword(email: string, current: string, next: string): Promise<void> {
  try {
    await http.post("/auth/v1/token?grant_type=password", { email, password: current });
  } catch {
    throw authError(400, "La contraseña actual no es correcta.");
  }
  await setNewPassword(next);
}

async function setNewPassword(next: string): Promise<void> {
  const token = await accessToken();
  try {
    await http.put("/auth/v1/user", { password: next }, { headers: { Authorization: `Bearer ${token}` } });
  } catch (e) {
    const { status, detail } = pgMessage(e, "No se pudo cambiar la contraseña");
    throw authError(status, /different from the old/i.test(detail) ? "La nueva contraseña debe ser distinta de la actual." : detail);
  }
  await rpc("api_password_changed");
}

export type Profile = {
  id: string;
  email: string;
  full_name: string;
  role: "admin" | "user" | "connector";
  permissions: PageKey[];
  is_active: boolean;
  must_change_password: boolean;
  created_at: string;
  last_login: string | null;
};

function toUser(p: Profile, forSelf: boolean): AuthUser {
  const admin = p.role === "admin";
  return {
    id: p.id,
    username: p.email,
    full_name: p.full_name,
    role: admin ? "admin" : "user",
    permissions: forSelf && admin ? ["dashboard", "search", "reincidences", "blocks", "update"] : (p.permissions ?? []),
    is_active: p.is_active,
    must_change_password: p.must_change_password,
    created_at: p.created_at,
    last_login: p.last_login,
  };
}

export async function fetchMe(): Promise<AuthUser> {
  const s = readSession();
  if (!s) throw authError(401, "Sesión no iniciada.");
  const rows = await call<Profile[]>("get", "/rest/v1/profiles", undefined, { select: "*", id: `eq.${s.user_id}` });
  const p = rows?.[0];
  if (!p) throw authError(403, "Tu usuario no tiene perfil. Contacta al administrador.");
  if (!p.is_active) throw authError(403, "Usuario inactivo. Contacta al administrador.");
  if (p.role === "connector") throw authError(403, "Esta cuenta es del conector y no puede entrar a la web.");
  return toUser(p, true);
}

// ---------------------------------------------------------------------------
// Administración de usuarios (Edge Function admin-users)
// ---------------------------------------------------------------------------
async function adminFn(body: Record<string, unknown>): Promise<any> {
  const token = await accessToken();
  try {
    const r = await http.post("/functions/v1/admin-users", body, { headers: { Authorization: `Bearer ${token}` } });
    return r.data;
  } catch (e) {
    const ax = e as AxiosError<any>;
    const detail = ax?.response?.data?.error ?? pgMessage(e).detail;
    throw authError(ax?.response?.status ?? 0, String(detail));
  }
}

// ---------------------------------------------------------------------------
// Compatibilidad: rutas /api/... -> Supabase
// ---------------------------------------------------------------------------
function withP(params: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params ?? {})) out[`p_${k}`] = v;
  return out;
}

type Cfg = { params?: Record<string, unknown>; timeout?: number };
type Resp<T> = { data: T };

async function route<T>(method: string, url: string, body?: any, cfg?: Cfg): Promise<Resp<T>> {
  const params = cfg?.params;
  const path = url.split("?")[0];

  if (method === "get") {
    if (path === "/api/health") return { data: (await rpc("api_health")) as T };
    if (path === "/api/dashboard") return { data: (await rpc("api_dashboard", withP(params))) as T };
    if (path === "/api/dashboard/ops") return { data: (await rpc("api_dashboard_ops", withP(params))) as T };
    if (path === "/api/alerts/search") return { data: (await rpc("api_search", withP(params))) as T };
    if (path === "/api/reincidences") return { data: (await rpc("api_reincidences", withP(params))) as T };
    if (path === "/api/blocks/today") return { data: (await rpc("api_blocks_today")) as T };
    if (path === "/api/users") {
      const rows = await call<Profile[]>("get", "/rest/v1/profiles", undefined, {
        select: "*",
        role: "neq.connector",
        order: "created_at.asc",
      });
      return { data: rows.map((p) => toUser(p, false)) as T };
    }
  }

  if (method === "post" && path === "/api/users") {
    const r = await adminFn({
      action: "create",
      email: body.username,
      full_name: body.full_name,
      password: body.password,
      role: body.role,
      permissions: body.permissions,
    });
    return { data: r as T };
  }

  const m = path.match(/^\/api\/users\/([0-9a-f-]{36})$/i);
  if (m && method === "patch") {
    const id = m[1];
    const upd: Record<string, unknown> = {
      full_name: body.full_name,
      role: body.role,
      permissions: body.role === "admin" ? [] : body.permissions,
      is_active: body.is_active,
    };
    await call("patch", `/rest/v1/profiles?id=eq.${id}`, upd);
    if (body.password) await adminFn({ action: "reset_password", id, password: body.password });
    if (body.password && body.must_change_password === false) {
      await call("patch", `/rest/v1/profiles?id=eq.${id}`, { must_change_password: false });
    }
    return { data: { ok: true } as T };
  }
  if (m && method === "delete") {
    await adminFn({ action: "delete", id: m[1] });
    return { data: { ok: true } as T };
  }

  throw authError(404, `Ruta no soportada: ${method.toUpperCase()} ${path}`);
}

export const api = {
  get: <T = any>(url: string, cfg?: Cfg) => route<T>("get", url, undefined, cfg),
  post: <T = any>(url: string, body?: any, cfg?: Cfg) => route<T>("post", url, body, cfg),
  patch: <T = any>(url: string, body?: any, cfg?: Cfg) => route<T>("patch", url, body, cfg),
  delete: <T = any>(url: string, cfg?: Cfg) => route<T>("delete", url, undefined, cfg),
};

/** Mensaje legible de un error. */
export function apiError(e: any, fallback: string): string {
  const d = e?.response?.data?.detail;
  if (typeof d === "string" && d) return d;
  if (e?.response?.status === 0) return "No se pudo conectar con el servidor.";
  return e?.message || fallback;
}

export type PageKey = "dashboard" | "search" | "reincidences" | "blocks" | "update";

export type AuthUser = {
  id: string;
  /** Correo con el que inicia sesión. */
  username: string;
  full_name: string;
  role: "admin" | "user";
  permissions: PageKey[];
  is_active: boolean;
  must_change_password: boolean;
  created_at: string;
  last_login: string | null;
};

export type SyncStatus = {
  last_run_at: string | null;
  last_status: string | null;
  last_processed: number;
  last_error: string | null;
  requested_at: string | null;
  requested_days: number;
  connector_online: boolean;
  connector_seen_at: string | null;
  pending: boolean;
};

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
  /** Conteos reales por día (label YYYY-MM-DD) */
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
