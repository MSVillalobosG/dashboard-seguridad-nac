import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, AuthUser, getToken, PageKey, setToken, TokenResp } from "./api";

export const PAGE_PATH: Record<PageKey, string> = {
  dashboard: "/dashboard",
  search: "/search",
  reincidences: "/reincidences",
  blocks: "/blocks",
  update: "/update",
};

export const PAGE_LABEL: Record<PageKey, string> = {
  dashboard: "Dashboard",
  search: "Buscador",
  reincidences: "Reincidencias",
  blocks: "Bloqueos",
  update: "Actualizar",
};

export const ALL_PAGES: PageKey[] = ["dashboard", "search", "reincidences", "blocks", "update"];

type AuthCtx = {
  user: AuthUser | null;
  loading: boolean;
  isAdmin: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  /** Guarda una sesión nueva (p. ej. tras cambiar la contraseña). */
  setSession: (token: string, user: AuthUser) => void;
  can: (page: PageKey) => boolean;
};

const Ctx = createContext<AuthCtx | null>(null);

/** Primera ruta a la que el usuario tiene acceso. */
export function homePath(user: AuthUser | null): string {
  if (!user) return "/";
  const first = ALL_PAGES.find((p) => user.permissions.includes(p));
  if (first) return PAGE_PATH[first];
  return user.role === "admin" ? "/users" : "/no-access";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(() => !!getToken());

  useEffect(() => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    let alive = true;
    api
      .get<AuthUser>("/api/auth/me")
      .then((r) => alive && setUser(r.data))
      .catch(() => {
        setToken(null);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  // Sesión vencida o revocada (la API respondió 401).
  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener("nac:unauthorized", onUnauthorized);
    return () => window.removeEventListener("nac:unauthorized", onUnauthorized);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const r = await api.post<TokenResp>("/api/auth/login", { username, password });
    setToken(r.data.access_token);
    setUser(r.data.user);
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  const setSession = useCallback((token: string, u: AuthUser) => {
    setToken(token);
    setUser(u);
  }, []);

  const value = useMemo<AuthCtx>(
    () => ({
      user,
      loading,
      isAdmin: user?.role === "admin",
      login,
      logout,
      setSession,
      can: (page) => !!user && user.permissions.includes(page),
    }),
    [user, loading, login, logout, setSession],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth debe usarse dentro de <AuthProvider>");
  return v;
}
