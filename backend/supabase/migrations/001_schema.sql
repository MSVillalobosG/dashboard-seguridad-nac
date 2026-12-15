-- =====================================================================
-- NAC Dashboard · 001 · Esquema base (Supabase / Postgres)
-- Ejecutar en: Supabase -> SQL Editor -> New query -> pegar todo -> Run
-- Es seguro volver a ejecutarlo (usa IF NOT EXISTS / OR REPLACE).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------

-- Alertas importadas desde Outlook. received_time se guarda en hora local
-- de Colombia (sin zona horaria), igual que en la versión con SQLite.
create table if not exists public.alerts (
  id               bigint generated always as identity primary key,
  entry_id         text      not null unique,
  folder           text      not null,
  alert            text      not null,
  severity_code    text      not null default '',
  received_time    timestamp not null,
  hostname         text      not null default '',
  ip               text      not null default '',
  mac              text      not null default '',
  "user"           text      not null default '',
  segment          text      not null default '',
  os               text      not null default '',
  nic_vendor       text      not null default '',
  assigned_labels  text      not null default '',
  raw_subject      text      not null default '',
  raw_body_preview text      not null default ''
);

create index if not exists ix_alerts_received_time on public.alerts (received_time desc);
create index if not exists ix_alerts_folder_time   on public.alerts (folder, received_time desc);
create index if not exists ix_alerts_hostname      on public.alerts (hostname);
create index if not exists ix_alerts_mac           on public.alerts (mac);
create index if not exists ix_alerts_ip            on public.alerts (ip);

-- Perfil de cada usuario (1 a 1 con auth.users).
--   role: admin (todo + gestión de usuarios) | user (solo pestañas en permissions)
--         | connector (cuenta del script que lee Outlook; no entra a la web)
create table if not exists public.profiles (
  id                   uuid primary key references auth.users (id) on delete cascade,
  email                text    not null,
  full_name            text    not null default '',
  role                 text    not null default 'user' check (role in ('admin', 'user', 'connector')),
  permissions          text[]  not null default '{}'
                       check (permissions <@ array['dashboard','search','reincidences','blocks','update']::text[]),
  is_active            boolean not null default true,
  must_change_password boolean not null default false,
  created_at           timestamptz not null default now(),
  last_login           timestamptz
);

-- Estado de la sincronización con Outlook (una sola fila).
create table if not exists public.sync_state (
  id                int primary key default 1 check (id = 1),
  last_run_at       timestamptz,
  last_status       text,
  last_processed    int not null default 0,
  last_error        text,
  requested_at      timestamptz,
  requested_days    int not null default 7,
  connector_seen_at timestamptz
);
insert into public.sync_state (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- Funciones auxiliares
-- ---------------------------------------------------------------------

-- Hora local de Colombia como timestamp sin zona (para comparar con alerts.received_time).
create or replace function public.nac_now()
returns timestamp
language sql stable
set search_path = ''
as $$ select (now() at time zone 'America/Bogota') $$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.is_active
  );
$$;

create or replace function public.is_connector()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'connector' and p.is_active
  );
$$;

-- ¿El usuario actual puede ver la pestaña `page`? (activo, sin cambio de clave pendiente)
create or replace function public.has_perm(page text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.is_active
      and p.role in ('admin', 'user')
      and not p.must_change_password
      and (p.role = 'admin' or page = any (p.permissions))
  );
$$;

create or replace function public.assert_perm(page text)
returns void
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_perm(page) then
    raise exception 'Sin permiso para esta sección' using errcode = '42501';
  end if;
end;
$$;

-- Extrae "Etiqueta: valor" del cuerpo del correo (misma lógica que el backend Python).
create or replace function public.extract_field(body text, label text)
returns text
language sql immutable
set search_path = ''
as $$
  select nullif(btrim(substring(coalesce(body, '') from '(?i)' || label || ':\s*([^\r\n]+)')), '')
$$;

