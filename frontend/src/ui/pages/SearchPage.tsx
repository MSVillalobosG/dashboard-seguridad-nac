import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Box,
  Card,
  CardContent,
  Chip,
  IconButton,
  InputAdornment,
  LinearProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  TextField,
  Typography,
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import SearchIcon from "@mui/icons-material/Search";
import ClearIcon from "@mui/icons-material/Clear";
import { api, AlertOut, formatDateTimeCO } from "../api";

type SearchResp = { total: number; items: AlertOut[] };
type Order = "asc" | "desc";

const DEBOUNCE_MS = 350;

const DAY_OPTIONS = [
  { label: "24 h", value: 1 },
  { label: "7 días", value: 7 },
  { label: "30 días", value: 30 },
  { label: "56 días", value: 56 },
];

const FOLDER_OPTIONS: { label: string; value: string; color: string }[] = [
  { label: "Crítica", value: "CRITICA", color: "#dc2626" },
  { label: "Alta", value: "ALTA", color: "#ea580c" },
  { label: "Moderada", value: "MODERADA", color: "#ca8a04" },
  { label: "Baja", value: "BAJA", color: "#2563eb" },
  { label: "Bloqueo", value: "EVENTO DE BLOQUEO", color: "#7c3aed" },
  { label: "Confirmación", value: "CONFIRMACION DE CUMPLIMIENTO", color: "#16a34a" },
];

// `width` en %: la tabla usa layout fijo y ocupa el ancho disponible (sin scroll horizontal).
const COLUMNS: { id: string; label: string; sortable: boolean; width: string }[] = [
  { id: "received_time", label: "Fecha", sortable: true, width: "11%" },
  { id: "hostname", label: "Hostname", sortable: true, width: "11%" },
  { id: "ip", label: "IP", sortable: true, width: "8%" },
  { id: "mac", label: "MAC", sortable: true, width: "9%" },
  { id: "user", label: "Usuario", sortable: true, width: "8%" },
  { id: "os", label: "OS", sortable: true, width: "8%" },
  { id: "nic_vendor", label: "NIC Vendor", sortable: true, width: "9%" },
  { id: "alert", label: "Alerta", sortable: true, width: "17%" },
  { id: "segment", label: "Segmento", sortable: true, width: "8%" },
  { id: "confirmation", label: "Cumplimiento", sortable: false, width: "11%" },
];

/** Detecta qué tipo de dato parece haber escrito el usuario (solo informativo). */
function detectKind(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(t)) return "IP";
  if (/^[0-9a-fA-F]{12}$/.test(t) || /^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/.test(t)) return "MAC";
  if (/^\d{1,3}(\.\d{1,3}){0,2}\.?$/.test(t)) return "IP parcial";
  if (/^[0-9a-fA-F:.-]{4,}$/.test(t) && /[0-9]/.test(t)) return "MAC parcial";
  return "Hostname / usuario / alerta";
}

/** Compatibilidad con enlaces antiguos (?q= ?ip= ?mac= ?hostname= ?user= ?days=). */
function queryFromParams(sp: URLSearchParams): { q: string; days: number | null } | null {
  const raw = sp.get("q") ?? sp.get("mac") ?? sp.get("ip") ?? sp.get("hostname") ?? sp.get("user");
  const d = Number(sp.get("days"));
  const days = Number.isFinite(d) && d > 0 ? d : null;
  if (raw === null && days === null) return null;
  return { q: (raw ?? "").trim(), days };
}

function formatRelativeTime(date: Date, ref: Date): string {
  const diffMin = Math.round((ref.getTime() - date.getTime()) / 60000);
  const diffH = Math.round(diffMin / 60);
  const diffD = Math.round(diffH / 24);
  if (diffMin < 1) return "hace segundos";
  if (diffMin < 60) return `hace ${diffMin} min`;
  if (diffH < 24) return `hace ${diffH} hora${diffH === 1 ? "" : "s"}`;
  return `hace ${diffD} día${diffD === 1 ? "" : "s"}`;
}

