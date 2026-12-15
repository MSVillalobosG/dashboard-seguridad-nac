-- =====================================================================
-- NAC Dashboard · 002 · Funciones de API (RPC)
-- Ejecutar DESPUÉS de 001_schema.sql, en el SQL Editor de Supabase.
-- Reproducen los endpoints del backend FastAPI (mismas formas JSON).
-- Cada función valida el permiso de la pestaña correspondiente.
-- =====================================================================

-- Identidad de un equipo: MAC -> IP -> hostname (en mayúsculas).
create or replace function public._ident(p_mac text, p_ip text, p_host text)
returns text
language sql immutable
set search_path = ''
as $$ select upper(coalesce(nullif(p_mac, ''), nullif(p_ip, ''), nullif(p_host, ''), '')) $$;

create or replace function public._is_placeholder_host(p_host text)
returns boolean
language sql immutable
set search_path = ''
as $$ select coalesce(btrim(p_host), '') = '' or upper(btrim(p_host)) in ('IRRESOLVABLE', 'UNKNOWN', 'DESCONOCIDO') $$;

-- ---------------------------------------------------------------------
-- Dashboard principal
-- ---------------------------------------------------------------------
create or replace function public.api_dashboard(
  p_days int default 7,
  p_top_days int default null,
  p_severity text default null
)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_days  int  := greatest(1, least(coalesce(p_days, 7), 90));
  v_sev   text := nullif(btrim(coalesce(p_severity, '')), '');
  v_since timestamp := case when p_top_days is null then null
                       else public.nac_now() - make_interval(days => greatest(1, least(p_top_days, 365))) end;
  v_start timestamp := date_trunc('day', public.nac_now()) - make_interval(days => v_days - 1);
  v_res   jsonb;
begin
  perform public.assert_perm('dashboard');

  select jsonb_build_object(
    'total_alerts', (select count(*) from public.alerts),
    'top_alerts', (
      select coalesce(jsonb_agg(jsonb_build_object('label', t.alert, 'count', t.c, 'severity', t.f) order by t.c desc, t.alert), '[]'::jsonb)
      from (
        select a.alert, count(*) c, min(a.folder) f
        from public.alerts a
        where (v_since is null or a.received_time >= v_since)
          and (v_sev is null or a.folder = v_sev)
        group by a.alert order by count(*) desc, a.alert limit 12
      ) t
    ),
    'top_reincidences', (
      select coalesce(jsonb_agg(jsonb_build_object('label', t.hostname, 'count', t.c) order by t.c desc, t.hostname), '[]'::jsonb)
      from (
        select hostname, count(*) c from public.alerts
        where hostname <> '' group by hostname order by count(*) desc, hostname limit 10
      ) t
    ),
    'severity_breakdown', (
      select coalesce(jsonb_agg(jsonb_build_object('label', t.folder, 'count', t.c) order by t.c desc, t.folder), '[]'::jsonb)
      from (select folder, count(*) c from public.alerts group by folder) t
    ),
    'latest_blocks', (
      select coalesce(jsonb_agg(public._alert_json(to_jsonb(t)) order by t.received_time desc, t.id desc), '[]'::jsonb)
      from (
        select * from public.alerts where folder = 'EVENTO DE BLOQUEO'
        order by received_time desc, id desc limit 12
      ) t
    ),
    'alerts_by_day', public._series(v_start, v_days, v_sev),
    'blocks_by_day', public._series(v_start, v_days, 'EVENTO DE BLOQUEO'),
    'hosts_with_reincidence', (
      select count(*) from (
        select hostname from public.alerts where hostname <> ''
        group by hostname having count(*) >= 2
      ) h
    )
  ) into v_res;

  return v_res;
end;
$$;

-- ---------------------------------------------------------------------
-- Dashboard operativo (bloqueos sin confirmar, KPIs, calidad de datos)
-- ---------------------------------------------------------------------
create or replace function public.api_dashboard_ops(
  p_days int default 7,
  p_pending_hours int default 48,
  p_limit int default 100
)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_now           timestamp := public.nac_now();
  v_days          int := least(greatest(coalesce(p_days, 7), 1), 56);
  v_pending_hours int := least(greatest(coalesce(p_pending_hours, 48), 1), 168);
  v_limit         int := least(greatest(coalesce(p_limit, 100), 1), 500);
  v_since_window  timestamp;
  v_since_pending timestamp;
  v_res           jsonb;
