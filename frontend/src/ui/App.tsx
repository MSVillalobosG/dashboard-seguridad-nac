import type { ReactElement } from "react";
import { Box, Button, CircularProgress, CssBaseline, ThemeProvider, Typography, createTheme } from "@mui/material";
import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./Layout";
import DashboardPage from "./pages/DashboardPage";
import SearchPage from "./pages/SearchPage";
import ReincidencesPage from "./pages/ReincidencesPage";
import BlocksPage from "./pages/BlocksPage";
import UpdatePage from "./pages/UpdatePage";
import UsersPage from "./pages/UsersPage";
import LoginPage from "./pages/LoginPage";
import ChangePasswordDialog from "./ChangePasswordDialog";
import { AuthProvider, homePath, useAuth } from "./auth";
import type { PageKey } from "./api";
import { C } from "./dashboard/tokens";

const SYSTEM_FONT = `"Segoe UI", system-ui, -apple-system, "Roboto", "Helvetica Neue", Arial, sans-serif`;

const theme = createTheme({
  palette: {
    mode: "light",
    background: { default: "#EDF1F8", paper: "#FFFFFF" },
    primary: { main: "#2F6BFF" },
    secondary: { main: "#0A1A3A" },
    error: { main: "#DC2626" },
    warning: { main: "#F59E0B" },
    success: { main: "#16A34A" },
    info: { main: "#2F6BFF" },
    text: { primary: "#0E1A33", secondary: "#5B6B85" },
    divider: "#D9E0EC",
  },
  shape: { borderRadius: 8 },
  typography: {
    // Misma fuente en todo el sistema: Segoe UI (Windows) con respaldos equivalentes en otros equipos.
    fontFamily: SYSTEM_FONT,
    fontSize: 13,
    h1: { fontFamily: SYSTEM_FONT },
    h2: { fontFamily: SYSTEM_FONT },
    h3: { fontFamily: SYSTEM_FONT },
    h4: { fontFamily: SYSTEM_FONT },
    h5: { fontFamily: SYSTEM_FONT, fontWeight: 600 },
    h6: { fontFamily: SYSTEM_FONT, fontWeight: 600 },
    subtitle1: { fontFamily: SYSTEM_FONT },
    subtitle2: { fontFamily: SYSTEM_FONT },
    body1: { fontFamily: SYSTEM_FONT },
    body2: { fontFamily: SYSTEM_FONT },
    caption: { fontFamily: SYSTEM_FONT },
    overline: { fontFamily: SYSTEM_FONT },
    button: { fontFamily: SYSTEM_FONT },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        "html, body, button, input, select, textarea, table, th, td": {
          fontFamily: SYSTEM_FONT,
        },
        body: {
          backgroundColor: "#EDF1F8",
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          border: "1px solid #E4E8F0",
          borderRadius: 12,
          boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: { textTransform: "none", fontWeight: 600, boxShadow: "none" },
      },
    },
    MuiDivider: {
      styleOverrides: {
        root: {
          borderColor: "#DEE2E6",
        },
      },
    },
    // Tablas con cuadrícula: borde en todas las celdas y encabezado con color propio.
    MuiTableContainer: {
      styleOverrides: {
        root: { border: "1px solid #CBD5E1", borderRadius: 10, backgroundColor: "#FFFFFF" },
      },
    },
    MuiTable: {
      styleOverrides: {
        root: { borderCollapse: "collapse" },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: { border: "1px solid #D5DCE8" },
        head: {
          backgroundColor: "#E8EEF8",
          color: "#1E3A6E",
          borderColor: "#C3CFE3",
          borderBottom: "2px solid #9FB3D6",
        },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: {
          "&:nth-of-type(even) > .MuiTableCell-body": { backgroundColor: "#F8FAFD" },
          "&.MuiTableRow-hover:hover > .MuiTableCell-body": { backgroundColor: "#EAF2FF" },
        },
      },
    },
  },
});

/** Deja pasar solo si el usuario tiene permiso sobre la pestaña; si no, lo manda a la primera que sí tenga. */
function RequirePage({ page, children }: { page: PageKey; children: ReactElement }) {
  const { user, can } = useAuth();
  return can(page) ? children : <Navigate to={homePath(user)} replace />;
}

function RequireAdmin({ children }: { children: ReactElement }) {
  const { user, isAdmin } = useAuth();
  return isAdmin ? children : <Navigate to={homePath(user)} replace />;
}

function NoAccess() {
  return (
    <Box sx={{ py: 6 }}>
      <Typography variant="h5" sx={{ mb: 1 }}>
        Sin accesos asignados
      </Typography>
      <Typography color="text.secondary">Tu usuario no tiene pestañas habilitadas. Pide a un administrador que te asigne accesos.</Typography>
    </Box>
  );
}

/** Pantalla mostrada mientras el usuario debe definir una contraseña nueva. */
function ForcedPasswordScreen() {
  const { logout } = useAuth();
  return (
    <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center", background: `linear-gradient(180deg, ${C.navy} 0%, #0A2A66 100%)` }}>
      <ChangePasswordDialog open forced onClose={() => undefined} />
      <Button onClick={logout} sx={{ color: "#fff", position: "fixed", bottom: 24 }}>
        Cerrar sesión
      </Button>
    </Box>
  );
}

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
        <CircularProgress />
      </Box>
    );
  }
  if (!user) return <LoginPage />;
  if (user.must_change_password) return <ForcedPasswordScreen />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/dashboard" element={<RequirePage page="dashboard"><DashboardPage /></RequirePage>} />
        <Route path="/search" element={<RequirePage page="search"><SearchPage /></RequirePage>} />
        <Route path="/reincidences" element={<RequirePage page="reincidences"><ReincidencesPage /></RequirePage>} />
        <Route path="/blocks" element={<RequirePage page="blocks"><BlocksPage /></RequirePage>} />
        <Route path="/update" element={<RequirePage page="update"><UpdatePage /></RequirePage>} />
        <Route path="/users" element={<RequireAdmin><UsersPage /></RequireAdmin>} />
        <Route path="/no-access" element={<NoAccess />} />
        <Route path="*" element={<Navigate to={homePath(user)} replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </ThemeProvider>
  );
}

