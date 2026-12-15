import { useEffect, useState, type ReactElement } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Avatar,
  Box,
  CssBaseline,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Tooltip,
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
import MoreVertIcon from "@mui/icons-material/MoreVert";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { AuthUser, PageKey } from "./api";
import { useHealth, type Health } from "./health";
import { useAuth } from "./auth";
import ChangePasswordDialog from "./ChangePasswordDialog";
import { C } from "./dashboard/tokens";

const WIDTH_OPEN = 264;
const WIDTH_MINI = 76;

type NavItem = { label: string; path: string; icon: ReactElement; page?: PageKey; adminOnly?: boolean; section: "monitor" | "admin" };

// Las rutas no cambian. Cada entrada solo se muestra si el usuario tiene permiso sobre esa pestaña.
const items: NavItem[] = [
  { label: "Dashboard", path: "/dashboard", icon: <GridViewIcon />, page: "dashboard", section: "monitor" },
  { label: "Buscador", path: "/search", icon: <SearchIcon />, page: "search", section: "monitor" },
  { label: "Reincidencias", path: "/reincidences", icon: <BarChartIcon />, page: "reincidences", section: "monitor" },
  { label: "Bloqueos", path: "/blocks", icon: <SecurityIcon />, page: "blocks", section: "monitor" },
  { label: "Actualizar", path: "/update", icon: <SyncIcon />, page: "update", section: "admin" },
  { label: "Usuarios", path: "/users", icon: <ManageAccountsIcon />, adminOnly: true, section: "admin" },
];

const SECTIONS: { key: NavItem["section"]; title: string }[] = [
  { key: "monitor", title: "Monitoreo" },
  { key: "admin", title: "Administración" },
];

const MUTED = "#9FB1D1";