begin
  perform public.assert_perm('dashboard');

  v_since_window  := v_now - make_interval(days => v_days);
  v_since_pending := v_now - make_interval(hours => v_pending_hours);

  with conf as (
    select public._ident(mac, ip, hostname) k, max(received_time) ct
    from public.alerts
    where received_time >= v_since_window and folder = 'CONFIRMACION DE CUMPLIMIENTO'
    group by 1
    having public._ident(mac, ip, hostname) <> ''
  ),
  blk as (
    select a.id, a.received_time, a.ip, a.mac, a.hostname, a.segment, a.os, a.nic_vendor,
           public._ident(a.mac, a.ip, a.hostname) k,
           public.extract_field(a.raw_body_preview, 'Policy Name') policy,
           public.extract_field(a.raw_body_preview, 'GlobalProtect Gateway') gateway,
           c.ct,
           (public._ident(a.mac, a.ip, a.hostname) <> '' and c.ct is not null and c.ct >= a.received_time) has_conf
    from public.alerts a
    left join conf c on c.k = public._ident(a.mac, a.ip, a.hostname)
    where a.received_time >= v_since_window and a.folder = 'EVENTO DE BLOQUEO'
  ),
  mins as (
    select array_agg(greatest(0, floor(extract(epoch from (ct - received_time)) / 60))::int order by
             greatest(0, floor(extract(epoch from (ct - received_time)) / 60))::int) arr
    from blk where has_conf
  ),
  kpi as (
    select count(*) total,
           count(*) filter (where has_conf) confirmed
    from blk
  ),
  pend as (
    select b.*, case when b.k = '' then '__EVENT_' || b.id else b.k end gk
    from blk b where b.received_time >= v_since_pending
  ),
  grp as (
    select gk,
           count(*) rec,
           bool_or(has_conf) conf,
           max(received_time) received_time,
           (array_agg(ip order by received_time desc) filter (where ip <> ''))[1] ip,
           (array_agg(mac order by received_time desc) filter (where mac <> ''))[1] mac,
           (array_agg(hostname order by received_time desc) filter (where hostname <> ''))[1] hostname,
           (array_agg(segment order by received_time desc) filter (where segment <> ''))[1] segment,
           (array_agg(os order by received_time desc) filter (where coalesce(os, '') <> ''))[1] os,
           (array_agg(nic_vendor order by received_time desc) filter (where coalesce(nic_vendor, '') <> ''))[1] nic_vendor,
           (array_agg(policy order by received_time desc) filter (where policy is not null))[1] policy,
           (array_agg(gateway order by received_time desc) filter (where gateway is not null))[1] gateway
    from pend group by gk
  ),
  open_groups as (
    select g.*, greatest(0, floor(extract(epoch from (v_now - g.received_time)) / 60))::int age_minutes
    from grp g where not g.conf
  ),
  dq as (
    select count(*) total,
           count(*) filter (where btrim(segment) <> '') seg,
           count(*) filter (where btrim(hostname) <> '') host,
           count(*) filter (where btrim(ip) <> '') ipc,
           count(*) filter (where btrim(mac) <> '') macc,
           count(*) filter (where btrim(coalesce(os, '')) <> '') osc,
           count(*) filter (where btrim(coalesce(nic_vendor, '')) <> '') nic
    from public.alerts
    where received_time >= v_since_window and folder <> 'CONFIRMACION DE CUMPLIMIENTO'
  )
  select jsonb_build_object(
    'kpis', jsonb_build_object(
      'window_days', v_days,
      'pending_hours', v_pending_hours,
      'total_blocks_window', (select total from kpi),
      'confirmed_blocks_window', (select confirmed from kpi),
      'confirm_rate_window', (select case when total > 0 then confirmed::float8 / total else 0 end from kpi),
      'backlog_pending', (select count(*) from pend where not has_conf),
      'backlog_over_24h', (select count(*) from pend where not has_conf and received_time < v_now - interval '24 hours'),
      'backlog_over_48h', (select count(*) from pend where not has_conf and received_time < v_now - interval '48 hours'),
      'p50_time_to_confirm_minutes', (select arr[round((array_length(arr, 1) - 1) * 0.50)::int + 1] from mins),
      'p90_time_to_confirm_minutes', (select arr[round((array_length(arr, 1) - 1) * 0.90)::int + 1] from mins)
    ),
    'top_segments_pending', (
      select coalesce(jsonb_agg(jsonb_build_object('label', s.seg, 'count', s.c) order by s.c desc, s.seg), '[]'::jsonb)
      from (
        select coalesce(nullif(btrim(segment), ''), '(Sin segmento)') seg, count(*) c
        from open_groups group by 1 order by count(*) desc, 1 limit 10
      ) s
    ),
    'pending_blocks', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'received_time', p.received_time,
        'age_minutes', p.age_minutes,
        'recurrence', p.rec,
        'ip', coalesce(p.ip, ''),
        'mac', coalesce(p.mac, ''),
        'hostname', coalesce(p.hostname, ''),
        'segment', coalesce(p.segment, ''),
        'policy_name', p.policy,
        'os', coalesce(p.os, ''),
        'nic_vendor', coalesce(p.nic_vendor, ''),
        'gateway', p.gateway
      ) order by p.age_minutes desc, p.rec desc), '[]'::jsonb)
      from (select * from open_groups order by age_minutes desc, rec desc limit v_limit) p
    ),
    'data_quality', (
      select jsonb_build_object(
        'window_days', v_days,
        'total_rows', total,
        'pct_with_segment',    case when total > 0 then seg::float8  / total else 0 end,
        'pct_with_hostname',   case when total > 0 then host::float8 / total else 0 end,
        'pct_with_ip',         case when total > 0 then ipc::float8  / total else 0 end,
        'pct_with_mac',        case when total > 0 then macc::float8 / total else 0 end,
        'pct_with_os',         case when total > 0 then osc::float8  / total else 0 end,
        'pct_with_nic_vendor', case when total > 0 then nic::float8  / total else 0 end
      ) from dq
    )
  ) into v_res;

  return v_res;
