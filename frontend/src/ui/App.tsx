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

const theme = createTheme({
  palette: {
    mode: "light",
    background: { default: "#F3F5F9", paper: "#FFFFFF" },
    primary: { main: "#2563EB" },
    secondary: { main: "#0B1B3F" },
    error: { main: "#DC2626" },
    warning: { main: "#F59E0B" },
    success: { main: "#16A34A" },
    info: { main: "#2563EB" },
    text: { primary: "#0F172A", secondary: "#64748B" },
    divider: "#E4E8F0",
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: `"Inter", "Segoe UI", "Roboto", "Helvetica", "Arial", sans-serif`,
    fontSize: 13,
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          backgroundColor: "#F3F5F9",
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

