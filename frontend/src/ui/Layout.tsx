import { useEffect, useState, type ReactElement } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Box,
  Button,
  CssBaseline,
  Drawer,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import MenuIcon from "@mui/icons-material/Menu";
import ShieldIcon from "@mui/icons-material/Shield";
import GridViewIcon from "@mui/icons-material/GridView";
import SearchIcon from "@mui/icons-material/Search";
import BarChartIcon from "@mui/icons-material/BarChart";
import SecurityIcon from "@mui/icons-material/Security";
import SyncIcon from "@mui/icons-material/Sync";
import ManageAccountsIcon from "@mui/icons-material/ManageAccounts";
import LogoutIcon from "@mui/icons-material/Logout";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import { api, AuthUser, formatDateTimeCO, PageKey } from "./api";
import { useAuth } from "./auth";
import ChangePasswordDialog from "./ChangePasswordDialog";
import { C } from "./dashboard/tokens";

const drawerWidth = 259;

type NavItem = { label: string; path: string; icon: ReactElement; page?: PageKey; adminOnly?: boolean };

// Las rutas no cambian. "Reincidencias" conserva su nombre porque la pantalla muestra reincidencias.
// Cada entrada solo se muestra si el usuario tiene permiso sobre esa pestaña.
const items: NavItem[] = [
  { label: "Dashboard", path: "/dashboard", icon: <GridViewIcon />, page: "dashboard" },
  { label: "Buscador", path: "/search", icon: <SearchIcon />, page: "search" },
  { label: "Reincidencias", path: "/reincidences", icon: <BarChartIcon />, page: "reincidences" },
  { label: "Bloqueos", path: "/blocks", icon: <SecurityIcon />, page: "blocks" },
  { label: "Actualizar", path: "/update", icon: <SyncIcon />, page: "update" },
  { label: "Usuarios", path: "/users", icon: <ManageAccountsIcon />, adminOnly: true },
];

type ApiState = "checking" | "up" | "down";