end;
$$;

-- ---------------------------------------------------------------------
-- Buscador
-- ---------------------------------------------------------------------
create or replace function public.api_search(
  p_ip text default null,
  p_mac text default null,
  p_hostname text default null,
  p_user text default null,
  p_q text default null,
  p_folder text default null,
  p_sort_by text default 'received_time',
  p_sort_dir text default 'desc',
  p_days int default 7,
  p_limit int default 200,
  p_offset int default 0
)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_since  timestamp := public.nac_now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 90)));
  v_limit  int := least(greatest(coalesce(p_limit, 200), 1), 1000);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_term   text := nullif(btrim(coalesce(p_q, '')), '');
  v_machex text := null;
  v_col    text;
  v_dir    text := case when lower(coalesce(p_sort_dir, '')) = 'asc' then 'asc' else 'desc' end;
  v_where  text;
  v_total  bigint;
  v_items  jsonb;
begin
  perform public.assert_perm('search');

  v_col := case when p_sort_by in ('received_time','hostname','ip','mac','user','os','nic_vendor','alert','segment','folder')
                then p_sort_by else 'received_time' end;

  -- Solo tratar el texto como MAC si parece una MAC (hex y separadores).
  if v_term is not null and v_term ~ '^[0-9A-Fa-f:.\-]+$' then
    v_machex := upper(regexp_replace(v_term, '[^0-9A-Fa-f]', '', 'g'));
    if length(v_machex) < 4 then v_machex := null; end if;
  end if;

  v_where := $w$
    a.received_time >= $1
    and ($2 is null or a.ip ilike '%' || $2 || '%' or a.hostname ilike '%' || $2 || '%'
         or a."user" ilike '%' || $2 || '%' or a.alert ilike '%' || $2 || '%'
         or ($3 is not null and a.mac ilike '%' || $3 || '%'))
    and ($4 is null or a.folder = $4)
    and ($5 is null or a.ip ilike '%' || $5 || '%')
    and ($6 is null or a.mac ilike '%' || $6 || '%')
    and ($7 is null or a.hostname ilike '%' || $7 || '%')
    and ($8 is null or a."user" ilike '%' || $8 || '%')
  $w$;

  execute 'select count(*) from public.alerts a where ' || v_where
    into v_total
    using v_since, v_term, v_machex, nullif(btrim(coalesce(p_folder, '')), ''),
          nullif(btrim(coalesce(p_ip, '')), ''), nullif(upper(btrim(coalesce(p_mac, ''))), ''),
          nullif(btrim(coalesce(p_hostname, '')), ''), nullif(btrim(coalesce(p_user, '')), '');

  execute format($q$
    with conf as (
      select public._ident(mac, ip, hostname) k, max(received_time) ct
      from public.alerts
      where received_time >= $1 and folder = 'CONFIRMACION DE CUMPLIMIENTO'
      group by 1 having public._ident(mac, ip, hostname) <> ''
    )
    select coalesce(jsonb_agg(s.j order by s.rn), '[]'::jsonb)
    from (
      select row_number() over (order by a.%1$I %2$s, a.id desc) rn,
             public._alert_json(to_jsonb(a))
               || jsonb_build_object('has_confirmation', c.ct is not null, 'confirmation_time', c.ct) j
      from public.alerts a
      left join conf c on c.k = public._ident(a.mac, a.ip, a.hostname)
      where %3$s
      order by a.%1$I %2$s, a.id desc
      limit $9 offset $10
    ) s
  $q$, v_col, v_dir, v_where)
    into v_items
    using v_since, v_term, v_machex, nullif(btrim(coalesce(p_folder, '')), ''),
          nullif(btrim(coalesce(p_ip, '')), ''), nullif(upper(btrim(coalesce(p_mac, ''))), ''),
          nullif(btrim(coalesce(p_hostname, '')), ''), nullif(btrim(coalesce(p_user, '')), ''),
          v_limit, v_offset;

  return jsonb_build_object('total', v_total, 'items', v_items);
