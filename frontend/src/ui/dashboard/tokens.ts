/** Tokens visuales y utilidades compartidas por los componentes del Dashboard. */

export const C = {
  navy: "#0A1A3A",
  navy2: "#0F2A5C",
  blue: "#2F6BFF",
  blueSoft: "#DCE8FF",
  bg: "#EDF1F8",
  card: "#FFFFFF",
  line: "#D9E0EC",
  ink: "#0E1A33",
  mute: "#5B6B85",
  green: "#16A34A",
  greenSoft: "#DCFCE7",
  red: "#DC2626",
  redSoft: "#FEE2E2",
  orange: "#F59E0B",
  orangeSoft: "#FEF3C7",
  cyan: "#22B8CF",
};

export const CARD_SX = {
  bgcolor: C.card,
  border: `1px solid ${C.line}`,
  borderRadius: "12px",
  boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
} as const;

/** Carpeta del backend -> etiqueta y color de severidad. */
export const SEVERITY: Record<string, { label: string; color: string; bg: string }> = {
  CRITICA: { label: "Crítica", color: "#B91C1C", bg: "#FEE2E2" },
  ALTA: { label: "Alta", color: "#C2410C", bg: "#FFEDD5" },
  MODERADA: { label: "Moderada", color: "#A16207", bg: "#FEF3C7" },
  BAJA: { label: "Baja", color: "#15803D", bg: "#DCFCE7" },
  "EVENTO DE BLOQUEO": { label: "Bloqueo", color: "#1D4ED8", bg: "#DBEAFE" },
  "CONFIRMACION DE CUMPLIMIENTO": { label: "Confirmación", color: "#0F766E", bg: "#CCFBF1" },
};

export const n = (v: number | null | undefined): string => (v ?? 0).toLocaleString("es-CO");

export function fmtAge(min: number): string {
  if (min < 60) return `${min} min`;
  if (min < 1440) return `${Math.floor(min / 60)} h ${min % 60} min`;
  return `${Math.floor(min / 1440)} d ${Math.floor((min % 1440) / 60)} h`;
}

export function searchUrl(p: Record<string, string>): string {
  return `/search?${new URLSearchParams(p).toString()}`;
}

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** "2026-11-05" -> "05 nov" */
export function shortDay(iso: string): string {
  const m = Number(iso.slice(5, 7));
  return `${iso.slice(8, 10)} ${MONTHS[m - 1] ?? ""}`;
}

/** Fecha local legible para rangos: "29 oct" / "05 nov 2026". */
export function fmtRangeDate(d: Date, withYear = false): string {
  return `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]}${withYear ? ` ${d.getFullYear()}` : ""}`;
}

/** Variación porcentual real entre dos periodos; null si el periodo previo no tiene datos. */
export function trendPct(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / previous) * 100;
}

/** Extrae la primera IPv4 de un texto (p. ej. del asunto de una alerta). */
export function extractIp(text: string): string {
  return text.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/)?.[0] ?? "";
}

export function downloadCsv(filename: string, header: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