/** Estado real de la API (/api/health) y hora de la última respuesta correcta. */
function useApiStatus(): { state: ApiState; lastOk: Date | null } {
  const [state, setState] = useState<ApiState>("checking");
  const [lastOk, setLastOk] = useState<Date | null>(null);
  useEffect(() => {
    let alive = true;
    const check = () =>
      api
        .get("/api/health", { timeout: 5000 })
        .then(() => {
          if (!alive) return;
          setState("up");
          setLastOk(new Date());
        })
        .catch(() => alive && setState("down"));
    check();
    const id = setInterval(check, 30_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  return { state, lastOk };
}

function SidebarContent({
  onNavigate,
  api: st,
  navItems,
  user,
  onChangePassword,
  onLogout,
}: {
  onNavigate: (path: string) => void;
  api: { state: ApiState; lastOk: Date | null };
  navItems: NavItem[];
  user: AuthUser;
  onChangePassword: () => void;
  onLogout: () => void;
}) {
  const loc = useLocation();
  const dot = st.state === "up" ? "#22C55E" : st.state === "down" ? "#EF4444" : "#F59E0B";
  const text = st.state === "up" ? "NAC Operativo" : st.state === "down" ? "API sin conexión" : "Verificando…";
  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", color: "#fff" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2.5, pt: 3, pb: 3 }}>
        <ShieldIcon sx={{ fontSize: 44, color: "#3B82F6" }} />
        <Box>
          <Typography sx={{ fontSize: 20, fontWeight: 700, lineHeight: 1.1 }}>NAC Security</Typography>
          <Typography sx={{ fontSize: 12.5, color: "#B6C2DC", mt: 0.25 }}>Control de Acceso a la Red</Typography>
        </Box>
      </Box>

      <List sx={{ px: 1.5, flex: 1 }}>
        {navItems.map((item) => {
          const selected = loc.pathname.startsWith(item.path);
          return (
            <ListItem key={item.path} disablePadding sx={{ mb: 0.75 }}>
              <ListItemButton
                selected={selected}
                onClick={() => onNavigate(item.path)}
                sx={{
                  borderRadius: "10px",
                  py: 1.25,
                  color: "#E2E8F5",
                  "&:hover": { bgcolor: "rgba(255,255,255,0.08)" },
                  "&.Mui-selected": { bgcolor: C.blue, color: "#fff" },
                  "&.Mui-selected:hover": { bgcolor: C.blue },
                }}
              >
                <ListItemIcon sx={{ minWidth: 42, color: "inherit" }}>{item.icon}</ListItemIcon>
                <ListItemText primary={item.label} primaryTypographyProps={{ fontSize: 15, fontWeight: selected ? 700 : 500 }} />
              </ListItemButton>
            </ListItem>
          );
        })}
      </List>

      <Box sx={{ mx: 2, mb: 1, p: 1.5, borderRadius: "10px", bgcolor: "rgba(255,255,255,0.08)" }}>
        <Typography sx={{ fontSize: 14, fontWeight: 700 }} noWrap title={user.full_name || user.username}>
          {user.full_name || user.username}
        </Typography>
        <Typography sx={{ fontSize: 12, color: "#B6C2DC" }} noWrap>
          {user.role === "admin" ? "Administrador" : "Usuario"} · {user.username}
        </Typography>
        <Box sx={{ display: "flex", gap: 0.5, mt: 1 }}>
          <Button size="small" startIcon={<LockOutlinedIcon />} onClick={onChangePassword} sx={{ color: "#E2E8F5", fontSize: 12, minWidth: 0, px: 1 }}>
            Contraseña
          </Button>
          <Button size="small" startIcon={<LogoutIcon />} onClick={onLogout} sx={{ color: "#E2E8F5", fontSize: 12, minWidth: 0, px: 1 }}>
            Salir
          </Button>
        </Box>
      </Box>

      <Box sx={{ mx: 2.5, mb: 2.5, mt: 1, pt: 2, borderTop: "1px solid rgba(255,255,255,0.14)" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: dot }} />
          <Typography sx={{ fontSize: 14, fontWeight: 700 }}>{text}</Typography>
        </Box>
        <Typography sx={{ fontSize: 12.5, color: "#B6C2DC", mt: 0.5 }}>
          Última comprobación de la API:
          <br />
          {st.lastOk ? formatDateTimeCO(st.lastOk) : "—"}
        </Typography>
      </Box>
    </Box>
  );
}

function headerFor(pathname: string): { title: string; subtitle: string } | null {
  if (pathname.startsWith("/dashboard") || pathname === "/") {
    return { title: "Dashboard", subtitle: "Monitoreo, alertas y bloqueos de la red (NAC)" };
  }
  return null; // las demás pantallas traen su propio título
}

export default function Layout() {
  const nav = useNavigate();
  const loc = useLocation();
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up("md"));
  const [open, setOpen] = useState(false);
  const status = useApiStatus();
  const head = headerFor(loc.pathname);
  const { user, logout, can, isAdmin } = useAuth();
  const [pwdOpen, setPwdOpen] = useState(false);
  const navItems = items.filter((i) => (i.adminOnly ? isAdmin : i.page ? can(i.page) : true));

  const paperSx = {
    width: drawerWidth,
    boxSizing: "border-box",
    border: "none",
    background: `linear-gradient(180deg, ${C.navy} 0%, #0A2A66 100%)`,
  } as const;

  const sidebar = user ? (
    <SidebarContent
      api={status}
      navItems={navItems}
      user={user}
      onChangePassword={() => {
        setPwdOpen(true);
        setOpen(false);
      }}
      onLogout={logout}
      onNavigate={(p) => {
        nav(p);
        setOpen(false);
      }}
    />
  ) : null;

  return (
    <Box sx={{ display: "flex", minHeight: "100vh", bgcolor: C.bg }}>
      <CssBaseline />
      {isDesktop ? (
        <Drawer variant="permanent" sx={{ width: drawerWidth, flexShrink: 0, "& .MuiDrawer-paper": paperSx }}>
          {sidebar}
        </Drawer>
      ) : (
        <Drawer variant="temporary" open={open} onClose={() => setOpen(false)} ModalProps={{ keepMounted: true }} sx={{ "& .MuiDrawer-paper": paperSx }}>
          {sidebar}
        </Drawer>
      )}

      <Box component="main" sx={{ flexGrow: 1, minWidth: 0, px: { xs: 2, md: 4 }, py: { xs: 2, md: 3 }, bgcolor: C.bg }}>
        {head || !isDesktop ? (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 2,
            pb: 2,
            mb: 2.5,
            borderBottom: `1px solid ${C.line}`,
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
            {!isDesktop ? (
              <IconButton aria-label="abrir menú" onClick={() => setOpen(true)} edge="start">
                <MenuIcon />
              </IconButton>
            ) : null}
            {head ? (
              <Box>
                <Typography sx={{ fontSize: 30, fontWeight: 700, color: C.ink, lineHeight: 1.15 }}>{head.title}</Typography>
                <Typography sx={{ fontSize: 15, color: C.mute }}>{head.subtitle}</Typography>
              </Box>
            ) : null}
          </Box>
        </Box>
        ) : null}
        <Outlet />
      </Box>
      <ChangePasswordDialog open={pwdOpen} onClose={() => setPwdOpen(false)} />
    </Box>
  );
}
