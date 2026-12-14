import { useId, type ReactNode } from "react";
import { Box, Card, LinearProgress, Typography } from "@mui/material";
import AccessTimeIcon from "@mui/icons-material/AccessTime";
import { C, CARD_SX, SEVERITY, n, shortDay } from "./tokens";

type KV = { label: string; count: number; severity?: string | null };

export function ChartPanel(props: { title: string; subtitle: string; footer?: string; loading?: boolean; children: ReactNode }) {
  return (
    <Card elevation={0} sx={{ ...CARD_SX, height: "100%", display: "flex", flexDirection: "column" }}>
      <Box sx={{ px: 2, pt: 1.75 }}>
        <Typography sx={{ fontSize: 18, fontWeight: 700, color: C.ink }}>{props.title}</Typography>
        <Typography sx={{ fontSize: 13, color: C.mute, mt: 0.25 }}>{props.subtitle}</Typography>
      </Box>
      <Box sx={{ flex: 1, px: 1.5, pt: 1, pb: 0.5, minHeight: 200 }}>{props.loading ? <LinearProgress sx={{ m: 2 }} /> : props.children}</Box>
      {props.footer ? (
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, px: 2, pb: 1.5, color: C.mute }}>
          <AccessTimeIcon sx={{ fontSize: 16 }} />
          <Typography sx={{ fontSize: 12 }}>{props.footer}</Typography>
        </Box>
      ) : null}
    </Card>
  );
}

function niceMax(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, v))));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}

/** Línea con área, ejes, puntos y etiqueta del último valor. */
export function LineAreaChart(props: { data: KV[]; color: string; unit: string; dots?: boolean }) {
  const gid = useId().replace(/:/g, "");
  const w = 460;
  const h = 200;
  const padL = 44;
  const padR = 14;
  const padT = 18;
  const padB = 26;
  const data = props.data;
  const max = niceMax(Math.max(1, ...data.map((d) => d.count)));
  const steps = Math.max(1, data.length - 1);
  const x = (i: number) => padL + (i * (w - padL - padR)) / steps;
  const y = (v: number) => padT + (1 - v / max) * (h - padT - padB);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const line = data.map((d, i) => `${i ? "L" : "M"} ${x(i).toFixed(1)} ${y(d.count).toFixed(1)}`).join(" ");
  const area = data.length ? `${line} L ${x(data.length - 1).toFixed(1)} ${y(0)} L ${x(0).toFixed(1)} ${y(0)} Z` : "";
  const last = data[data.length - 1];
  // Con muchos días, mostrar solo algunas etiquetas del eje X.
  const every = Math.ceil(data.length / 8);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" role="img" aria-label={props.unit} style={{ display: "block" }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={props.color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={props.color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={padL} x2={w - padR} y1={y(t)} y2={y(t)} stroke={C.line} />
          <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill={C.mute}>
            {Math.round(t).toLocaleString("es-CO")}
          </text>
        </g>
      ))}
      {area ? <path d={area} fill={`url(#${gid})`} /> : null}
      {line ? <path d={line} fill="none" stroke={props.color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" /> : null}
      {data.map((d, i) => (
        <g key={d.label}>
          <title>{`${shortDay(d.label)}: ${n(d.count)} ${props.unit}`}</title>
          {props.dots !== false ? <circle cx={x(i)} cy={y(d.count)} r={3.5} fill="#fff" stroke={props.color} strokeWidth="2" /> : null}
          {i % every === 0 || i === data.length - 1 ? (
            <text x={x(i)} y={h - 8} textAnchor={i === 0 ? "start" : i === data.length - 1 ? "end" : "middle"} fontSize="11" fill={C.mute}>
              {shortDay(d.label)}
            </text>
          ) : null}
        </g>
      ))}
      {last ? (
        <g>
          <rect
            x={Math.min(x(data.length - 1) - 17, w - padR - 34)}
            y={y(last.count) - 28}
            width={34}
            height={20}
            rx={5}
            fill={props.color}
          />
          <text
            x={Math.min(x(data.length - 1), w - padR - 17)}
            y={y(last.count) - 14}
            textAnchor="middle"
            fontSize="11.5"
            fontWeight="700"
            fill="#fff"
          >
            {n(last.count)}
          </text>
        </g>
      ) : null}
    </svg>
  );
}

const BLUES = ["#2563EB", "#3B82F6", "#60A5FA", "#7FB2FB", "#9CC4FC", "#B5D3FD", "#C9E0FE"];

/** Barras horizontales (top señales). Clic en una fila ejecuta onPick. */
export function TopSignalsChart(props: { rows: KV[]; onPick?: (row: KV) => void }) {
  const max = Math.max(1, ...props.rows.map((r) => r.count));
  if (!props.rows.length) {
    return <Typography sx={{ color: C.mute, fontSize: 13, p: 2 }}>Sin señales en el periodo y severidad elegidos.</Typography>;
  }
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5, py: 0.5 }}>
      {props.rows.map((r, i) => {
        const sev = r.severity ? SEVERITY[r.severity] : undefined;
        return (
          <Box
            key={r.label}
            onClick={props.onPick ? () => props.onPick?.(r) : undefined}
            title={`${r.label}${sev ? ` · ${sev.label}` : ""}`}
            sx={{
              display: "grid",
              gridTemplateColumns: "minmax(90px, 36%) 1fr auto",
              alignItems: "center",
              gap: 1.25,
              px: 1,
              py: 0.7,
              borderRadius: "8px",
              cursor: props.onPick ? "pointer" : "default",
              "&:hover": props.onPick ? { bgcolor: C.bg } : undefined,
            }}
          >
            <Typography noWrap sx={{ fontSize: 12.5, color: C.ink }}>
              {r.label}
            </Typography>
            <Box sx={{ height: 20, bgcolor: "#EEF2FA", borderRadius: "4px", overflow: "hidden" }}>
              <Box sx={{ height: "100%", width: `${Math.max(2, (r.count / max) * 100)}%`, bgcolor: BLUES[Math.min(i, BLUES.length - 1)] }} />
            </Box>
            <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: C.ink, minWidth: 44, textAlign: "right" }}>{n(r.count)}</Typography>
          </Box>
        );
      })}
    </Box>
  );
}
