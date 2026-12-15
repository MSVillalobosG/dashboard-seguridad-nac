import { FormEvent, useState } from "react";
import { Alert, Box, Button, CircularProgress, IconButton, InputAdornment, TextField, Typography } from "@mui/material";
import ShieldIcon from "@mui/icons-material/Shield";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import { apiError } from "../api";
import { useAuth } from "../auth";
import { C } from "../dashboard/tokens";

export default function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await login(username.trim(), password);
    } catch (e: any) {
      setErr(apiError(e, "No se pudo iniciar sesión"));
      setBusy(false);
    }
  }

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        px: 2,
        background: `linear-gradient(180deg, ${C.navy} 0%, #0A2A66 100%)`,
      }}
    >
      <Box
        component="form"
        onSubmit={onSubmit}
        sx={{ width: "100%", maxWidth: 400, bgcolor: "#fff", borderRadius: "16px", p: 4, boxShadow: "0 20px 50px rgba(0,0,0,0.35)" }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 3 }}>
          <ShieldIcon sx={{ fontSize: 44, color: "#3B82F6" }} />
          <Box>
            <Typography sx={{ fontSize: 20, fontWeight: 700, color: C.ink, lineHeight: 1.1 }}>NAC Security</Typography>
            <Typography sx={{ fontSize: 13, color: C.mute }}>Control de Acceso a la Red</Typography>
          </Box>
        </Box>

        <Typography sx={{ fontSize: 18, fontWeight: 700, color: C.ink, mb: 0.5 }}>Iniciar sesión</Typography>
        <Typography sx={{ fontSize: 13, color: C.mute, mb: 2.5 }}>Ingresa con tu correo y contraseña.</Typography>

        {err ? (
          <Alert severity="error" sx={{ mb: 2 }}>
            {err}
          </Alert>
        ) : null}

        <TextField
          fullWidth
          autoFocus
          label="Correo"
          type="email"
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          sx={{ mb: 2 }}
        />
        <TextField
          fullWidth
          label="Contraseña"
          type={show ? "text" : "password"}
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          InputProps={{
            endAdornment: (
              <InputAdornment position="end">
                <IconButton size="small" aria-label={show ? "Ocultar contraseña" : "Mostrar contraseña"} onClick={() => setShow((v) => !v)}>
                  {show ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                </IconButton>
              </InputAdornment>
            ),
          }}
          sx={{ mb: 3 }}
        />

        <Button type="submit" fullWidth variant="contained" size="large" disabled={busy || !username.trim() || !password} sx={{ py: 1.2 }}>
          {busy ? <CircularProgress size={22} color="inherit" /> : "Entrar"}
        </Button>
      </Box>
    </Box>
  );
}
