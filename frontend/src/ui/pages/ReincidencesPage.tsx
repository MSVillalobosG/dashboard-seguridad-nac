import { useEffect, useMemo, useState } from "react";
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  IconButton,
  InputAdornment,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import SearchIcon from "@mui/icons-material/Search";
import ClearIcon from "@mui/icons-material/Clear";
import DownloadIcon from "@mui/icons-material/Download";
import { api, formatDateTimeCO } from "../api";
import { useOnNewData } from "../health";

type Item = {
  hostname: string;
  ip: string;
  user: string;
  mac: string;
  segment: string;
  alert: string;
  alert_count: number;
  assigned_labels?: string | null;
  last_seen: string;
  has_confirmation?: boolean;
  confirmation_time?: string | null;
};
type Resp = { items: Item[] };
type Order = "asc" | "desc";
type Estado = "all" | "pending" | "confirmed";

const DAY_OPTIONS = [
  { label: "24 h", value: 1 },
  { label: "2 días", value: 2 },
  { label: "7 días", value: 7 },
  { label: "30 días", value: 30 },
];
const MIN_OPTIONS = [1, 2, 3, 5];
const TYPES_COLLAPSED = 10;

/**
 * Tipo de alerta = asunto sin la parte variable ("on <IP> <HOSTNAME>").
 * "MOD CCC Alert Agent Topia Installed Not Running on 10.233.220.26 1DSW11MLF4F"
 *   -> "MOD CCC Alert Agent Topia Installed Not Running"
 */
function alertType(alert: string): string {
  let t = (alert || "").replace(/\s+/g, " ").trim();
  if (!t) return "(Sin alerta)";
  t = t.replace(/\s+on\s+\d{1,3}(?:\.\d{1,3}){3}\b.*$/i, "");
  t = t.replace(/\s+\d{1,3}(?:\.\d{1,3}){3}\b.*$/, "");
  return t.trim() || "(Sin alerta)";
}

function formatRelativeTime(date: Date, ref: Date): string {
  const diffMin = Math.round((ref.getTime() - date.getTime()) / 60000);
  const diffH = Math.round(diffMin / 60);
  if (diffMin < 1) return "hace segundos";
  if (diffMin < 60) return `hace ${diffMin} min`;
  if (diffH < 24) return `hace ${diffH} hora${diffH === 1 ? "" : "s"}`;
  return date.toLocaleString();
}

type Tag = { short: string; full: string; fg: string; bg: string; border: string };

/** "Block Antivirus Non Compliant" -> etiqueta corta de color; el texto completo queda en el tooltip. */
function parseDictamen(raw?: string | null): Tag[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((full) => {
      let m = full.match(/^Block\s+(.+?)\s+Non\s+Compliant$/i);
      if (m) return { short: `Bloqueo · ${m[1]}`, full, fg: "#B91C1C", bg: "#FEF2F2", border: "#FCA5A5" };
      m = full.match(/^Not\s+Compliant\s+(.+)$/i);
      if (m) return { short: m[1], full, fg: "#92400E", bg: "#FFFBEB", border: "#FCD34D" };
      return { short: full, full, fg: "#1E40AF", bg: "#EFF6FF", border: "#BFDBFE" };
    });
}

const TAG_SX = {
  display: "inline-block",
  maxWidth: "100%",
  px: 0.75,
  borderRadius: "6px",
  fontSize: 10.5,
  fontWeight: 600,
  lineHeight: "18px",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  boxSizing: "border-box",
} as const;

/** Dictamen compacto: máx. 2 etiquetas visibles + "+N"; todo el detalle al pasar el cursor. */
function DictamenTags({ raw }: { raw?: string | null }) {
  const tags = parseDictamen(raw);
  if (!tags.length) return <Typography variant="body2">-</Typography>;
  const MAX = 2;
  const shown = tags.slice(0, MAX);
  const rest = tags.length - shown.length;
  const all = (
    <Box sx={{ py: 0.25 }}>
      {tags.map((t, i) => (
        <Box key={i} sx={{ fontSize: 12, lineHeight: 1.5 }}>
          • {t.full}
        </Box>
      ))}
    </Box>
  );
  return (
    <Tooltip title={all} placement="left" arrow>
      <Box sx={{ display: "flex", flexDirection: "column", gap: 0.25, alignItems: "flex-start" }}>
        {shown.map((t, i) => (
          <Box key={i} component="span" sx={{ ...TAG_SX, color: t.fg, bgcolor: t.bg, border: `1px solid ${t.border}` }}>
            {t.short}
          </Box>
        ))}
        {rest > 0 ? (
          <Box component="span" sx={{ ...TAG_SX, color: "#475569", bgcolor: "#F1F5F9", border: "1px solid #CBD5E1" }}>
            +{rest} más
          </Box>
        ) : null}
      </Box>
    </Tooltip>
  );
}