end;
$$;

-- ---------------------------------------------------------------------
-- Reincidencias
-- ---------------------------------------------------------------------
create or replace function public.api_reincidences(p_days int default 2)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_since timestamp := public.nac_now() - make_interval(days => greatest(1, least(coalesce(p_days, 2), 56)));
  v_res   jsonb;
begin
  perform public.assert_perm('reincidences');

  with conf as (
    select public._ident(mac, ip, hostname) k, max(received_time) ct
    from public.alerts
    where received_time >= v_since and folder = 'CONFIRMACION DE CUMPLIMIENTO'
    group by 1 having public._ident(mac, ip, hostname) <> ''
  ),
  rows_ as (
    select a.*,
           case when public._ident(a.mac, a.ip, a.hostname) = '' then '__EVENT_' || a.id
                else public._ident(a.mac, a.ip, a.hostname) end gk
    from public.alerts a
    where a.received_time >= v_since
      and a.folder <> 'EVENTO DE BLOQUEO'
      and a.folder <> 'CONFIRMACION DE CUMPLIMIENTO'
  ),
  g as (
    select gk,
           count(*) cnt,
           max(received_time) last_seen,
           coalesce((array_agg(hostname order by received_time desc)
                       filter (where not public._is_placeholder_host(hostname)))[1],
                    (array_agg(hostname order by received_time desc))[1]) hostname,
           (array_agg(ip order by received_time desc) filter (where ip <> ''))[1] ip,
           (array_agg(mac order by received_time desc) filter (where mac <> ''))[1] mac,
           (array_agg("user" order by received_time desc) filter (where "user" <> ''))[1] usr,
           (array_agg(segment order by received_time desc) filter (where segment <> ''))[1] segment,
           (array_agg(alert order by received_time desc) filter (where alert <> ''))[1] alert,
           (array_agg(assigned_labels order by received_time desc) filter (where assigned_labels <> ''))[1] labels
    from rows_ group by gk
  )
  select jsonb_build_object('items', coalesce(jsonb_agg(jsonb_build_object(
      'hostname', coalesce(g.hostname, ''),
      'ip', coalesce(g.ip, ''),
      'user', coalesce(g.usr, 'User'),
      'mac', coalesce(g.mac, ''),
      'segment', coalesce(g.segment, ''),
      'alert', coalesce(g.alert, ''),
      'alert_count', g.cnt,
      'assigned_labels', g.labels,
      'last_seen', g.last_seen,
      'has_confirmation', c.ct is not null,
      'confirmation_time', c.ct
    ) order by g.last_seen desc, g.cnt desc), '[]'::jsonb))
  into v_res
  from g left join conf c on c.k = g.gk;

  return v_res;
