import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, Card, CardContent, Chip, Divider, TextField, Typography } from "@mui/material";
import { apiError, formatDateTimeCO, rpc, SyncStatus } from "../api";

export default function UpdatePage() {
  const [sinceDays, setSinceDays] = useState("7");
  const [st, setSt] = useState<SyncStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setSt(await rpc<SyncStatus>("api_sync_status"));
    } catch (e: any) {
      setErr(apiError(e, "Error consultando estado"));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 5000);
    return () => clearInterval(id);
  }, [refresh]);

  async function run() {
    setErr(null);
    setLoading(true);
    try {
      const days = Math.min(Math.max(Number(sinceDays) || 7, 1), 56);
      setSt(await rpc<SyncStatus>("api_request_sync", { p_days: days }));
    } catch (e: any) {
      setErr(apiError(e, "Error solicitando la actualización"));
    } finally {
      setLoading(false);
    }
  }

  const state = st?.pending ? "En cola: esperando al conector…" : st?.last_status === "error" ? "Error" : st?.last_status === "ok" ? "Completada" : "-";

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 0.5 }}>
        Actualizar datos (Outlook → Supabase)
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        El conector que corre en el PC con Outlook sincroniza solo cada minuto. Aquí puedes pedirle una importación más amplia.
      </Typography>
      {err ? (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr(null)}>
          {err}
        </Alert>
      ) : null}
      {st && !st.connector_online ? (
        <Alert severity="warning" sx={{ mb: 2 }}>
          El conector no responde (última señal: {st.connector_seen_at ? formatDateTimeCO(st.connector_seen_at) : "nunca"}). Verifica que
          <b> python -m conector.run </b> esté corriendo en el PC con Outlook.
        </Alert>
      ) : null}
      <Card>
        <CardContent>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Typography variant="overline" color="text.secondary">
              Solicitar importación
            </Typography>
            <Chip
              size="small"
              label={st?.connector_online ? "Conector en línea" : "Conector sin conexión"}
              color={st?.connector_online ? "success" : "default"}
              variant="outlined"
            />
          </Box>
          <Divider sx={{ my: 1 }} />
          <Box sx={{ display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap" }}>
            <TextField label="Días hacia atrás (1-56)" value={sinceDays} onChange={(e) => setSinceDays(e.target.value)} sx={{ width: 220 }} />
            <Button variant="contained" onClick={run} disabled={loading || !!st?.pending}>
              {loading ? "Solicitando…" : "Ejecutar"}
            </Button>
            <Button variant="outlined" onClick={() => void refresh()}>
              Refrescar estado
            </Button>
          </Box>

          <Box sx={{ mt: 2 }}>
            <Typography variant="body2" color="text.secondary">
              Estado: {state}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Última sincronización: {st?.last_run_at ? formatDateTimeCO(st.last_run_at) : "-"}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Correos procesados en la última pasada: {st?.last_processed ?? 0}
            </Typography>
            {st?.last_status === "error" && st.last_error ? (
              <Typography variant="body2" color="error" sx={{ mt: 1 }}>
                Error: {st.last_error}
              </Typography>
            ) : null}
          </Box>
        </CardContent>
      </Card>
    </Box>
  );
}
