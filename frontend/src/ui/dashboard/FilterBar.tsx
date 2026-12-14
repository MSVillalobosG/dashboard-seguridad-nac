import { useState } from "react";
import { Box, Button, ListItemIcon, ListItemText, Menu, MenuItem, Select, Typography } from "@mui/material";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import LayersIcon from "@mui/icons-material/Layers";
import RefreshIcon from "@mui/icons-material/Refresh";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import TableChartIcon from "@mui/icons-material/TableChart";
import { C, fmtRangeDate } from "./tokens";

export const RANGE_OPTIONS = [7, 14, 30] as const;
export type RangeDays = (typeof RANGE_OPTIONS)[number];

export const SEVERITY_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Todas las severidades" },
  { value: "CRITICA", label: "Crítica" },
  { value: "ALTA", label: "Alta" },
  { value: "MODERADA", label: "Moderada" },
  { value: "BAJA", label: "Baja" },
  { value: "EVENTO DE BLOQUEO", label: "Evento de bloqueo" },
];

export function rangeLabel(days: number): string {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - (days - 1));
  return `Últimos ${days} días (${fmtRangeDate(start)} – ${fmtRangeDate(end, true)})`;
}

type Props = {
  range: RangeDays;
  onRange: (r: RangeDays) => void;
  severity: string;
  onSeverity: (s: string) => void;
  onRefresh: () => void;
  loading: boolean;
  exports: { label: string; onClick: () => void }[];
};

const selectSx = {
  bgcolor: "#fff",
  fontSize: 13.5,
  borderRadius: "8px",
  "& .MuiOutlinedInput-notchedOutline": { borderColor: C.line },
  "& .MuiSelect-select": { py: 0.9, display: "flex", alignItems: "center", gap: 1 },
};

export default function FilterBar(props: Props) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1.5, mb: 2.5 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <Typography sx={{ fontSize: 13.5, color: C.ink, fontWeight: 500 }}>Rango de fechas</Typography>
        <Select
          size="small"
          value={props.range}
          onChange={(e) => props.onRange(Number(e.target.value) as RangeDays)}
          sx={{ ...selectSx, minWidth: 300 }}
          startAdornment={<CalendarMonthIcon sx={{ fontSize: 18, color: C.mute, mr: 1 }} />}
          inputProps={{ "aria-label": "rango de fechas" }}
        >
          {RANGE_OPTIONS.map((d) => (
            <MenuItem key={d} value={d}>
              {rangeLabel(d)}
            </MenuItem>
          ))}
        </Select>
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <Typography sx={{ fontSize: 13.5, color: C.ink, fontWeight: 500 }}>Severidad</Typography>
        <Select
          size="small"
          displayEmpty
          value={props.severity}
          onChange={(e) => props.onSeverity(String(e.target.value))}
          sx={{ ...selectSx, minWidth: 220 }}
          startAdornment={<LayersIcon sx={{ fontSize: 18, color: C.mute, mr: 1 }} />}
          inputProps={{ "aria-label": "severidad" }}
        >
          {SEVERITY_OPTIONS.map((o) => (
            <MenuItem key={o.value || "all"} value={o.value}>
              {o.label}
            </MenuItem>
          ))}
        </Select>
      </Box>

      <Box sx={{ flex: 1 }} />

      <Button
        variant="outlined"
        startIcon={<RefreshIcon />}
        onClick={props.onRefresh}
        disabled={props.loading}
        sx={{ bgcolor: "#fff", borderColor: C.line, color: C.ink, borderRadius: "8px", px: 2 }}
      >
        {props.loading ? "Actualizando…" : "Actualizar"}
      </Button>
      <Button
        variant="contained"
        startIcon={<FileDownloadIcon />}
        endIcon={<KeyboardArrowDownIcon />}
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{ bgcolor: C.navy, borderRadius: "8px", px: 2, "&:hover": { bgcolor: C.navy2 } }}
      >
        Exportar
      </Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {props.exports.map((e) => (
          <MenuItem
            key={e.label}
            onClick={() => {
              setAnchor(null);
              e.onClick();
            }}
          >
            <ListItemIcon>
              <TableChartIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={e.label} />
          </MenuItem>
        ))}
      </Menu>
    </Box>
  );
}
