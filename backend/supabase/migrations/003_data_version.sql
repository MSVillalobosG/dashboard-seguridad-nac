-- =====================================================================
-- NAC Dashboard · 003 · Versión de datos
-- Ejecutar en el SQL Editor (después de 001 y 002).
-- La web pregunta solo "¿cuál es el último id?" (consulta mínima) y vuelve a
-- pedir los datos únicamente cuando ese número cambió.
-- =====================================================================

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
    'connector_online', coalesce(s.connector_seen_at > now() - interval '3 minutes', false),
    'data_version', (select coalesce(max(id), 0) from public.alerts)
  );
end;
$$;

notify pgrst, 'reload schema';
