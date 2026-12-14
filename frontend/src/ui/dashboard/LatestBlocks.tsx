import { Box, Card, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import ShieldIcon from "@mui/icons-material/Shield";
import DesktopWindowsIcon from "@mui/icons-material/DesktopWindows";
import AppleIcon from "@mui/icons-material/Apple";
import ComputerIcon from "@mui/icons-material/Computer";
import { useNavigate } from "react-router-dom";
import type { AlertOut } from "../api";
import { C, CARD_SX, searchUrl } from "./tokens";

function OsCell({ os }: { os?: string | null }) {
  const v = (os ?? "").trim();
  const low = v.toLowerCase();
  let icon = null;
  if (low.includes("windows")) icon = <DesktopWindowsIcon sx={{ fontSize: 18, color: "#2563EB" }} />;
  else if (low.includes("mac") || low.includes("ios") || low.includes("apple")) icon = <AppleIcon sx={{ fontSize: 18, color: "#334155" }} />;
  else if (low && low !== "unknown") icon = <ComputerIcon sx={{ fontSize: 18, color: C.mute }} />;
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
      {icon}
      <span>{v || "—"}</span>
    </Box>
  );
}

const HEAD = ["IP", "Hostname", "Segmento", "SO", "Fabricante NIC"];

export default function LatestBlocks({ rows, loaded }: { rows: AlertOut[]; loaded: boolean }) {
  const nav = useNavigate();
  return (
    <Card elevation={0} sx={{ ...CARD_SX, height: "100%", overflow: "hidden" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2, pt: 1.75, pb: 1.5 }}>
        <Box sx={{ width: 40, height: 40, borderRadius: "10px", bgcolor: C.orangeSoft, display: "grid", placeItems: "center" }}>
          <ShieldIcon sx={{ color: C.orange }} />
        </Box>
        <Box>
          <Typography sx={{ fontSize: 18, fontWeight: 700, color: C.ink }}>Últimos bloqueos</Typography>
          <Typography sx={{ fontSize: 13, color: C.mute }}>Host, IP, segmento, SO y fabricante NIC. Clic en una fila para abrirla en el buscador.</Typography>
        </Box>
      </Box>
      <TableContainer sx={{ maxHeight: 460 }}>
        <Table size="small" stickyHeader aria-label="últimos bloqueos" sx={{ "& td, & th": { px: 1.5, py: 1, fontSize: 13 } }}>
          <TableHead>
            <TableRow>
              {HEAD.map((h) => (
                <TableCell key={h} sx={{ fontWeight: 700, color: C.ink, bgcolor: "#F1F4FA", borderBottom: `1px solid ${C.line}` }}>
                  {h}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow
                key={r.id}
                hover
                sx={{ cursor: "pointer" }}
                onClick={() => nav(r.mac ? searchUrl({ mac: r.mac, days: "7" }) : searchUrl({ ip: r.ip, days: "7" }))}
              >
                <TableCell sx={{ color: "#C2410C", fontWeight: 700, whiteSpace: "nowrap" }}>{r.ip || "—"}</TableCell>
                <TableCell sx={{ color: r.hostname?.toUpperCase() === "IRRESOLVABLE" ? C.mute : C.ink }}>{r.hostname || "—"}</TableCell>
                <TableCell>{r.segment || "—"}</TableCell>
                <TableCell>
                  <OsCell os={r.os} />
                </TableCell>
                <TableCell sx={{ maxWidth: 190 }} title={r.nic_vendor ?? ""}>
                  {r.nic_vendor || "—"}
                </TableCell>
              </TableRow>
            ))}
            {loaded && rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={HEAD.length} sx={{ py: 4, color: C.mute }}>
                  Sin bloqueos registrados.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </TableContainer>
    </Card>
  );
}