function csvCell(v: unknown): string {
  const s = String(v ?? "");
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export default function ReincidencesPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());
  const [reloadKey, setReloadKey] = useState(0);

  const [days, setDays] = useState(2);
  const [q, setQ] = useState("");
  const [estado, setEstado] = useState<Estado>("all");
  const [minCount, setMinCount] = useState(1);
  const [types, setTypes] = useState<Set<string>>(new Set());
  const [showAllTypes, setShowAllTypes] = useState(false);

  const [orderBy, setOrderBy] = useState<"last_seen" | "hostname" | "alert_count" | "type">("last_seen");
  const [order, setOrder] = useState<Order>("desc");
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(50);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setErr(null);
    api
      .get<Resp>("/api/reincidences", { params: { days }, signal: ctrl.signal })
      .then((r) => {
        setItems(r.data.items);
        setLoading(false);
      })
      .catch((e) => {
        if (e?.code === "ERR_CANCELED" || e?.name === "CanceledError") return;
        setErr(e?.message ?? "Error cargando reincidencias");
        setLoading(false);
      });
    return () => ctrl.abort();
  }, [days, reloadKey]);

  // Solo se vuelve a pedir cuando llegaron datos nuevos.
  useOnNewData(() => setReloadKey((k) => k + 1));

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const enriched = useMemo(
    () =>
      items.map((r) => ({
        ...r,
        type: alertType(r.alert),
        relative_time: formatRelativeTime(new Date(r.last_seen), now),
        confirmation_relative: r.confirmation_time ? formatRelativeTime(new Date(r.confirmation_time), now) : null,
      })),
    [items, now],
  );

  // Filtros que no dependen del tipo (sirven también para calcular los contadores de cada tipo).
  const base = useMemo(() => {
    const qv = q.trim().toLowerCase();
    return enriched.filter((r) => {
      if (estado === "pending" && r.has_confirmation) return false;
      if (estado === "confirmed" && !r.has_confirmation) return false;
      if (r.alert_count < minCount) return false;
      if (!qv) return true;
      const haystack = [
        r.hostname,
        r.ip,
        r.user,
        r.segment,
        r.mac,
        r.alert,
        r.assigned_labels,
        r.last_seen,
        r.confirmation_time,
        r.has_confirmation ? "confirmado cumplimiento" : "pendiente",
        String(r.alert_count),
      ]
        .map((x) => (x || "").toLowerCase())
        .join(" ");
      return haystack.includes(qv);
    });
  }, [enriched, q, estado, minCount]);

  const typeCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of base) m.set(r.type, (m.get(r.type) ?? 0) + 1);
    // Los tipos seleccionados siempre se muestran, aunque ahora tengan 0 coincidencias.
    for (const t of types) if (!m.has(t)) m.set(t, 0);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [base, types]);

  const filtered = useMemo(() => {
    const list = types.size ? base.filter((r) => types.has(r.type)) : base;
    const dir = order === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      let c = 0;
      if (orderBy === "last_seen") c = new Date(a.last_seen).getTime() - new Date(b.last_seen).getTime();
      else if (orderBy === "alert_count") c = a.alert_count - b.alert_count;
      else if (orderBy === "hostname") c = (a.hostname || "").localeCompare(b.hostname || "");
      else c = a.type.localeCompare(b.type);
      return c * dir;
    });
  }, [base, types, orderBy, order]);

  const pageRows = useMemo(
    () => filtered.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
    [filtered, page, rowsPerPage],
  );

  const pendingCount = useMemo(() => filtered.filter((r) => !r.has_confirmation).length, [filtered]);
  const visibleTypes = showAllTypes ? typeCounts : typeCounts.slice(0, TYPES_COLLAPSED);
  const hasFilters = !!q || estado !== "all" || minCount > 1 || types.size > 0;

  function toggleType(t: string) {
    setTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
    setPage(0);
  }

  function clearAll() {
    setQ("");
    setEstado("all");
    setMinCount(1);
    setTypes(new Set());
    setPage(0);
  }

  function onSort(col: typeof orderBy) {
    if (orderBy === col) setOrder(order === "asc" ? "desc" : "asc");
    else {
      setOrderBy(col);
      setOrder(col === "hostname" || col === "type" ? "asc" : "desc");
    }
    setPage(0);
  }

  function exportCsv() {
    const header = [
      "Hora de reporte",
      "Hostname",
      "IP",
      "Usuario",
      "MAC",
      "Ubicación",
      "Tipo de alerta",
      "Alerta",
      "Reincidencia",
      "Dictamen",
      "Cumplimiento",
      "Hora cumplimiento",
    ];
    const lines = [header.map(csvCell).join(";")];
    for (const r of filtered) {
      lines.push(
        [
          formatDateTimeCO(r.last_seen),
          r.hostname,
          r.ip,
          r.user,
          r.mac,
          r.segment,
          r.type,
          r.alert,
          r.alert_count,
          r.assigned_labels ?? "",
          r.has_confirmation ? "Confirmado" : "Pendiente",
          r.confirmation_time ? formatDateTimeCO(r.confirmation_time) : "",
        ]
          .map(csvCell)
          .join(";"),
      );
    }
    // BOM para que Excel respete los acentos.
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `reincidencias_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const headCell = {
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: 0.6,
    textTransform: "uppercase" as const,
    color: "text.secondary",
    whiteSpace: "nowrap" as const,
  };
  const labelSx = { fontWeight: 700, textTransform: "uppercase" as const, minWidth: 92 };

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>
        Ranking de reincidencias
      </Typography>
      {err ? (
        <Typography color="error" sx={{ mb: 2 }}>
          {err}
        </Typography>
      ) : null}
      <Card>
        <CardContent>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}>
            <Typography variant="overline" color="text.secondary">
              {filtered.length} equipos · {pendingCount} pendientes de cumplimiento
              {filtered.length !== items.length ? ` (de ${items.length})` : ""}
            </Typography>
            <Button
              size="small"
              variant="outlined"
              startIcon={<DownloadIcon />}
              disabled={filtered.length === 0}
              onClick={exportCsv}
              sx={{ textTransform: "none", fontWeight: 600 }}
            >
              Exportar CSV
            </Button>
          </Box>
          <Divider sx={{ my: 1 }} />

          <Box
            sx={{
              mb: 2,
              p: 2,
              borderRadius: 2,
              bgcolor: "rgba(15,23,42,0.03)",
              border: "1px solid rgba(15,23,42,0.08)",
            }}
          >
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems={{ sm: "flex-start" }}>
              <TextField
                size="small"
                fullWidth
                placeholder="Buscar por hostname, IP, usuario, MAC, ubicación, alerta, dictamen… (Esc para limpiar)"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setQ("");
                }}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" />
                    </InputAdornment>
                  ),
                  endAdornment: q ? (
                    <InputAdornment position="end">
                      <IconButton size="small" aria-label="Limpiar búsqueda" onClick={() => setQ("")}>
                        <ClearIcon fontSize="small" />
                      </IconButton>
                    </InputAdornment>
                  ) : null,
                }}
                sx={{ flex: 1, minWidth: 0 }}
              />
              <Button
                variant="outlined"
                disabled={!hasFilters}
                sx={{ height: 40, minWidth: { sm: 160 }, px: 2, textTransform: "none", fontWeight: 600 }}
                onClick={clearAll}
              >
                Limpiar filtros
              </Button>
            </Stack>

            <Stack spacing={1.25} sx={{ mt: 2 }}>
              <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
                <Typography variant="caption" color="text.secondary" sx={labelSx}>
                  Periodo
                </Typography>
                {DAY_OPTIONS.map((d) => (
                  <Chip
                    key={d.value}
                    label={d.label}
                    clickable
                    size="small"
                    color={days === d.value ? "primary" : "default"}
                    variant={days === d.value ? "filled" : "outlined"}
                    onClick={() => {
                      setDays(d.value);
                      setPage(0);
                    }}
                  />
                ))}
              </Box>

              <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
                <Typography variant="caption" color="text.secondary" sx={labelSx}>
                  Cumplimiento
                </Typography>
                {(
                  [
                    ["all", "Todos"],
                    ["pending", "Pendientes"],
                    ["confirmed", "Con cumplimiento"],
                  ] as [Estado, string][]
                ).map(([v, label]) => (
                  <Chip
                    key={v}
                    label={label}
                    clickable
                    size="small"
                    color={estado === v ? "primary" : "default"}
                    variant={estado === v ? "filled" : "outlined"}
                    onClick={() => {
                      setEstado(v);
                      setPage(0);
                    }}
                  />
                ))}
              </Box>

              <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
                <Typography variant="caption" color="text.secondary" sx={labelSx}>
                  Reincidencia
                </Typography>
                {MIN_OPTIONS.map((n) => (
                  <Chip
                    key={n}
                    label={n === 1 ? "Todas" : `≥ ${n}`}
                    clickable
                    size="small"
                    color={minCount === n ? "primary" : "default"}
                    variant={minCount === n ? "filled" : "outlined"}
                    onClick={() => {
                      setMinCount(n);
                      setPage(0);
                    }}
                  />
                ))}
              </Box>

              <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start", flexWrap: "wrap" }}>
                <Typography variant="caption" color="text.secondary" sx={{ ...labelSx, pt: 0.5 }}>
                  Tipo de alerta
                </Typography>
                <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap", flex: 1, minWidth: 0 }}>
                  {typeCounts.length === 0 ? (
                    <Typography variant="caption" color="text.secondary" sx={{ pt: 0.5 }}>
                      Sin alertas en este periodo.
                    </Typography>
                  ) : null}
                  {visibleTypes.map(([t, n]) => {
                    const active = types.has(t);
                    return (
                      <Chip
                        key={t}
                        size="small"
                        clickable
                        title={t}
                        label={`${t} · ${n}`}
                        color={active ? "primary" : "default"}
                        variant={active ? "filled" : "outlined"}
                        onClick={() => toggleType(t)}
                        sx={{ maxWidth: 420, "& .MuiChip-label": { overflow: "hidden", textOverflow: "ellipsis" } }}
                      />
                    );
                  })}
                  {typeCounts.length > TYPES_COLLAPSED ? (
                    <Button
                      size="small"
                      sx={{ textTransform: "none", minWidth: 0, py: 0 }}
                      onClick={() => setShowAllTypes((v) => !v)}
                    >
                      {showAllTypes ? "Ver menos" : `Ver ${typeCounts.length - TYPES_COLLAPSED} más`}
                    </Button>
                  ) : null}
                </Box>
              </Box>
            </Stack>
          </Box>

          <Box sx={{ height: 4 }}>{loading ? <LinearProgress /> : null}</Box>

          <TableContainer sx={{ mt: 1, borderRadius: 2, border: "1px solid rgba(15,23,42,0.08)" }}>
            <Table stickyHeader size="small" aria-label="ranking reincidencias" sx={{ "& th, & td": { px: 1, py: 0.75, fontSize: 12 } }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={headCell} sortDirection={orderBy === "last_seen" ? order : false}>
                    <TableSortLabel
                      active={orderBy === "last_seen"}
                      direction={orderBy === "last_seen" ? order : "desc"}
                      onClick={() => onSort("last_seen")}
                    >
                      Hora de reporte
                    </TableSortLabel>
                  </TableCell>
                  <TableCell sx={headCell} sortDirection={orderBy === "hostname" ? order : false}>
                    <TableSortLabel
                      active={orderBy === "hostname"}
                      direction={orderBy === "hostname" ? order : "asc"}
                      onClick={() => onSort("hostname")}
                    >
                      Hostname
                    </TableSortLabel>
                  </TableCell>
                  <TableCell sx={headCell}>Dirección IP</TableCell>
                  <TableCell sx={headCell}>Usuario</TableCell>
                  <TableCell sx={headCell}>Dirección MAC</TableCell>
                  <TableCell sx={headCell}>Ubicación</TableCell>
                  <TableCell sx={headCell} sortDirection={orderBy === "type" ? order : false}>
                    <TableSortLabel
                      active={orderBy === "type"}
                      direction={orderBy === "type" ? order : "asc"}
                      onClick={() => onSort("type")}
                    >
                      Alerta
                    </TableSortLabel>
                  </TableCell>
                  <TableCell sx={headCell} sortDirection={orderBy === "alert_count" ? order : false}>
                    <TableSortLabel
                      active={orderBy === "alert_count"}
                      direction={orderBy === "alert_count" ? order : "desc"}
                      onClick={() => onSort("alert_count")}
                    >
                      Reincidencia
                    </TableSortLabel>
                  </TableCell>
                  <TableCell sx={headCell}>Dictamen</TableCell>
                  <TableCell sx={{ ...headCell, textAlign: "center" }}>Cumplimiento</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {pageRows.map((r, idx) => (
                  <TableRow
                    key={`${r.hostname}-${r.mac}-${r.alert}-${idx}`}
                    hover
                    sx={{ "&:nth-of-type(odd)": { bgcolor: "rgba(15,23,42,0.02)" } }}
                  >
                    <TableCell sx={{ whiteSpace: "nowrap" }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {formatDateTimeCO(r.last_seen)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {r.relative_time}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>{r.hostname || "-"}</TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>{r.ip || "-"}</TableCell>
                    <TableCell sx={{ maxWidth: 140 }}>
                      <Typography variant="body2" sx={{ lineHeight: 1.25, wordBreak: "break-word" }}>
                        {r.user || "User"}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ fontVariantNumeric: "tabular-nums", letterSpacing: 0.2 }}>
                      {r.mac || "-"}
                    </TableCell>
                    <TableCell sx={{ maxWidth: 180 }}>
                      <Typography variant="body2" sx={{ lineHeight: 1.25, wordBreak: "break-word" }} title={r.segment || ""}>
                        {r.segment || "-"}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ maxWidth: 520 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: 1.25, wordBreak: "break-word" }}>
                        {r.alert || "-"}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip
                        label={r.alert_count}
                        size="small"
                        color={r.alert_count >= 5 ? "warning" : "primary"}
                        variant={r.alert_count >= 5 ? "filled" : "outlined"}
                      />
                    </TableCell>
                    <TableCell sx={{ width: 230, maxWidth: 230 }}>
                      <DictamenTags raw={r.assigned_labels} />
                    </TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap", verticalAlign: "middle !important", textAlign: "center !important" }}>
                      {r.has_confirmation ? (
                        <Box
                          sx={{
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 0.25,
                            px: 1,
                            py: 0.5,
                            borderRadius: "8px",
                            border: "1px solid #86EFAC",
                            bgcolor: "#ECFDF3",
                            color: "#15803D",
                            width: "100%",
                            boxSizing: "border-box",
                          }}
                        >
                          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                            <CheckCircleIcon sx={{ fontSize: 16 }} />
                            <Typography variant="caption" sx={{ fontWeight: 700, color: "inherit", fontSize: 12 }}>
                              Cumple
                            </Typography>
                          </Box>
                          {r.confirmation_time ? (
                            <Typography variant="caption" sx={{ color: "#4B6B57", fontSize: 10.5, lineHeight: 1.2 }}>
                              {formatDateTimeCO(r.confirmation_time)}
                            </Typography>
                          ) : null}
                        </Box>
                      ) : (
                        <Chip label="Pendiente" size="small" variant="outlined" />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {filtered.length === 0 && !loading ? (
                  <TableRow>
                    <TableCell colSpan={10} sx={{ py: 4, color: "text.secondary" }}>
                      {items.length === 0
                        ? "Sin datos en este periodo (primero ejecuta “Actualizar”)."
                        : "Sin resultados con los filtros actuales."}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={filtered.length}
            page={page}
            onPageChange={(_, p) => setPage(p)}
            rowsPerPage={rowsPerPage}
            onRowsPerPageChange={(e) => {
              setRowsPerPage(Number(e.target.value));
              setPage(0);
            }}
            rowsPerPageOptions={[25, 50, 100, 200]}
            labelRowsPerPage="Filas por página"
            labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count}`}
          />
        </CardContent>
      </Card>
    </Box>
  );
}