export default function SearchPage() {
  const [searchParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [days, setDays] = useState(7);
  const [folder, setFolder] = useState("");
  const [orderBy, setOrderBy] = useState("received_time");
  const [order, setOrder] = useState<Order>("desc");
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);

  const [rows, setRows] = useState<AlertOut[]>([]);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());
  const inputRef = useRef<HTMLInputElement | null>(null);

  const kind = useMemo(() => detectKind(q), [q]);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  // Enlaces con ?q=... desde la barra superior u otras páginas.
  useEffect(() => {
    const f = queryFromParams(searchParams);
    if (!f) return;
    setQ(f.q);
    if (f.days) setDays(f.days);
    setPage(0);
  }, [searchParams]);

  // Búsqueda en vivo: se dispara al escribir (con debounce) o al cambiar cualquier filtro.
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setErr(null);
      setLoading(true);
      try {
        const r = await api.get<SearchResp>("/api/alerts/search", {
          signal: ctrl.signal,
          params: {
            q: q.trim() || undefined,
            folder: folder || undefined,
            days,
            sort_by: orderBy,
            sort_dir: order,
            limit: rowsPerPage,
            offset: page * rowsPerPage,
          },
        });
        setRows(r.data.items);
        setTotal(r.data.total);
        setLoading(false);
      } catch (e: any) {
        if (e?.code === "ERR_CANCELED" || e?.name === "CanceledError") return; // llegó una búsqueda más nueva
        setErr(e?.message ?? "Error buscando");
        setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, days, folder, orderBy, order, page, rowsPerPage]);

  const rowsWithRelative = useMemo(
    () =>
      rows.map((r) => ({
        ...r,
        relative_time: formatRelativeTime(new Date(r.received_time), now),
        confirmation_relative: r.confirmation_time ? formatRelativeTime(new Date(r.confirmation_time), now) : null,
      })),
    [rows, now],
  );

  const confirmedOnPage = useMemo(() => rows.filter((r) => r.has_confirmation).length, [rows]);
  const uniqueHostsOnPage = useMemo(
    () => new Set(rows.map((r) => (r.mac || r.ip || r.hostname || "").toUpperCase()).filter(Boolean)).size,
    [rows],
  );

  function onSort(col: string) {
    if (orderBy === col) setOrder(order === "asc" ? "desc" : "asc");
    else {
      setOrderBy(col);
      setOrder(col === "received_time" ? "desc" : "asc");
    }
    setPage(0);
  }

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>
        Buscador NAC
      </Typography>

      <TextField
        fullWidth
        autoFocus
        inputRef={inputRef}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setPage(0);
        }}
        placeholder="Pega una IP, una MAC (con o sin : -), un hostname, un usuario o texto de la alerta…"
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon />
            </InputAdornment>
          ),
          endAdornment: (
            <InputAdornment position="end">
              {kind ? <Chip size="small" label={kind} sx={{ mr: 0.5 }} /> : null}
              {q ? (
                <IconButton
                  size="small"
                  aria-label="Limpiar búsqueda"
                  onClick={() => {
                    setQ("");
                    setPage(0);
                    inputRef.current?.focus();
                  }}
                >
                  <ClearIcon fontSize="small" />
                </IconButton>
              ) : null}
            </InputAdornment>
          ),
        }}
      />

      <Box sx={{ display: "flex", gap: 3, flexWrap: "wrap", mt: 2, alignItems: "center" }}>
        <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, textTransform: "uppercase" }}>
            Periodo
          </Typography>
          {DAY_OPTIONS.map((d) => (
            <Chip
              key={d.value}
              label={d.label}
              clickable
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
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, textTransform: "uppercase" }}>
            Carpeta
          </Typography>
          <Chip
            label="Todas"
            clickable
            color={folder === "" ? "primary" : "default"}
            variant={folder === "" ? "filled" : "outlined"}
            onClick={() => {
              setFolder("");
              setPage(0);
            }}
          />
          {FOLDER_OPTIONS.map((f) => {
            const active = folder === f.value;
            return (
              <Chip
                key={f.value}
                label={f.label}
                clickable
                variant={active ? "filled" : "outlined"}
                onClick={() => {
                  setFolder(active ? "" : f.value);
                  setPage(0);
                }}
                sx={
                  active
                    ? { bgcolor: f.color, color: "#fff", "&:hover": { bgcolor: f.color } }
                    : { borderColor: f.color, color: f.color }
                }
              />
            );
          })}
        </Box>
      </Box>

      <Box sx={{ height: 4, mt: 2 }}>{loading ? <LinearProgress /> : null}</Box>
      {err ? (
        <Typography color="error" sx={{ mt: 1 }}>
          {err}
        </Typography>
      ) : null}

      <Card sx={{ mt: 1 }}>
        <CardContent>
          <Typography variant="overline" color="text.secondary">
            Resultados ({total}) · en esta página: {uniqueHostsOnPage} equipos, {confirmedOnPage} con cumplimiento
          </Typography>
          <TableContainer sx={{ mt: 1, borderRadius: 2, border: "1px solid rgba(15,23,42,0.08)" }}>
            <Table
              stickyHeader
              size="small"
              aria-label="resultados buscador nac"
              sx={{
                width: "100%",
                tableLayout: "fixed",
                "& th, & td": { px: 0.75, py: 0.75, fontSize: 12, overflowWrap: "anywhere", verticalAlign: "top" },
              }}
            >
              <TableHead>
                <TableRow>
                  {COLUMNS.map((c) => (
                    <TableCell
                      key={c.id}
                      sortDirection={orderBy === c.id ? order : false}
                      sx={{
                        width: c.width,
                        fontSize: 11,
                        fontWeight: 700,
                        letterSpacing: 0.4,
                        textTransform: "uppercase",
                        color: "text.secondary",
                        textAlign: c.id === "confirmation" ? "center" : "left",
                      }}
                    >
                      {c.sortable ? (
                        <TableSortLabel
                          active={orderBy === c.id}
                          direction={orderBy === c.id ? order : "asc"}
                          onClick={() => onSort(c.id)}
                        >
                          {c.label}
                        </TableSortLabel>
                      ) : (
                        c.label
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {rowsWithRelative.map((r) => (
                  <TableRow key={r.id} hover sx={{ "&:nth-of-type(odd)": { bgcolor: "rgba(15,23,42,0.02)" } }}>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 12 }}>
                        {formatDateTimeCO(r.received_time)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {r.relative_time}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>{r.hostname || "-"}</TableCell>
                    <TableCell>{r.ip || "-"}</TableCell>
                    <TableCell sx={{ fontVariantNumeric: "tabular-nums", letterSpacing: 0.2 }}>
                      {r.mac || "-"}
                    </TableCell>
                    <TableCell>{r.user || "-"}</TableCell>
                    <TableCell>{r.os || "-"}</TableCell>
                    <TableCell>
                      <Typography variant="body2" sx={{ lineHeight: 1.25, wordBreak: "break-word" }}>
                        {r.nic_vendor || "-"}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" sx={{ lineHeight: 1.25, wordBreak: "break-word" }}>
                        {r.alert || "-"}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" sx={{ lineHeight: 1.25, wordBreak: "break-word" }}>
                        {r.segment || "-"}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ verticalAlign: "middle !important", textAlign: "center !important" }}>
                      {r.folder === "CONFIRMACION DE CUMPLIMIENTO" ? (
                        // Este correo ES la confirmación: no se marca como cumple, se identifica como tal.
                        <Box sx={{ display: "inline-block", px: 1, py: 0.4, borderRadius: "8px", border: "1px solid #99F6E4", bgcolor: "#F0FDFA", color: "#0F766E" }}>
                          <Typography variant="caption" sx={{ fontWeight: 700, color: "inherit", fontSize: 12 }}>
                            Confirmación
                          </Typography>
                        </Box>
                      ) : r.has_confirmation && r.confirmation_time ? (
                        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 0.25, px: 1, py: 0.5, borderRadius: "8px", border: "1px solid #86EFAC", bgcolor: "#ECFDF3", color: "#15803D" }}>
                          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                            <CheckCircleIcon sx={{ fontSize: 16 }} />
                            <Typography variant="caption" sx={{ fontWeight: 700, color: "inherit", fontSize: 12 }}>
                              Cumple
                            </Typography>
                          </Box>
                          <Typography variant="caption" sx={{ color: "#4B6B57", fontSize: 10.5, lineHeight: 1.2 }}>
                            {formatDateTimeCO(r.confirmation_time)}
                          </Typography>
                        </Box>
                      ) : (
                        <Chip label="Pendiente" size="small" variant="outlined" />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && !loading ? (
                  <TableRow>
                    <TableCell colSpan={COLUMNS.length} sx={{ py: 4, color: "text.secondary" }}>
                      Sin resultados con estos filtros (o aún no importaste datos).
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={total}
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
