import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  LinearProgress,
  MenuItem,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import { api, apiError, AuthUser, formatDateTimeCO, PageKey } from "../api";
import { ALL_PAGES, PAGE_LABEL, useAuth } from "../auth";

type Form = {
  username: string;
  full_name: string;
  role: "admin" | "user";
  permissions: PageKey[];
  is_active: boolean;
  password: string;
  must_change_password: boolean;
};

const EMPTY: Form = {
  username: "",
  full_name: "",
  role: "user",
  permissions: ["dashboard"],
  is_active: true,
  password: "",
  must_change_password: true,
};

export default function UsersPage() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AuthUser | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const r = await api.get<AuthUser[]>("/api/users");
      setUsers(r.data);
    } catch (e: any) {
      setErr(apiError(e, "Error cargando usuarios"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY);
    setFormErr(null);
    setOpen(true);
  }

  function openEdit(u: AuthUser) {
    setEditing(u);
    setForm({
      username: u.username,
      full_name: u.full_name,
      role: u.role,
      permissions: u.permissions,
      is_active: u.is_active,
      password: "",
      must_change_password: u.must_change_password,
    });
    setFormErr(null);
    setOpen(true);
  }

  function togglePerm(p: PageKey) {
    setForm((f) => ({
      ...f,
      permissions: f.permissions.includes(p) ? f.permissions.filter((x) => x !== p) : [...f.permissions, p],
    }));
  }

  async function save() {
    setSaving(true);
    setFormErr(null);
    try {
      if (editing) {
        const body: Record<string, unknown> = {
          full_name: form.full_name,
          role: form.role,
          permissions: form.permissions,
          is_active: form.is_active,
        };
        if (form.password) {
          body.password = form.password;
          body.must_change_password = form.must_change_password;
        }
        await api.patch(`/api/users/${editing.id}`, body);
        setOk(`Usuario "${editing.username}" actualizado.`);
      } else {
        await api.post("/api/users", {
          username: form.username,
          full_name: form.full_name,
          password: form.password,
          role: form.role,
          permissions: form.permissions,
          must_change_password: form.must_change_password,
        });
        setOk(`Usuario "${form.username.trim().toLowerCase()}" creado.`);
      }
      setOpen(false);
      await load();
    } catch (e: any) {
      setFormErr(apiError(e, "No se pudo guardar"));
    } finally {
      setSaving(false);
    }
  }

  async function remove(u: AuthUser) {
    if (!window.confirm(`¿Eliminar al usuario "${u.username}"? Esta acción no se puede deshacer.`)) return;
    setErr(null);
    try {
      await api.delete(`/api/users/${u.id}`);
      setOk(`Usuario "${u.username}" eliminado.`);
      await load();
    } catch (e: any) {
      setErr(apiError(e, "No se pudo eliminar"));
    }
  }

  const head = { fontSize: 11, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase" as const, color: "text.secondary" };
  const canSave = editing ? true : /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.username.trim()) && form.password.length >= 8;

  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1, mb: 2 }}>
        <Box>
          <Typography variant="h5">Usuarios y accesos</Typography>
          <Typography variant="body2" color="text.secondary">
            Crea usuarios y define a qué pestañas puede entrar cada uno.
          </Typography>
        </Box>
        <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>
          Nuevo usuario
        </Button>
      </Box>

      {err ? (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr(null)}>
          {err}
        </Alert>
      ) : null}
      {ok ? (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setOk(null)}>
          {ok}
        </Alert>
      ) : null}

      <Card>
        <CardContent>
          <Box sx={{ height: 4, mb: 1 }}>{loading ? <LinearProgress /> : null}</Box>
          <TableContainer sx={{ borderRadius: 2, border: "1px solid rgba(15,23,42,0.08)" }}>
            <Table size="small" sx={{ "& th, & td": { px: 1.25, py: 1, fontSize: 13 } }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={head}>Usuario</TableCell>
                  <TableCell sx={head}>Nombre</TableCell>
                  <TableCell sx={head}>Rol</TableCell>
                  <TableCell sx={head}>Accesos</TableCell>
                  <TableCell sx={head}>Estado</TableCell>
                  <TableCell sx={head}>Último acceso</TableCell>
                  <TableCell sx={head} align="right">
                    Acciones
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {users.map((u) => (
                  <TableRow key={u.id} hover>
                    <TableCell sx={{ fontWeight: 700 }}>
                      {u.username}
                      {u.id === me?.id ? <Chip size="small" label="tú" sx={{ ml: 1, height: 18 }} /> : null}
                    </TableCell>
                    <TableCell>{u.full_name || "-"}</TableCell>
                    <TableCell>
                      <Chip
                        size="small"
                        label={u.role === "admin" ? "Administrador" : "Usuario"}
                        color={u.role === "admin" ? "primary" : "default"}
                        variant={u.role === "admin" ? "filled" : "outlined"}
                      />
                    </TableCell>
                    <TableCell>
                      {u.role === "admin" ? (
                        <Typography variant="caption" color="text.secondary">
                          Todos + gestión de usuarios
                        </Typography>
                      ) : u.permissions.length ? (
                        <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap" }}>
                          {u.permissions.map((p) => (
                            <Chip key={p} size="small" variant="outlined" label={PAGE_LABEL[p]} />
                          ))}
                        </Box>
                      ) : (
                        <Typography variant="caption" color="error">
                          Sin accesos
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>
                      {u.is_active ? (
                        <Chip size="small" label={u.must_change_password ? "Activo · cambiar clave" : "Activo"} color="success" variant="outlined" />
                      ) : (
                        <Chip size="small" label="Inactivo" color="error" variant="outlined" />
                      )}
                    </TableCell>
                    <TableCell>{u.last_login ? formatDateTimeCO(u.last_login) : "Nunca"}</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                      <Tooltip title="Editar / restablecer contraseña">
                        <IconButton size="small" onClick={() => openEdit(u)} aria-label={`Editar ${u.username}`}>
                          <EditIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title={u.id === me?.id ? "No puedes eliminarte" : "Eliminar"}>
                        <span>
                          <IconButton size="small" color="error" disabled={u.id === me?.id} onClick={() => void remove(u)} aria-label={`Eliminar ${u.username}`}>
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
                {users.length === 0 && !loading ? (
                  <TableRow>
                    <TableCell colSpan={7} sx={{ py: 4, color: "text.secondary" }}>
                      Sin usuarios.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      <Dialog open={open} onClose={saving ? undefined : () => setOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>{editing ? `Editar usuario: ${editing.username}` : "Nuevo usuario"}</DialogTitle>
        <DialogContent>
          {formErr ? (
            <Alert severity="error" sx={{ mb: 2 }}>
              {formErr}
            </Alert>
          ) : null}
          <Box sx={{ display: "grid", gap: 2, mt: 1 }}>
            <TextField
              label="Correo"
              type="email"
              value={form.username}
              disabled={!!editing}
              autoFocus={!editing}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              helperText={editing ? "El correo no se puede cambiar." : "Es el usuario con el que inicia sesión."}
            />
            <TextField label="Nombre completo" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
            <TextField select label="Rol" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as "admin" | "user" })}>
              <MenuItem value="user">Usuario (accede solo a las pestañas marcadas)</MenuItem>
              <MenuItem value="admin">Administrador (todo + gestión de usuarios)</MenuItem>
            </TextField>

            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, textTransform: "uppercase" }}>
                Pestañas permitidas
              </Typography>
              <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 2 }}>
                {ALL_PAGES.map((p) => (
                  <FormControlLabel
                    key={p}
                    disabled={form.role === "admin"}
                    control={<Checkbox size="small" checked={form.role === "admin" || form.permissions.includes(p)} onChange={() => togglePerm(p)} />}
                    label={PAGE_LABEL[p]}
                  />
                ))}
              </Box>
              {form.role === "admin" ? (
                <Typography variant="caption" color="text.secondary">
                  Los administradores acceden a todo.
                </Typography>
              ) : null}
            </Box>

            <TextField
              label={editing ? "Nueva contraseña (opcional)" : "Contraseña inicial"}
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              helperText={editing ? "Déjala vacía para no cambiarla. Si la defines, se cierran las sesiones de ese usuario." : "Mínimo 8 caracteres, con letras y números."}
            />
            {form.password ? (
              <FormControlLabel
                control={<Switch checked={form.must_change_password} onChange={(e) => setForm({ ...form, must_change_password: e.target.checked })} />}
                label="Pedir que la cambie al iniciar sesión"
              />
            ) : null}
            {editing ? (
              <FormControlLabel
                control={<Switch checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />}
                label={form.is_active ? "Usuario activo" : "Usuario inactivo (no puede entrar)"}
              />
            ) : null}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button color="inherit" onClick={() => setOpen(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button variant="contained" onClick={() => void save()} disabled={saving || !canSave}>
            {saving ? "Guardando…" : "Guardar"}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