-- Fila de alerta (como jsonb) -> objeto que espera el frontend (AlertOut / BlockOut).
create or replace function public._alert_json(r jsonb)
returns jsonb
language sql immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r->'id',
    'received_time', r->'received_time',
    'folder', r->'folder',
    'alert', r->'alert',
    'hostname', r->'hostname',
    'ip', r->'ip',
    'mac', r->'mac',
    'user', r->'user',
    'segment', r->'segment',
    'os', coalesce(r->>'os', ''),
    'nic_vendor', coalesce(r->>'nic_vendor', ''),
    'policy_name', public.extract_field(r->>'raw_body_preview', 'Policy Name'),
    'domain', public.extract_field(r->>'raw_body_preview', 'Domain'),
    'gateway', public.extract_field(r->>'raw_body_preview', 'GlobalProtect Gateway'),
    'recurrence', null,
    'has_confirmation', null,
    'confirmation_time', null
  )
$$;

-- Serie por día calendario con ceros en los días sin registros.
create or replace function public._series(p_start timestamp, p_days int, p_folder text)
returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object('label', to_char(d.day, 'YYYY-MM-DD'), 'count', coalesce(c.cnt, 0))
      order by d.day
    ),
    '[]'::jsonb
  )
  from generate_series(p_start, p_start + make_interval(days => p_days - 1), interval '1 day') as d(day)
  left join (
    select date_trunc('day', a.received_time) as day, count(*) as cnt
    from public.alerts a
    where a.received_time >= p_start and (p_folder is null or a.folder = p_folder)
    group by 1
  ) c on c.day = d.day
$$;

-- ---------------------------------------------------------------------
-- Alta automática del perfil al crear un usuario en Auth
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, must_change_password)
  values (new.id, coalesce(new.email, ''), coalesce(new.raw_user_meta_data->>'full_name', ''), true)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Nunca dejar el sistema sin un administrador activo.
create or replace function public.guard_last_admin()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if old.role = 'admin' and old.is_active
     and (tg_op = 'DELETE' or new.role <> 'admin' or not new.is_active) then
    if not exists (
      select 1 from public.profiles p
      where p.role = 'admin' and p.is_active and p.id <> old.id
    ) then
      raise exception 'Debe existir al menos un administrador activo' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_last_admin on public.profiles;
create trigger trg_guard_last_admin
  before update or delete on public.profiles
  for each row execute function public.guard_last_admin();

-- ---------------------------------------------------------------------
-- Seguridad a nivel de fila (RLS)
--   · alerts / sync_state: solo la cuenta "connector" escribe y lee directo.
--     Los demás usuarios consultan SOLO a través de las funciones api_*
--     (que verifican el permiso de cada pestaña).
--   · profiles: cada quien ve el suyo; el admin ve y edita todos.
-- ---------------------------------------------------------------------
alter table public.alerts     enable row level security;
alter table public.profiles   enable row level security;
alter table public.sync_state enable row level security;

revoke all on public.alerts     from anon, authenticated;
revoke all on public.profiles   from anon, authenticated;
revoke all on public.sync_state from anon, authenticated;

grant select, insert, update on public.alerts     to authenticated;
grant select, update         on public.sync_state to authenticated;
grant select                 on public.profiles   to authenticated;
-- El admin solo puede modificar estas columnas (no el correo ni el id).
grant update (full_name, role, permissions, is_active, must_change_password)
  on public.profiles to authenticated;

drop policy if exists alerts_connector on public.alerts;
create policy alerts_connector on public.alerts
  for all to authenticated
  using (public.is_connector()) with check (public.is_connector());

drop policy if exists sync_state_connector on public.sync_state;
create policy sync_state_connector on public.sync_state
  for all to authenticated
  using (public.is_connector()) with check (public.is_connector());

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = auth.uid());

drop policy if exists profiles_select_admin on public.profiles;
create policy profiles_select_admin on public.profiles
  for select to authenticated using (public.is_admin());

drop policy if exists profiles_update_admin on public.profiles;
create policy profiles_update_admin on public.profiles
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
