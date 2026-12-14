import { useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from "@mui/material";
import { api, apiError, TokenResp } from "./api";
import { useAuth } from "./auth";

/** Cambio de contraseña. Con `forced` no se puede cerrar (primer inicio o restablecida por un admin). */
export default function ChangePasswordDialog({ open, forced = false, onClose }: { open: boolean; forced?: boolean; onClose: () => void }) {
  const { setSession, logout } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function localError(): string | null {
    if (next.length < 8) return "La nueva contraseña debe tener al menos 8 caracteres.";
    if (!/[A-Za-z]/.test(next) || !/\d/.test(next)) return "La nueva contraseña debe incluir letras y números.";
    if (next !== confirm) return "La confirmación no coincide.";
    return null;
  }

  async function submit() {
    const le = localError();
    if (le) {
      setErr(le);
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<TokenResp>("/api/auth/change-password", { current_password: current, new_password: next });
      setSession(r.data.access_token, r.data.user);
      setCurrent("");
      setNext("");
      setConfirm("");
      onClose();
    } catch (e: any) {
      setErr(apiError(e, "No se pudo cambiar la contraseña"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={forced ? undefined : onClose} fullWidth maxWidth="xs" disableEscapeKeyDown={forced}>
      <DialogTitle>{forced ? "Debes cambiar tu contraseña" : "Cambiar contraseña"}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {forced
            ? "Por seguridad, define una contraseña nueva antes de continuar."
            : "Mínimo 8 caracteres, con letras y números."}
        </Typography>
        {err ? (
          <Alert severity="error" sx={{ mb: 2 }}>
            {err}
          </Alert>
        ) : null}
        <Box sx={{ display: "grid", gap: 2 }}>
          <TextField
            label={forced ? "Contraseña temporal / actual" : "Contraseña actual"}
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoFocus
          />
          <TextField label="Nueva contraseña" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          <TextField
            label="Confirmar nueva contraseña"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !busy && current && next && confirm) void submit();
            }}
          />
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        {forced ? (
          <Button onClick={logout} color="inherit">
            Cerrar sesión
          </Button>
        ) : (
          <Button onClick={onClose} color="inherit">
            Cancelar
          </Button>
        )}
        <Button variant="contained" onClick={() => void submit()} disabled={busy || !current || !next || !confirm}>
          {busy ? "Guardando…" : "Guardar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
