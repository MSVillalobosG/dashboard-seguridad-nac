import { useEffect, useRef, useState } from "react";
import { rpc } from "./api";

/**
 * Un único sondeo liviano (api_health) compartido por toda la app.
 * Devuelve el estado de conexión y `version` (último id de alertas). Las páginas
 * solo vuelven a pedir sus datos cuando `version` cambia, es decir, cuando de verdad
 * llegó algo nuevo.
 */
export type Health = {
  state: "checking" | "up" | "down";
  lastOk: Date | null;
  version: number;
  /** El conector de Outlook avisó hace menos de 3 minutos. null = aún no se sabe. */
  connectorOnline: boolean | null;
  /** Última vez que el conector subió datos nuevos. */
  lastSync: Date | null;
};

const POLL_MS = 20_000;
let health: Health = { state: "checking", lastOk: null, version: 0, connectorOnline: null, lastSync: null };
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

async function tick() {
  try {
    const r = await rpc<{ data_version?: number; connector_online?: boolean; last_sync?: string | null }>("api_health");
    health = {
      state: "up",
      lastOk: new Date(),
      version: Number(r?.data_version ?? 0),
      connectorOnline: !!r?.connector_online,
      lastSync: r?.last_sync ? new Date(r.last_sync) : null,
    };
  } catch {
    health = { ...health, state: "down" };
  }
  subs.forEach((f) => f());
}

export function useHealth(): Health {
  const [h, setH] = useState<Health>(health);
  useEffect(() => {
    const f = () => setH(health);
    subs.add(f);
    if (!timer) {
      void tick();
      timer = setInterval(() => void tick(), POLL_MS);
    }
    f();
    return () => {
      subs.delete(f);
      if (!subs.size && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }, []);
  return h;
}

/** Ejecuta `cb` solo cuando llegaron datos nuevos (no en la primera lectura). */
export function useOnNewData(cb: () => void): void {
  const h = useHealth();
  const prev = useRef<number | null>(null);
  const cbRef = useRef(cb);
  cbRef.current = cb;
  useEffect(() => {
    if (h.state !== "up") return;
    if (prev.current !== null && prev.current !== h.version) cbRef.current();
    prev.current = h.version;
  }, [h.version, h.state]);
}