end;
$$;

-- ---------------------------------------------------------------------
-- Bloqueos de hoy (con cumplimiento)
-- ---------------------------------------------------------------------
create or replace function public.api_blocks_today()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_start timestamp := date_trunc('day', public.nac_now());
  v_res   jsonb;
begin
  perform public.assert_perm('blocks');

  with b as (
    select a.*,
           case when public._ident(a.mac, a.ip, a.hostname) = '' then '__EVENT_' || a.id
                else public._ident(a.mac, a.ip, a.hostname) end gk,
           public.extract_field(a.raw_body_preview, 'Policy Name') policy,
           public.extract_field(a.raw_body_preview, 'Domain') domain,
           public.extract_field(a.raw_body_preview, 'GlobalProtect Gateway') gateway
    from public.alerts a
    where a.folder = 'EVENTO DE BLOQUEO' and a.received_time >= v_start
  ),
  g as (
    select gk,
           count(*) cnt,
           max(received_time) received_time,
           (array_agg(folder order by received_time desc))[1] folder,
           (array_agg(alert order by received_time desc))[1] alert,
           coalesce((array_agg(hostname order by received_time desc)
                       filter (where not public._is_placeholder_host(hostname)))[1],
                    (array_agg(hostname order by received_time desc))[1]) hostname,
           (array_agg(ip order by received_time desc) filter (where ip <> ''))[1] ip,
           (array_agg(mac order by received_time desc) filter (where mac <> ''))[1] mac,
           (array_agg("user" order by received_time desc) filter (where "user" <> ''))[1] usr,
           (array_agg(segment order by received_time desc) filter (where segment <> ''))[1] segment,
           (array_agg(os order by received_time desc) filter (where coalesce(os, '') <> ''))[1] os,
           (array_agg(nic_vendor order by received_time desc) filter (where coalesce(nic_vendor, '') <> ''))[1] nic_vendor,
           (array_agg(policy order by received_time desc) filter (where policy is not null))[1] policy,
           (array_agg(domain order by received_time desc) filter (where domain is not null))[1] domain,
           (array_agg(gateway order by received_time desc) filter (where gateway is not null))[1] gateway
    from b group by gk
  ),
  -- Claves con las que se puede asociar una confirmación a un equipo.
  -- La MAC 025041000001 la comparten todos los equipos por VPN: no identifica a nadie.
  gk_keys as (
    select g.gk, k
    from g,
    lateral (
      select unnest(
        case
          when cardinality(strong) > 0 then strong
          when coalesce(g.ip, '') <> '' then array['I:' || btrim(g.ip)]
          else array[]::text[]
        end
      ) k
      from (
        select array_remove(array[
          case when coalesce(g.mac, '') <> '' and upper(btrim(g.mac)) <> '025041000001'
               then 'M:' || upper(btrim(g.mac)) end,
          case when not public._is_placeholder_host(g.hostname)
               then 'H:' || upper(btrim(g.hostname)) end
        ], null) strong
      ) s
    ) kk
  ),
  conf_keys as (
    select k, max(ct) ct from (
      select c.received_time ct, unnest(array_remove(array[
        case when coalesce(c.mac, '') <> '' and upper(btrim(c.mac)) <> '025041000001'
             then 'M:' || upper(btrim(c.mac)) end,
        case when not public._is_placeholder_host(c.hostname)
             then 'H:' || upper(btrim(c.hostname)) end,
        case when coalesce(c.ip, '') <> '' then 'I:' || btrim(c.ip) end
      ], null)) k
      from public.alerts c
      where c.folder = 'CONFIRMACION DE CUMPLIMIENTO' and c.received_time >= v_start
    ) x group by k
  ),
  best as (
    select gk_keys.gk, max(ck.ct) ct
    from gk_keys
    join g on g.gk = gk_keys.gk
    join conf_keys ck on ck.k = gk_keys.k and ck.ct >= g.received_time
    group by gk_keys.gk
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', 0,
      'received_time', g.received_time,
      'folder', g.folder,
      'alert', g.alert,
      'hostname', coalesce(g.hostname, ''),
      'ip', coalesce(g.ip, ''),
      'mac', coalesce(g.mac, ''),
      'user', coalesce(g.usr, 'User'),
      'segment', coalesce(g.segment, ''),
      'os', coalesce(g.os, ''),
      'nic_vendor', coalesce(g.nic_vendor, ''),
      'policy_name', g.policy,
      'domain', g.domain,
      'gateway', g.gateway,
      'recurrence', g.cnt,
      'has_confirmation', bs.ct is not null,
      'confirmation_time', bs.ct
    ) order by g.received_time desc), '[]'::jsonb)
  into v_res
  from g left join best bs on bs.gk = g.gk;

  return v_res;