function initials(user: AuthUser): string {
  const base = (user.full_name || user.username.split("@")[0] || "?").trim();
  const parts = base.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function shortName(user: AuthUser): string {
  if (user.full_name) {
    const p = user.full_name.trim().split(/\s+/);
    return p.length > 1 ? `${p[0]} ${p[1][0]}.` : p[0];
  }
  return user.username.split("@")[0];
}

function ago(date: Date | null, now: Date): string {
  if (!date) return "sin datos aún";
  const min = Math.max(0, Math.round((now.getTime() - date.getTime()) / 60000));
  if (min < 1) return "hace segundos";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} d`;
}

function connectorView(h: Health): { color: string; title: string } {
  if (h.state === "checking") return { color: "#F59E0B", title: "Verificando…" };
  if (h.state === "down") return { color: "#EF4444", title: "Sin conexión con el servidor" };
  if (h.connectorOnline) return { color: "#22C55E", title: "Conector en línea" };
  return { color: "#EF4444", title: "Conector sin señal" };
}

function SidebarContent({
  mini,
  health,
  navItems,
  user,
  onNavigate,
  onChangePassword,
  onLogout,
  onToggle,
  canCollapse,
}: {
  mini: boolean;
  health: Health;
  navItems: NavItem[];
  user: AuthUser;
  onNavigate: (path: string) => void;
  onChangePassword: () => void;
  onLogout: () => void;
  onToggle: () => void;
  canCollapse: boolean;
}) {
  const loc = useLocation();
  const [menuEl, setMenuEl] = useState<HTMLElement | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  const cv = connectorView(health);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", color: "#fff", overflowX: "hidden" }}>
      {/* Marca */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, px: mini ? 0 : 2.5, pt: 2.75, pb: 2.25, justifyContent: mini ? "center" : "flex-start" }}>
        <ShieldIcon sx={{ fontSize: mini ? 34 : 40, color: "#5B93FF" }} />
        {!mini ? (
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: 19, fontWeight: 700, lineHeight: 1.1 }}>NAC Security</Typography>
            <Typography sx={{ fontSize: 12, color: MUTED, mt: 0.25 }} noWrap>
              Control de Acceso a la Red
            </Typography>
          </Box>
        ) : null}
      </Box>

      {/* Navegación por secciones */}
      <Box sx={{ flex: 1, overflowY: "auto", px: mini ? 1 : 1.5 }}>
        {SECTIONS.map((sec) => {
          const list = navItems.filter((i) => i.section === sec.key);
          if (!list.length) return null;
          return (
            <Box key={sec.key} sx={{ mb: 1.5 }}>
              {mini ? (
                <Divider sx={{ borderColor: "rgba(255,255,255,0.12)", my: 1 }} />
              ) : (
                <Typography sx={{ px: 1.5, pt: 1, pb: 0.75, fontSize: 11, fontWeight: 700, letterSpacing: 1, color: MUTED, textTransform: "uppercase" }}>
                  {sec.title}
                </Typography>
              )}
              <List disablePadding>
                {list.map((item) => {
                  const selected = loc.pathname.startsWith(item.path);
                  return (
                    <ListItem key={item.path} disablePadding sx={{ mb: 0.5 }}>
                      <Tooltip title={mini ? item.label : ""} placement="right">
                        <ListItemButton
                          selected={selected}
                          onClick={() => onNavigate(item.path)}
                          sx={{
                            position: "relative",
                            borderRadius: "10px",
                            py: 1.05,
                            px: mini ? 0 : 1.5,
                            justifyContent: mini ? "center" : "flex-start",
                            color: selected ? "#fff" : "#CBD6EC",
                            "&:hover": { bgcolor: "rgba(255,255,255,0.07)" },
                            "&.Mui-selected": { bgcolor: "rgba(91,147,255,0.18)", color: "#fff" },
                            "&.Mui-selected:hover": { bgcolor: "rgba(91,147,255,0.26)" },
                            "&.Mui-selected::before": {
                              content: '""',
                              position: "absolute",
                              left: 0,
                              top: 8,
                              bottom: 8,
                              width: 4,
                              borderRadius: 4,
                              bgcolor: "#5B93FF",
                            },
                          }}
                        >
                          <ListItemIcon sx={{ minWidth: mini ? 0 : 40, color: selected ? "#8DB4FF" : "inherit", justifyContent: "center" }}>
                            {item.icon}
                          </ListItemIcon>
                          {!mini ? <ListItemText primary={item.label} primaryTypographyProps={{ fontSize: 14.5, fontWeight: selected ? 700 : 500 }} /> : null}
                        </ListItemButton>
                      </Tooltip>
                    </ListItem>
                  );
                })}
              </List>
            </Box>
          );
        })}
      </Box>

      {/* Estado del conector */}
      <Box sx={{ mx: mini ? 1 : 2.25, pt: 1.5, borderTop: "1px solid rgba(255,255,255,0.12)" }}>
        <Tooltip title={mini ? `${cv.title} · último dato ${ago(health.lastSync, now)}` : ""} placement="right">
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, justifyContent: mini ? "center" : "flex-start" }}>
            <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: cv.color, boxShadow: `0 0 0 3px ${cv.color}33`, flexShrink: 0 }} />
            {!mini ? (
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.2 }}>{cv.title}</Typography>
                <Typography sx={{ fontSize: 12, color: MUTED }} noWrap>
                  Último dato: {ago(health.lastSync, now)}
                </Typography>
              </Box>
            ) : null}
          </Box>
        </Tooltip>
      </Box>

      {/* Usuario */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, m: mini ? 1 : 1.75, mt: 1.5, p: mini ? 0.75 : 1.25, borderRadius: "12px", bgcolor: "rgba(255,255,255,0.07)", justifyContent: mini ? "center" : "flex-start" }}>
        <Tooltip title={mini ? `${user.full_name || user.username} (${user.username})` : user.username} placement="right">
          <Avatar
            onClick={(e) => setMenuEl(e.currentTarget)}
            sx={{ width: 36, height: 36, fontSize: 14, fontWeight: 700, bgcolor: "#2F6BFF", flexShrink: 0, cursor: "pointer" }}
          >
            {initials(user)}
          </Avatar>
        </Tooltip>
        {!mini ? (
          <>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography sx={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.2 }} noWrap>
                {shortName(user)}
              </Typography>
              <Typography sx={{ fontSize: 12, color: MUTED }} noWrap>
                {user.role === "admin" ? "Administrador" : "Usuario"}
              </Typography>
            </Box>
            <IconButton size="small" aria-label="Opciones de usuario" onClick={(e) => setMenuEl(e.currentTarget)} sx={{ color: "#CBD6EC" }}>
              <MoreVertIcon fontSize="small" />
            </IconButton>
          </>
        ) : null}
      </Box>
      <Menu anchorEl={menuEl} open={!!menuEl} onClose={() => setMenuEl(null)} anchorOrigin={{ vertical: "top", horizontal: "right" }} transformOrigin={{ vertical: "bottom", horizontal: "right" }}>
        <MenuItem
          onClick={() => {
            setMenuEl(null);
            onChangePassword();
          }}
        >
          <LockOutlinedIcon fontSize="small" sx={{ mr: 1.25 }} /> Cambiar contraseña
        </MenuItem>
        <MenuItem
          onClick={() => {
            setMenuEl(null);
            onLogout();
          }}
        >
          <LogoutIcon fontSize="small" sx={{ mr: 1.25 }} /> Cerrar sesión
        </MenuItem>
      </Menu>

      {/* Colapsar */}
      {canCollapse ? (
        <Box sx={{ display: "flex", justifyContent: mini ? "center" : "flex-end", px: 1.5, pb: 1.25 }}>
          <Tooltip title={mini ? "Expandir menú" : "Contraer menú"} placement="right">
            <IconButton size="small" onClick={onToggle} aria-label={mini ? "Expandir menú" : "Contraer menú"} sx={{ color: MUTED }}>
              {mini ? <ChevronRightIcon /> : <ChevronLeftIcon />}
            </IconButton>
          </Tooltip>
        </Box>
      ) : null}
    </Box>
  );
}

function headerFor(pathname: string): { title: string; subtitle: string } | null {
  if (pathname.startsWith("/dashboard") || pathname === "/") {
    return { title: "Dashboard", subtitle: "Monitoreo, alertas y bloqueos de la red (NAC)" };
  }
  return null; // las demás pantallas traen su propio título
}

const MINI_KEY = "nac_sidebar_mini";

export default function Layout() {
  const nav = useNavigate();
  const loc = useLocation();
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up("md"));
  const [open, setOpen] = useState(false);
  const [miniPref, setMiniPref] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MINI_KEY) === "1";
    } catch {
      return false;
    }
  });
  const health = useHealth();
  const head = headerFor(loc.pathname);
  const { user, logout, can, isAdmin } = useAuth();
  const [pwdOpen, setPwdOpen] = useState(false);
  const navItems = items.filter((i) => (i.adminOnly ? isAdmin : i.page ? can(i.page) : true));

  const mini = isDesktop && miniPref;
  const drawerWidth = mini ? WIDTH_MINI : WIDTH_OPEN;

  function toggleMini() {
    setMiniPref((v) => {
      try {
        localStorage.setItem(MINI_KEY, v ? "0" : "1");
      } catch {
        /* sin almacenamiento */
      }
      return !v;
    });
  }

  const paperSx = {
    width: drawerWidth,
    boxSizing: "border-box",
    border: "none",
    overflowX: "hidden",
    transition: "width 0.2s ease",
    background: `linear-gradient(180deg, ${C.navy} 0%, ${C.navy2} 100%)`,
  } as const;

  const sidebar = user ? (
    <SidebarContent
      mini={mini}
      health={health}
      navItems={navItems}
      user={user}
      canCollapse={isDesktop}
      onToggle={toggleMini}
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
        <Drawer variant="permanent" sx={{ width: drawerWidth, flexShrink: 0, transition: "width 0.2s ease", "& .MuiDrawer-paper": paperSx }}>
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
