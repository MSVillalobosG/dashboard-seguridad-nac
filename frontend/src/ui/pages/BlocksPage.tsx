import { useCallback, useEffect, useMemo, useState } from "react";
import { useOnNewData } from "../health";
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import { api, AlertOut, formatDateTimeCO } from "../api";

type Cumple = "all" | "yes" | "no";

// `width` en %: tabla de layout fijo que ocupa el ancho disponible (sin scroll horizontal).
const COLUMNS: { label: string; width: string }[] = [
  { label: "Fecha", width: "10%" },
  { label: "Policy Name", width: "13%" },
  { label: "Hostname", width: "11%" },
  { label: "IP", width: "8%" },
  { label: "MAC", width: "9%" },
  { label: "Segment", width: "7%" },
  { label: "OS", width: "7%" },
  { label: "NIC Vendor", width: "7%" },
  { label: "Gateway", width: "6%" },
  { label: "User", width: "7%" },
  { label: "Reinc.", width: "5%" },
  { label: "Cumplimiento", width: "10%" },
];

export default function BlocksPage() {
  const [rows, setRows] = useState<AlertOut[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());
  const [q, setQ] = useState("");
  const [cumple, setCumple] = useState<Cumple>("all");

  const load = useCallback(() => {
    api
      .get<AlertOut[]>("/api/blocks/today")
      .then((r) => setRows(r.data))
      .catch((e) => setErr(e?.message ?? "Error cargando bloqueos"));
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  // Solo se vuelve a pedir cuando llegaron datos nuevos (bloqueos o confirmaciones).
  useOnNewData(load);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const withRelative = useMemo(
    () =>
      rows.map((r) => ({
        ...r,
        relative_time: formatRelativeTime(new Date(r.received_time), now),
      })),
    [rows, now],
  );

  const filtered = useMemo(() => {
    const qv = q.trim().toLowerCase();

    return withRelative.filter((r) => {
      if (cumple === "yes" && !r.has_confirmation) return false;
      if (cumple === "no" && r.has_confirmation) return false;
      if (!qv) return true;
      const haystack = [
        r.hostname,
        r.ip,
        r.user,
        r.segment,
        r.mac,
        r.alert,
        r.policy_name,
        r.gateway,
        r.os,
        r.nic_vendor,
        r.domain,
        r.received_time,
        r.recurrence != null ? String(r.recurrence) : "",
        r.has_confirmation ? "cumple" : "pendiente",
      ]
        .map((x) => (x || "").toLowerCase())
        .join(" ");
      return haystack.includes(qv);
    });
  }, [withRelative, q, cumple]);

  const cumpleCount = useMemo(() => rows.filter((r) => r.has_confirmation).length, [rows]);

  function formatRelativeTime(date: Date, ref: Date): string {
    const diffMs = ref.getTime() - date.getTime();
    const diffSec = Math.round(diffMs / 1000);
    const diffMin = Math.round(diffSec / 60);
    const diffH = Math.round(diffMin / 60);

    if (diffMin < 1) return "hace segundos";
    if (diffMin < 60) return `hace ${diffMin} min`;
    if (diffH < 24) return `hace ${diffH} hora${diffH === 1 ? "" : "s"}`;

    return date.toLocaleString();
  }

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>
        Bloqueos del día (EVENTO DE BLOQUEO)
      </Typography>
      {err ? (
        <Typography color="error" sx={{ mb: 2 }}>
          {err}
        </Typography>
      ) : null}
      <Card>
        <CardContent>
          <Typography variant="overline" color="text.secondary">
            Eventos de bloqueo de hoy (con reincidencias por IP/Hostname) · {cumpleCount} cumplen, {rows.length - cumpleCount} pendientes
          </Typography>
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
            <Typography variant="subtitle2" sx={{ mb: 1.5, fontWeight: 700, color: "text.secondary", letterSpacing: 0.4 }}>
              Filtros
            </Typography>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems={{ sm: "flex-start" }}>
              <TextField
                size="small"
                fullWidth
                label="Buscar en cualquier campo"
                placeholder="Hostname, IP, usuario, segmento, alerta, policy, MAC…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setQ("");
                }}
                sx={{ flex: 1, minWidth: 0 }}
              />
              <Button
                variant="outlined"
                sx={{
                  height: 40,
                  minWidth: { sm: 160 },
                  px: 2,
                  textTransform: "none",
                  fontWeight: 600,
                  alignSelf: { xs: "stretch", sm: "auto" },
                }}
                onClick={() => {
                  setQ("");
                  setCumple("all");
                }}
              >
                Limpiar
              </Button>
            </Stack>
            <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap", mt: 1.5 }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, textTransform: "uppercase" }}>
                Cumplimiento
              </Typography>
              {(
                [
                  ["all", "Todos"],
                  ["yes", "Cumple"],
                  ["no", "Pendiente"],
                ] as [Cumple, string][]
              ).map(([v, label]) => (
                <Chip
                  key={v}
                  label={label}
                  clickable
                  size="small"
                  color={cumple === v ? "primary" : "default"}
                  variant={cumple === v ? "filled" : "outlined"}
                  onClick={() => setCumple(v)}
                />
              ))}
            </Box>
          </Box>
          <TableContainer
            sx={{
              mt: 1,
              borderRadius: 2,
              border: "1px solid rgba(15,23,42,0.08)",
            }}
          >
            <Table
              stickyHeader
              size="small"
              aria-label="bloqueos del día"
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
                      key={c.label}
                      sx={{
                        width: c.width,
                        fontSize: 11,
                        fontWeight: 700,
                        letterSpacing: 0.4,
                        textTransform: "uppercase",
                        color: "text.secondary",
                        textAlign: c.label === "Cumplimiento" ? "center" : "left",
                      }}
                    >
                      {c.label}
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {filtered.map((r) => (
                  <TableRow
                    key={r.id}
                    hover
                    sx={{
                      "&:nth-of-type(odd)": { bgcolor: "rgba(15,23,42,0.02)" },
                    }}
                  >
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 12 }}>
                        {formatDateTimeCO(r.received_time)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {r.relative_time}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ maxWidth: 220 }}>
                      <Typography
                        variant="body2"
                        sx={{ fontWeight: 600, lineHeight: 1.25, wordBreak: "break-word" }}
                        title={r.policy_name ?? ""}
                      >
                        {r.policy_name ?? "-"}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>{r.hostname || "-"}</TableCell>
                    <TableCell>{r.ip || "-"}</TableCell>
                    <TableCell sx={{ fontVariantNumeric: "tabular-nums", letterSpacing: 0.2 }}>
                      {r.mac || "-"}
                    </TableCell>
                    <TableCell sx={{ maxWidth: 180 }}>
                      <Typography
                        variant="body2"
                        sx={{ lineHeight: 1.25, wordBreak: "break-word" }}
                        title={r.segment || ""}
                      >
                        {r.segment || "-"}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ maxWidth: 120 }}>
                      <Typography variant="body2" sx={{ lineHeight: 1.25, wordBreak: "break-word" }}>
                        {r.os ?? "-"}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ maxWidth: 140 }}>
                      <Typography variant="body2" sx={{ lineHeight: 1.25, wordBreak: "break-word" }}>
                        {r.nic_vendor ?? "-"}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ maxWidth: 120 }}>
                      <Typography variant="body2" sx={{ lineHeight: 1.25, wordBreak: "break-word" }}>
                        {r.gateway ?? "-"}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ maxWidth: 120 }}>
                      <Typography variant="body2" sx={{ lineHeight: 1.25, wordBreak: "break-word" }}>
                        {r.user || "User"}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip
                        label={r.recurrence ?? 1}
                        size="small"
                        color={(r.recurrence ?? 1) >= 5 ? "warning" : "primary"}
                        variant={(r.recurrence ?? 1) >= 5 ? "filled" : "outlined"}
                      />
                    </TableCell>
                    {/* Con confirmación posterior: etiqueta verde suave. Sin confirmación: "Pendiente" neutro. */}
                    <TableCell sx={{ verticalAlign: "middle !important", textAlign: "center !important" }}>
                      {r.has_confirmation ? (
                        <Box
                          sx={{
                            display: "inline-flex",
                            flexDirection: "column",
                            alignItems: "center",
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
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={12} sx={{ py: 4, color: "text.secondary" }}>
                      {rows.length === 0
                        ? "Sin bloqueos hoy o aún no se han importado datos."
                        : "Sin resultados con los filtros actuales."}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>
    </Box>
  );
}
