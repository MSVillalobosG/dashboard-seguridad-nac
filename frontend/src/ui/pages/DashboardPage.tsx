import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Card, Typography } from "@mui/material";
import StorageIcon from "@mui/icons-material/Storage";
import TrendingUpIcon from "@mui/icons-material/TrendingUp";
import BugReportIcon from "@mui/icons-material/BugReport";
import PeopleIcon from "@mui/icons-material/People";
import { useNavigate } from "react-router-dom";
import { api, Dashboard, OpsDashboard, formatDateTimeCO } from "../api";
import { useOnNewData } from "../health";
import KpiCard from "../dashboard/KpiCard";
import { ChartPanel, LineAreaChart, TopSignalsChart } from "../dashboard/Charts";
import FilterBar, { RangeDays, SEVERITY_OPTIONS } from "../dashboard/FilterBar";
import TriageQueue, { TaskItem, TaskTab } from "../dashboard/TriageQueue";
import LatestBlocks from "../dashboard/LatestBlocks";
import { C, downloadCsv, extractIp, fmtAge, n, searchUrl, trendPct } from "../dashboard/tokens";

const sum = (xs: { count: number }[]) => xs.reduce((a, x) => a + x.count, 0);

export default function DashboardPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [ops, setOps] = useState<OpsDashboard | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [range, setRange] = useState<RangeDays>(7);
  const [severity, setSeverity] = useState("");
  const [tab, setTab] = useState<TaskTab>("alerts");
  const nav = useNavigate();
  const triageRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    const [d, o] = await Promise.allSettled([
      // Se piden 2×range días de serie para poder comparar contra el periodo previo (datos reales).
      api.get<Dashboard>("/api/dashboard", {
        params: { days: range * 2, top_days: range, severity: severity || undefined },
      }),
      api.get<OpsDashboard>("/api/dashboard/ops", { params: { days: range, pending_hours: 48, limit: 500 } }),
    ]);
    if (d.status === "fulfilled") {
      setData(d.value.data);
      setUpdatedAt(new Date());
    } else {
      setErr(`No se pudo cargar el dashboard: ${(d.reason as Error)?.message ?? "error"}`);
    }
    if (o.status === "fulfilled") setOps(o.value.data);
    setLoading(false);
  }, [range, severity]);

  useEffect(() => {
    void load();
  }, [load]);
  // Se refresca solo cuando llegaron datos nuevos; el botón "Actualizar" sigue disponible.
  useOnNewData(() => void load());

  /* ---------------- derivados (todo sale de las respuestas reales) ---------------- */
  const alertsAll = data?.alerts_by_day ?? [];
  const blocksAll = data?.blocks_by_day ?? [];
  const alertsNow = alertsAll.slice(-range);
  const alertsPrev = alertsAll.slice(0, Math.max(0, alertsAll.length - range));
  const blocksNow = blocksAll.slice(-range);
  const blocksPrev = blocksAll.slice(0, Math.max(0, blocksAll.length - range));

  const alertsTrend = severity ? null : trendPct(sum(alertsNow), sum(alertsPrev));
  const blocksTrend = trendPct(sum(blocksNow), sum(blocksPrev));
  const trendLabel = `vs. ${range} días previos`;

  const total = data?.total_alerts ?? 0;
  const blocksTotal = (data?.severity_breakdown ?? []).find((x) => x.label === "EVENTO DE BLOQUEO")?.count ?? 0;
  const k = ops?.kpis;
  const pendingHosts = ops?.pending_blocks ?? [];
  const confirmPct = k ? Math.round(k.confirm_rate_window * 1000) / 10 : null;
  const sevName = SEVERITY_OPTIONS.find((o) => o.value === severity)?.label ?? "";
  const updatedText = updatedAt ? `Actualizado ${formatDateTimeCO(updatedAt)}` : "Cargando…";

  const items: Record<TaskTab, TaskItem[]> = useMemo(() => {
    const alerts = (data?.top_alerts ?? []).slice(0, 15).map<TaskItem>((a) => ({
      key: `alerts|${a.label}`,
      label: a.label,
      ip: extractIp(a.label),
      count: a.count,
      severity: a.severity,
      url: searchUrl({ q: a.label, days: String(range) }),
      detail: [
        ["Asunto", a.label],
        ["Ocurrencias", `${n(a.count)} en los últimos ${range} días`],
        ["Carpeta / severidad", a.severity ?? ""],
        ["IP en el asunto", extractIp(a.label)],
      ],
    }));
    const hosts = (data?.top_reincidences ?? []).slice(0, 15).map<TaskItem>((h) => ({
      key: `hosts|${h.label}`,
      label: h.label,
      sub: "alertas históricas del host",
      ip: "",
      count: h.count,
      url: searchUrl({ hostname: h.label, days: "56" }),
      detail: [
        ["Hostname", h.label],
        ["Alertas", `${n(h.count)} (histórico completo)`],
      ],
    }));
    const pending = pendingHosts.slice(0, 50).map<TaskItem>((p) => {
      const name = p.hostname && p.hostname.toUpperCase() !== "IRRESOLVABLE" ? p.hostname : p.ip || p.mac;
      return {
        key: `pending|${p.mac || p.ip || p.hostname}`,
        label: name,
        sub: `${p.segment || "sin segmento"} · hace ${fmtAge(p.age_minutes)}`,
        ip: p.ip,
        count: p.recurrence,
        severity: "EVENTO DE BLOQUEO",
        url: p.mac ? searchUrl({ mac: p.mac, days: "7" }) : searchUrl({ ip: p.ip, days: "7" }),
        detail: [
          ["Hostname", p.hostname],
          ["IP", p.ip],
          ["MAC", p.mac],
          ["Segmento", p.segment],
          ["Sistema operativo", p.os],
          ["Fabricante NIC", p.nic_vendor],
          ["Política", p.policy_name ?? ""],
          ["Gateway", p.gateway ?? ""],
          ["Último evento", formatDateTimeCO(p.received_time)],
          ["Antigüedad", fmtAge(p.age_minutes)],
          ["Eventos de bloqueo", n(p.recurrence)],
        ],
      };
    });
    return { alerts, hosts, pending };
  }, [data, pendingHosts, range]);

  function goPending() {
    setTab("pending");
    triageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* --------------------------------- exportar --------------------------------- */
  const stamp = new Date().toISOString().slice(0, 10);
  const exports = [
    {
      label: "Cola de triage (pestaña actual) — CSV",
      onClick: () =>
        downloadCsv(
          `nac_triage_${tab}_${stamp}.csv`,
          ["Alerta", "IP", "Conteo", "Severidad"],
          items[tab].map((i) => [i.label, i.ip, i.count, i.severity ?? ""]),
        ),
    },
    {
      label: "Alertas y bloqueos por día — CSV",
      onClick: () =>
        downloadCsv(
          `nac_series_${stamp}.csv`,
          ["Fecha", "Alertas", "Bloqueos"],
          alertsNow.map((a, i) => [a.label, a.count, blocksNow[i]?.count ?? 0]),
        ),
    },
    {
      label: "Últimos bloqueos — CSV",
      onClick: () =>
        downloadCsv(
          `nac_ultimos_bloqueos_${stamp}.csv`,
          ["Fecha", "IP", "Hostname", "MAC", "Segmento", "SO", "Fabricante NIC"],
          (data?.latest_blocks ?? []).map((b) => [b.received_time, b.ip, b.hostname, b.mac, b.segment, b.os ?? "", b.nic_vendor ?? ""]),
        ),
    },
  ];

  const grid = (cols: object) => ({ display: "grid", gap: 2, ...cols });

  return (
    <Box sx={{ pb: 2 }}>
      <FilterBar
        range={range}
        onRange={setRange}
        severity={severity}
        onSeverity={setSeverity}
        onRefresh={() => void load()}
        loading={loading}
        exports={exports}
      />

      {err ? (
        <Card elevation={0} sx={{ mb: 2, p: 1.5, border: `1px solid ${C.red}`, bgcolor: C.redSoft }}>
          <Typography sx={{ color: C.red, fontSize: 13 }}>{err}</Typography>
        </Card>
      ) : null}

      <Box sx={grid({ gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", xl: "repeat(4, 1fr)" } })}>
        <KpiCard
          icon={<StorageIcon />}
          iconBg="#F59E0B"
          title="Total alertas"
          value={n(total)}
          loading={!data}
          trend={alertsTrend == null ? null : { pct: alertsTrend, label: trendLabel, upIsBad: true }}
          caption="Registros en base local (importación Outlook)"
          hint="La variación compara las alertas del periodo contra el periodo previo de igual duración."
        />
        <KpiCard
          icon={<TrendingUpIcon />}
          iconBg={C.navy2}
          title="Bloqueos (carpeta)"
          value={n(blocksTotal)}
          loading={!data}
          trend={blocksTrend == null ? null : { pct: blocksTrend, label: trendLabel, upIsBad: true }}
          caption={`Evento de bloqueo · ${n(Math.max(0, total - blocksTotal))} otras alertas`}
          hint="Clic para abrir la pestaña Bloqueos (bloqueos de hoy)."
          onClick={() => nav("/blocks")}
        />
        <KpiCard
          icon={<BugReportIcon />}
          iconBg="#EF4444"
          title="Backlog sin confirmar"
          value={n(k?.backlog_pending)}
          loading={!ops}
          caption={
            k
              ? `Ventana ${k.pending_hours} h · tasa confirmación ${confirmPct ?? 0}% · ${n(pendingHosts.length)} equipos`
              : "Panel operativo no disponible"
          }
          hint="Eventos de bloqueo sin confirmación de cumplimiento posterior. Clic para ver los equipos pendientes."
          onClick={goPending}
        />
        <KpiCard
          icon={<PeopleIcon />}
          iconBg={C.cyan}
          title="Hosts con reincidencia"
          value={n(data?.hosts_with_reincidence)}
          loading={!data}
          caption="Hostnames con ≥2 alertas (histórico completo)"
          hint="La pestaña Reincidencias solo muestra los últimos 2 días. Clic para abrirla."
          onClick={() => nav("/reincidences")}
        />
      </Box>

      <Box sx={{ ...grid({ gridTemplateColumns: { xs: "1fr", md: "1fr 1fr", xl: "repeat(3, 1fr)" } }), mt: 2 }}>
        <ChartPanel
          title="Volumen de alertas"
          subtitle={`${n(sum(alertsNow))} alertas${sevName && severity ? ` (${sevName})` : ""} en los últimos ${range} días (por día calendario)`}
          footer={updatedText}
          loading={!data}
        >
          <LineAreaChart data={alertsNow} color={C.green} unit="alertas" />
        </ChartPanel>
        <ChartPanel
          title="Top señales NAC"
          subtitle={`Conteos reales agrupados por asunto, últimos ${range} días (top ${Math.min(7, data?.top_alerts?.length ?? 0)})`}
          footer="Clic en una fila para abrirla en el buscador"
          loading={!data}
        >
          <TopSignalsChart
            rows={(data?.top_alerts ?? []).slice(0, 7)}
            onPick={(r) => nav(searchUrl({ q: r.label, days: String(range) }))}
          />
        </ChartPanel>
        <ChartPanel
          title="Bloqueos por día"
          subtitle={`${n(sum(blocksNow))} eventos EVENTO DE BLOQUEO en ${range} días`}
          footer={updatedText}
          loading={!data}
        >
          <LineAreaChart data={blocksNow} color={C.blue} unit="bloqueos" />
        </ChartPanel>
      </Box>

      <Box
        ref={triageRef}
        sx={{ ...grid({ gridTemplateColumns: { xs: "minmax(0,1fr)", xl: "minmax(0,1.3fr) minmax(0,1fr)" } }), mt: 2, scrollMarginTop: 16 }}
      >
        <TriageQueue
          tab={tab}
          onTab={setTab}
          items={items[tab]}
          loaded={tab === "pending" ? !!ops : !!data}
          tabCounts={{ hosts: data?.hosts_with_reincidence, pending: ops ? pendingHosts.length : undefined }}
        />
        <LatestBlocks rows={data?.latest_blocks ?? []} loaded={!!data} />
      </Box>
    </Box>
  );
}
