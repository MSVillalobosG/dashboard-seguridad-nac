import { useState } from "react";
import {
  Box,
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Menu,
  MenuItem,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  Tooltip,
  Typography,
} from "@mui/material";
import LayersIcon from "@mui/icons-material/Layers";
import VisibilityIcon from "@mui/icons-material/Visibility";
import EditIcon from "@mui/icons-material/Edit";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import NotificationsNoneIcon from "@mui/icons-material/NotificationsNone";
import PeopleIcon from "@mui/icons-material/People";
import ListAltIcon from "@mui/icons-material/ListAlt";
import RestoreIcon from "@mui/icons-material/Restore";
import { useNavigate } from "react-router-dom";
import { C, CARD_SX, SEVERITY, n } from "./tokens";

export type TaskTab = "alerts" | "hosts" | "pending";

export type TaskItem = {
  key: string;
  label: string;
  sub?: string;
  ip: string;
  count: number;
  severity?: string | null;
  /** Ruta del buscador (acción editar / ver en buscador). */
  url: string;
  /** Campos reales disponibles para el diálogo de detalle. */
  detail: [string, string][];
};

type Triage = { done: string[]; hidden: string[] };
const TRIAGE_KEY = "nac.dashboard.triage.v1"; // misma clave que la versión anterior: no se pierde lo ya marcado

function loadTriage(): Triage {
  try {
    const raw = localStorage.getItem(TRIAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return { done: Array.isArray(p.done) ? p.done : [], hidden: Array.isArray(p.hidden) ? p.hidden : [] };
    }
  } catch {
    /* localStorage no disponible */
  }
  return { done: [], hidden: [] };
}

function saveTriage(t: Triage) {
  try {
    localStorage.setItem(TRIAGE_KEY, JSON.stringify(t));
  } catch {
    /* ignorar */
  }
}

function Chip({ text, color, bg, dot }: { text: string; color: string; bg: string; dot?: boolean }) {
  return (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.75,
        px: 1.25,
        py: 0.25,
        borderRadius: "999px",
        bgcolor: bg,
        color,
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: "nowrap",
      }}
    >
      {dot ? <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: color }} /> : null}
      {text}
    </Box>
  );
}

type Props = {
  tab: TaskTab;
  onTab: (t: TaskTab) => void;
  items: TaskItem[];
  loaded: boolean;
  tabCounts: Partial<Record<TaskTab, number>>;
};

