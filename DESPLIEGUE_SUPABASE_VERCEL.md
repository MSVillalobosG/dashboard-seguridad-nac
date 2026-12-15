# Despliegue NAC: Vercel + Supabase + conector local

```
Navegador ──► Vercel (frontend React) ──► Supabase (Auth + Postgres + Edge Function)
                                                  ▲
PC con Outlook ── conector (python -m conector.run) ┘  (sube las alertas)
```

## 1. Base de datos (Supabase → SQL Editor)
1. Abre `backend/supabase/migrations/001_schema.sql`, copia todo, pégalo en **SQL Editor → New query → Run**.
2. Haz lo mismo con `002_api.sql`.

## 2. Edge Function para administrar usuarios
Supabase → **Edge Functions → Deploy a new function** → nombre `admin-users` → pega `backend/supabase/functions/admin-users/index.ts` → Deploy (deja *Verify JWT* activado).

## 3. Primer administrador
1. Supabase → **Authentication → Users → Add user → Create new user** (tu correo + contraseña, marca *Auto Confirm User*).
2. En SQL Editor ejecuta (con tu correo):
   ```sql
   update public.profiles
      set role = 'admin', must_change_password = false
    where email = 'TU_CORREO@dominio.com';
   ```
3. Desde la web, el admin crea los demás usuarios en la pestaña **Usuarios**.

## 4. Cuenta del conector
1. Authentication → Users → Add user: `conector-nac@tudominio.com` + contraseña larga (Auto Confirm).
2. SQL Editor:
   ```sql
   update public.profiles
      set role = 'connector', must_change_password = false
    where email = 'conector-nac@tudominio.com';
   ```
3. En `backend/.env` del PC con Outlook:
   ```
   NAC_SUPABASE_URL=https://crggpqgxxiztfzpagghg.supabase.co
   NAC_SUPABASE_KEY=sb_publishable_...
   NAC_CONNECTOR_EMAIL=conector-nac@tudominio.com
   NAC_CONNECTOR_PASSWORD=...
   ```
4. Ejecuta (venv activo, carpeta `backend`): `python -m conector.run`

El conector **no usa** la service_role key; solo puede escribir en `alerts` y `sync_state`.

## 5. Vercel
- Import del repo → **Root Directory: `frontend`**.
- Environment Variables: `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`.
- Deploy. Luego en Supabase → Authentication → URL Configuration, pon la URL de Vercel como *Site URL*.

## Notas
- Nunca pegues la `service_role`/secret key ni la contraseña de la BD en el frontend, en Git ni en chats.
- El plan gratuito de Supabase pausa el proyecto tras 7 días sin actividad; el conector evita eso.