end;
$$;

-- ---------------------------------------------------------------------
-- Sincronización con Outlook (pestaña "Actualizar")
-- ---------------------------------------------------------------------
create or replace function public.api_request_sync(p_days int default 7)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.assert_perm('update');
  update public.sync_state
     set requested_at = now(),
         requested_days = greatest(1, least(coalesce(p_days, 7), 56))
   where id = 1;
  return public.api_sync_status();
end;
$$;

create or replace function public.api_sync_status()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  s public.sync_state;
begin
  perform public.assert_perm('update');
  select * into s from public.sync_state where id = 1;
  return jsonb_build_object(
    'last_run_at', s.last_run_at,
    'last_status', s.last_status,
    'last_processed', s.last_processed,
    'last_error', s.last_error,
    'requested_at', s.requested_at,
    'requested_days', s.requested_days,
    'connector_online', coalesce(s.connector_seen_at > now() - interval '3 minutes', false),
    'connector_seen_at', s.connector_seen_at,
    'pending', s.requested_at is not null and (s.last_run_at is null or s.requested_at > s.last_run_at)
  );
end;
$$;

-- Estado general (para el indicador de conexión del encabezado). Cualquier usuario activo.
create or replace function public.api_health()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  s public.sync_state;
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  select * into s from public.sync_state where id = 1;
  return jsonb_build_object(
    'ok', true,
    'ts', now(),
    'last_sync', s.last_run_at,
    'connector_online', coalesce(s.connector_seen_at > now() - interval '3 minutes', false)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- Utilidades de sesión
-- ---------------------------------------------------------------------
create or replace function public.api_touch_login()
returns void
language sql security definer
set search_path = ''
as $$ update public.profiles set last_login = now() where id = auth.uid() $$;

-- El usuario ya cambió su clave temporal: libera el acceso a las pestañas.
create or replace function public.api_password_changed()
returns void
language sql security definer
set search_path = ''
as $$ update public.profiles set must_change_password = false where id = auth.uid() $$;

-- ---------------------------------------------------------------------
-- Permisos de ejecución: solo usuarios autenticados (nunca anónimos)
-- ---------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'api_dashboard(int,int,text)',
    'api_dashboard_ops(int,int,int)',
    'api_search(text,text,text,text,text,text,text,text,int,int,int)',
    'api_reincidences(int)',
    'api_blocks_today()',
    'api_request_sync(int)',
    'api_sync_status()',
    'api_health()',
    'api_touch_login()',
    'api_password_changed()',
    'has_perm(text)',
    'is_admin()',
    'is_connector()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