export default function TriageQueue({ tab, onTab, items, loaded, tabCounts }: Props) {
  const nav = useNavigate();
  const [triage, setTriage] = useState<Triage>(loadTriage);
  const [menu, setMenu] = useState<{ el: HTMLElement; item: TaskItem } | null>(null);
  const [detail, setDetail] = useState<TaskItem | null>(null);

  function update(next: Triage) {
    setTriage(next);
    saveTriage(next);
  }
  const isDone = (k: string) => triage.done.includes(k);
  const toggleDone = (k: string) => update({ ...triage, done: isDone(k) ? triage.done.filter((x) => x !== k) : [...triage.done, k] });
  const hide = (k: string) => update({ ...triage, hidden: [...triage.hidden, k] });

  const visible = items.filter((i) => !triage.hidden.includes(i.key));
  const hiddenCount = items.length - visible.length;
  const allDone = visible.length > 0 && visible.every((i) => isDone(i.key));
  const someDone = visible.some((i) => isDone(i.key));

  function toggleAll() {
    const keys = visible.map((i) => i.key);
    update({
      ...triage,
      done: allDone ? triage.done.filter((k) => !keys.includes(k)) : Array.from(new Set([...triage.done, ...keys])),
    });
  }

  const tabLabel = (text: string, t: TaskTab) => (tabCounts[t] != null ? `${text} (${n(tabCounts[t])})` : text);

  return (
    <Card elevation={0} sx={{ ...CARD_SX, height: "100%", overflow: "hidden" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2, pt: 1.75, pb: 1 }}>
        <Box sx={{ width: 40, height: 40, borderRadius: "10px", bgcolor: C.blueSoft, display: "grid", placeItems: "center" }}>
          <LayersIcon sx={{ color: C.blue }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: 18, fontWeight: 700, color: C.ink }}>Cola de triage</Typography>
          <Typography sx={{ fontSize: 13, color: C.mute }}>Gestión y análisis de alertas, hosts y casos pendientes.</Typography>
        </Box>
        {hiddenCount > 0 ? (
          <Button
            size="small"
            startIcon={<RestoreIcon fontSize="small" />}
            onClick={() => update({ ...triage, hidden: triage.hidden.filter((h) => !h.startsWith(`${tab}|`)) })}
            sx={{ fontSize: 12 }}
          >
            Restaurar {hiddenCount} ocultos
          </Button>
        ) : null}
      </Box>

      <Tabs
        value={tab}
        onChange={(_, v) => onTab(v)}
        variant="scrollable"
        scrollButtons="auto"
        TabIndicatorProps={{ style: { display: "none" } }}
        sx={{ px: 1.5, minHeight: 44, "& .MuiTabs-flexContainer": { gap: 1 } }}
      >
        {(
          [
            ["alerts", tabLabel("Alertas", "alerts"), <NotificationsNoneIcon key="a" fontSize="small" />],
            ["hosts", tabLabel("Hosts", "hosts"), <PeopleIcon key="h" fontSize="small" />],
            ["pending", tabLabel("Pendientes", "pending"), <ListAltIcon key="p" fontSize="small" />],
          ] as [TaskTab, string, JSX.Element][]
        ).map(([value, label, icon]) => (
          <Tab
            key={value}
            value={value}
            label={label}
            icon={icon}
            iconPosition="start"
            sx={{
              minHeight: 38,
              py: 0,
              borderRadius: "8px",
              textTransform: "none",
              fontWeight: 600,
              fontSize: 13.5,
              color: C.ink,
              bgcolor: "#F1F4FA",
              "&.Mui-selected": { bgcolor: C.navy2, color: "#fff" },
            }}
          />
        ))}
      </Tabs>

      <TableContainer sx={{ maxHeight: 460, mt: 1 }}>
        <Table size="small" stickyHeader aria-label="cola de triage" sx={{ minWidth: 640, "& td, & th": { px: 1, py: 0.9, fontSize: 13 } }}>
          <TableHead>
            <TableRow>
              <TableCell padding="checkbox" sx={{ bgcolor: "#F1F4FA" }}>
                <Checkbox size="small" checked={allDone} indeterminate={!allDone && someDone} onChange={toggleAll} inputProps={{ "aria-label": "marcar todo como revisado" }} />
              </TableCell>
              {["Alerta", "IP", "Conteo", "Severidad", "Estado", "Acciones"].map((h) => (
                <TableCell key={h} sx={{ fontWeight: 700, color: C.ink, bgcolor: "#F1F4FA", borderBottom: `1px solid ${C.line}` }}>
                  {h}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {visible.map((it) => {
              const done = isDone(it.key);
              const sev = it.severity ? SEVERITY[it.severity] : undefined;
              return (
                <TableRow key={it.key} hover>
                  <TableCell padding="checkbox">
                    <Checkbox size="small" checked={done} onChange={() => toggleDone(it.key)} inputProps={{ "aria-label": "marcar como revisado" }} />
                  </TableCell>
                  <TableCell sx={{ maxWidth: 300, opacity: done ? 0.55 : 1 }}>
                    <Typography sx={{ fontSize: 13, fontWeight: 600, color: C.ink, wordBreak: "break-word", lineHeight: 1.3 }} title={it.label}>
                      {it.label}
                    </Typography>
                    {it.sub ? <Typography sx={{ fontSize: 11.5, color: C.mute }}>{it.sub}</Typography> : null}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>{it.ip || "—"}</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>{n(it.count)}</TableCell>
                  <TableCell>{sev ? <Chip text={sev.label} color={sev.color} bg={sev.bg} dot /> : <span>—</span>}</TableCell>
                  <TableCell>
                    {done ? <Chip text="Revisado" color="#15803D" bg={C.greenSoft} /> : <Chip text="Pendiente" color="#B45309" bg={C.orangeSoft} />}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>
                    <Tooltip title="Ver detalle">
                      <IconButton size="small" aria-label="ver detalle" onClick={() => setDetail(it)}>
                        <VisibilityIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Abrir en el buscador">
                      <IconButton size="small" aria-label="abrir en buscador" onClick={() => nav(it.url)}>
                        <EditIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <IconButton size="small" aria-label="más acciones" onClick={(e) => setMenu({ el: e.currentTarget, item: it })}>
                      <MoreVertIcon fontSize="small" />
                    </IconButton>
                  </TableCell>
                </TableRow>
              );
            })}
            {loaded && visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} sx={{ py: 4, color: C.mute }}>
                  {items.length === 0 ? "Sin datos en esta pestaña para el periodo elegido." : "Todo está oculto en esta pestaña."}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </TableContainer>
      <Typography sx={{ px: 2, py: 1, fontSize: 11.5, color: C.mute, borderTop: `1px solid ${C.line}` }}>
        Estado y ocultos se guardan solo en este navegador; no modifican los datos de Outlook.
      </Typography>

      <Menu anchorEl={menu?.el ?? null} open={!!menu} onClose={() => setMenu(null)}>
        <MenuItem
          onClick={() => {
            if (menu) toggleDone(menu.item.key);
            setMenu(null);
          }}
        >
          {menu && isDone(menu.item.key) ? "Marcar como pendiente" : "Marcar como revisado"}
        </MenuItem>
        <MenuItem
          onClick={() => {
            if (menu) hide(menu.item.key);
            setMenu(null);
          }}
        >
          Ocultar de la lista
        </MenuItem>
      </Menu>

      <Dialog open={!!detail} onClose={() => setDetail(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontSize: 16, fontWeight: 700, wordBreak: "break-word" }}>{detail?.label}</DialogTitle>
        <DialogContent dividers>
          <Box sx={{ display: "grid", gridTemplateColumns: "140px 1fr", rowGap: 1, columnGap: 2 }}>
            {(detail?.detail ?? []).map(([k, v]) => (
              <Box key={k} sx={{ display: "contents" }}>
                <Typography sx={{ fontSize: 13, color: C.mute }}>{k}</Typography>
                <Typography sx={{ fontSize: 13, color: C.ink, wordBreak: "break-word" }}>{v || "—"}</Typography>
              </Box>
            ))}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              const u = detail?.url;
              setDetail(null);
              if (u) nav(u);
            }}
          >
            Abrir en el buscador
          </Button>
          <Button onClick={() => setDetail(null)}>Cerrar</Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}
