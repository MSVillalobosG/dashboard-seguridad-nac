-- =====================================================================
-- NAC Dashboard · 004 · Regla de cumplimiento
-- Ejecutar en el SQL Editor (después de 001, 002 y 003).
--
-- Regla: una alerta CUMPLE solo si llegó una CONFIRMACION DE CUMPLIMIENTO
-- del mismo equipo POSTERIOR a esa alerta. Una confirmación anterior no
-- cuenta, y los correos de confirmación no se marcan a sí mismos.
-- Identificación del equipo: MAC (excepto la genérica de VPN 025041000001) o
-- hostname real; la IP solo si no hay ninguna de las dos.
-- =====================================================================

create or replace function public._strong_keys(p_mac text, p_host text)
returns text[]
language sql immutable
set search_path = ''
as $$
  select array_remove(array[
    case when coalesce(btrim(p_mac), '') <> '' and upper(btrim(p_mac)) <> '025041000001'
         then 'M:' || upper(btrim(p_mac)) end,
    case when not public._is_placeholder_host(p_host)
         then 'H:' || upper(btrim(p_host)) end
  ], null)
$$;

-- Claves con las que se busca la confirmación de una alerta.
create or replace function public._alert_keys(p_mac text, p_ip text, p_host text)
returns text[]
language sql immutable
set search_path = ''
as $$
  select case
    when cardinality(public._strong_keys(p_mac, p_host)) > 0 then public._strong_keys(p_mac, p_host)
    when coalesce(btrim(p_ip), '') <> '' then array['I:' || btrim(p_ip)]
    else array[]::text[]
  end
$$;

-- Claves con las que se indexa una confirmación.
create or replace function public._conf_keys(p_mac text, p_ip text, p_host text)
returns text[]
language sql immutable
set search_path = ''
as $$
  select public._strong_keys(p_mac, p_host)
         || case when coalesce(btrim(p_ip), '') <> '' then array['I:' || btrim(p_ip)] else array[]::text[] end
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
    with conf_keys as (
      select u.k, max(c.received_time) ct
      from public.alerts c
      cross join lateral unnest(public._conf_keys(c.mac, c.ip, c.hostname)) as u(k)
      where c.folder = 'CONFIRMACION DE CUMPLIMIENTO' and c.received_time >= $1
      group by u.k
    )
    select coalesce(jsonb_agg(s.j order by s.rn), '[]'::jsonb)
    from (
      select row_number() over (order by a.%1$I %2$s, a.id desc) rn,
             public._alert_json(to_jsonb(a))
               || jsonb_build_object('has_confirmation', cc.ct is not null, 'confirmation_time', cc.ct) j
      from public.alerts a
      left join lateral (
        select max(ck.ct) ct
        from conf_keys ck
        where a.folder <> 'CONFIRMACION DE CUMPLIMIENTO'
          and ck.k = any (public._alert_keys(a.mac, a.ip, a.hostname))
          and ck.ct >= a.received_time
      ) cc on true
      where %3$s
      order by a.%1$I %2$s, a.id desc
      limit $9 offset $10
    ) s
  $q$, v_col, v_dir, v_where)
    into v_items
    using v_since, v_term, v_machex, nullif(btrim(coalesce(p_folder, '')), ''),
          nullif(btrim(coalesce(p_ip, '')), ''), nullif(upper(btrim(coalesce(p_mac, ''))), ''),
          nullif(btrim(coalesce(p_hostname, '')), ''), nullif(btrim(coalesce(p_user, '')), '');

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

  with conf_keys as (
    select u.k, max(c.received_time) ct
    from public.alerts c
    cross join lateral unnest(public._conf_keys(c.mac, c.ip, c.hostname)) as u(k)
    where c.folder = 'CONFIRMACION DE CUMPLIMIENTO' and c.received_time >= v_since
    group by u.k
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
      'has_confirmation', cc.ct is not null,
      'confirmation_time', cc.ct
    ) order by g.last_seen desc, g.cnt desc), '[]'::jsonb))
  into v_res
  from g
  left join lateral (
    -- Cumple solo si hay una confirmación POSTERIOR a la última alerta del equipo.
    select max(ck.ct) ct
    from conf_keys ck
    where ck.k = any (public._alert_keys(g.mac, g.ip, g.hostname))
      and ck.ct >= g.last_seen
  ) cc on true;

  return v_res;
end;
$$;

-- ---------------------------------------------------------------------
-- Dashboard operativo: mismo criterio de cumplimiento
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

  with conf_keys as (
    select u.k, max(c.received_time) ct
    from public.alerts c
    cross join lateral unnest(public._conf_keys(c.mac, c.ip, c.hostname)) as u(k)
    where c.folder = 'CONFIRMACION DE CUMPLIMIENTO' and c.received_time >= v_since_window
    group by u.k
  ),
  blk as (
    select a.id, a.received_time, a.ip, a.mac, a.hostname, a.segment, a.os, a.nic_vendor,
           public._ident(a.mac, a.ip, a.hostname) k,
           public.extract_field(a.raw_body_preview, 'Policy Name') policy,
           public.extract_field(a.raw_body_preview, 'GlobalProtect Gateway') gateway,
           cc.ct,
           (cc.ct is not null) has_conf
    from public.alerts a
    left join lateral (
      select max(ck.ct) ct
      from conf_keys ck
      where ck.k = any (public._alert_keys(a.mac, a.ip, a.hostname))
        and ck.ct >= a.received_time
    ) cc on true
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

notify pgrst, 'reload schema';
