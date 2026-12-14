import type { ReactNode } from "react";
import { Box, Card, LinearProgress, Tooltip, Typography } from "@mui/material";
import ArrowDropUpIcon from "@mui/icons-material/ArrowDropUp";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import { C, CARD_SX } from "./tokens";

type Props = {
  icon: ReactNode;
  iconBg: string;
  title: string;
  value: string;
  caption: ReactNode;
  loading?: boolean;
  /** Variación real vs periodo previo (%). `upIsBad` pinta en rojo los aumentos. */
  trend?: { pct: number; label: string; upIsBad?: boolean } | null;
  hint?: string;
  onClick?: () => void;
};

function TrendPill({ pct, label, upIsBad }: { pct: number; label: string; upIsBad?: boolean }) {
  const up = pct >= 0;
  const bad = upIsBad ? up : !up;
  const color = bad ? C.red : C.green;
  const bg = bad ? C.redSoft : C.greenSoft;
  const txt = `${up ? "+" : ""}${pct.toLocaleString("es-CO", { maximumFractionDigits: 1 })}%`;
  return (
    <Box sx={{ textAlign: "right", flexShrink: 0 }}>
      <Box
        sx={{
          display: "inline-flex",
          alignItems: "center",
          bgcolor: bg,
          color,
          borderRadius: "999px",
          pl: 0.25,
          pr: 1,
          fontSize: 12,
          fontWeight: 700,
        }}
      >
        {up ? <ArrowDropUpIcon fontSize="small" /> : <ArrowDropDownIcon fontSize="small" />}
        {txt}
      </Box>
      <Typography sx={{ fontSize: 11, color: C.mute, mt: 0.25 }}>{label}</Typography>
    </Box>
  );
}

export default function KpiCard(props: Props) {
  const card = (
    <Card
      elevation={0}
      onClick={props.onClick}
      role={props.onClick ? "button" : undefined}
      tabIndex={props.onClick ? 0 : undefined}
      onKeyDown={(e) => {
        if (props.onClick && (e.key === "Enter" || e.key === " ")) props.onClick();
      }}
      sx={{
        ...CARD_SX,
        height: "100%",
        cursor: props.onClick ? "pointer" : "default",
        transition: "box-shadow .15s, border-color .15s",
        "&:hover": props.onClick ? { borderColor: "#BFD0F5", boxShadow: "0 4px 14px rgba(37,99,235,.12)" } : undefined,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2, pt: 1.75, pb: 1.25 }}>
        <Box
          sx={{
            width: 52,
            height: 52,
            borderRadius: "12px",
            bgcolor: props.iconBg,
            display: "grid",
            placeItems: "center",
            flexShrink: 0,
            "& svg": { color: "#fff", fontSize: 28 },
          }}
        >
          {props.icon}
        </Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography sx={{ fontSize: 13.5, color: C.ink, fontWeight: 500 }} noWrap>
            {props.title}
          </Typography>
          {props.loading ? (
            <LinearProgress sx={{ mt: 1.5, width: 90 }} />
          ) : (
            <Typography sx={{ fontSize: 30, fontWeight: 700, color: C.ink, lineHeight: 1.15 }}>{props.value}</Typography>
          )}
        </Box>
        {!props.loading && props.trend ? <TrendPill {...props.trend} /> : null}
      </Box>
      <Box sx={{ borderTop: `1px solid ${C.line}`, px: 2, py: 1.1 }}>
        <Typography sx={{ fontSize: 12.5, color: C.mute }}>{props.caption}</Typography>
      </Box>
    </Card>
  );
  return props.hint ? (
    <Tooltip title={props.hint} placement="bottom-start" arrow>
      <Box sx={{ height: "100%" }}>{card}</Box>
    </Tooltip>
  ) : (
    card
  );
}
