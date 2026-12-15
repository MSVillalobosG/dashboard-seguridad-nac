import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AuthUser, fetchMe, hasSession, PageKey, rpc, signIn, signOut } from "./api";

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
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  /** Vuelve a leer el perfil (p. ej. tras cambiar la contraseña). */
  reload: () => Promise<void>;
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
  const [loading, setLoading] = useState<boolean>(() => hasSession());

  useEffect(() => {
    if (!hasSession()) {
      setLoading(false);
      return;
    }
    let alive = true;
    fetchMe()
      .then((u) => alive && setUser(u))
      .catch(() => {
        void signOut();
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  // Sesión vencida o revocada.
  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener("nac:unauthorized", onUnauthorized);
    return () => window.removeEventListener("nac:unauthorized", onUnauthorized);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    await signIn(email, password);
    try {
      const u = await fetchMe();
      setUser(u);
      void rpc("api_touch_login").catch(() => {});
    } catch (e) {
      await signOut(); // cuenta inactiva / sin perfil / del conector
      throw e;
    }
  }, []);

  const logout = useCallback(() => {
    void signOut();
    setUser(null);
  }, []);

  const reload = useCallback(async () => {
    setUser(await fetchMe());
  }, []);

  const value = useMemo<AuthCtx>(
    () => ({
      user,
      loading,
      isAdmin: user?.role === "admin",
      login,
      logout,
      reload,
      can: (page) => !!user && user.permissions.includes(page),
    }),
    [user, loading, login, logout, reload],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth debe usarse dentro de <AuthProvider>");
  return v;
}
