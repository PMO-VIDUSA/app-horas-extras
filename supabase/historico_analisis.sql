-- ============================================================
-- Histórico de horas extra (libros «T.E OPERADORES DE MAQUINARIA») + vistas para el dashboard.
-- Correr en Supabase > SQL Editor DESPUÉS de integridad.sql (usa semana_vidusa y semana_cerrada). Idempotente.
--
--   historico_horas : lo que ya se pagó antes de la app, TAL COMO VIENE en los libros (no se recalcula).
--                     Lo carga un PMO desde la pestaña Histórico. Una fila por operador y día.
--   horas_analisis  : histórico + lo capturado en la app (si un día existe en ambos, gana la app).
--   analisis_semanal: horas por semana, operador, residente y frente (lo que lee el dashboard).
--   alertas_horas   : señales de horas sospechosas.
-- Lo ven DH y PMO.
-- ============================================================

create table if not exists public.historico_horas (
  no_empleado integer not null,
  fecha date not null,
  semana text not null,
  nombre text,
  fraccionamiento text,
  residente text,
  asistencia text,
  proveedor text,
  ini_man time, fin_man time, ini_tar time, fin_tar time,
  hrs_dia numeric(8,2),
  hrs_extra numeric(8,2),
  libro text,
  importado_en timestamptz not null default now(),
  primary key (no_empleado, fecha)
);
create index if not exists historico_horas_semana_idx on public.historico_horas (semana);

alter table public.historico_horas enable row level security;
drop policy if exists historico_select on public.historico_horas;
drop policy if exists historico_pmo on public.historico_horas;
create policy historico_select on public.historico_horas for select to authenticated
  using (public.mi_rol() in ('dh', 'pmo'));
create policy historico_pmo on public.historico_horas for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

-- ---------- histórico + app ----------
create or replace view public.horas_analisis with (security_invoker = true) as
  select r.no_empleado, o.nombre, r.fecha, public.semana_vidusa(r.fecha) as semana,
         nullif(btrim(r.fraccionamientos), '') as fraccionamiento, nullif(btrim(r.residente), '') as residente,
         r.asistencia, r.proveedor, r.ini_man, r.fin_man, r.ini_tar, r.fin_tar,
         coalesce(r.hrs_dia, 0) as hrs_dia, coalesce(r.hrs_extra, 0) as hrs_extra, 'app'::text as origen
  from public.registros r join public.operadores o using (no_empleado)
  where r.asistencia is not null
  union all
  select h.no_empleado, h.nombre, h.fecha, h.semana,
         nullif(btrim(h.fraccionamiento), ''), nullif(btrim(h.residente), ''),
         h.asistencia, h.proveedor, h.ini_man, h.fin_man, h.ini_tar, h.fin_tar,
         coalesce(h.hrs_dia, 0), coalesce(h.hrs_extra, 0), 'historico'
  from public.historico_horas h
  where not exists (select 1 from public.registros r
                    where r.no_empleado = h.no_empleado and r.fecha = h.fecha and r.asistencia is not null);

-- ---------- lo que lee el dashboard: una fila por semana x operador x residente x frente ----------
create or replace view public.analisis_semanal with (security_invoker = true) as
  select semana, no_empleado, max(nombre) as nombre,
         coalesce(residente, '(sin residente)') as residente,
         coalesce(fraccionamiento, '(sin frente)') as fraccionamiento,
         max(proveedor) as proveedor,
         count(*) filter (where asistencia = 'Si') as dias,
         round(sum(hrs_dia), 2) as hrs_dia,
         round(sum(hrs_extra), 2) as hrs_extra,
         round(sum(hrs_extra) filter (where extract(isodow from fecha) = 7), 2) as hrs_extra_domingo,
         count(*) filter (where hrs_extra > 0) as dias_con_extra
  from public.horas_analisis
  group by 1, 2, 4, 5;

-- ---------- alertas: señales para revisar, no acusaciones ----------
create or replace view public.alertas_horas with (security_invoker = true) as
  -- 1) mismo horario todos los días de la semana, con horas extra: típico de «copiar y pegar»
  select semana, no_empleado, max(nombre) as nombre, max(residente) as residente,
         'Mismo horario toda la semana' as tipo,
         count(*) || ' días con ' || to_char(min(ini_man), 'HH24:MI') || '–' || to_char(min(coalesce(fin_tar, fin_man)), 'HH24:MI')
           || ' y ' || round(sum(hrs_extra), 2) || ' h extra' as detalle,
         round(sum(hrs_extra), 2) as hrs_extra
  from public.horas_analisis
  where asistencia = 'Si'
  group by semana, no_empleado
  having count(*) >= 5 and sum(hrs_extra) > 0
     and count(distinct (ini_man, fin_man, ini_tar, fin_tar)) = 1
  union all
  -- 2) más de 15 h extra en una semana
  select semana, no_empleado, max(nombre), max(residente), 'Más de 15 h extra en la semana',
         round(sum(hrs_extra), 2) || ' h extra en ' || count(*) filter (where asistencia = 'Si') || ' días',
         round(sum(hrs_extra), 2)
  from public.horas_analisis
  group by semana, no_empleado
  having sum(hrs_extra) > 15
  union all
  -- 3) horario modificado después del cierre de la semana (solo lo capturado en la app)
  select public.semana_vidusa(b.fecha), b.no_empleado, o.nombre, null, 'Cambio después del cierre',
         'Por ' || coalesce(b.correo, '¿?') || ' el ' || to_char(b.cambiado_en at time zone 'America/Monterrey', 'DD/MM/YYYY HH24:MI'),
         (b.despues ->> 'hrs_extra')::numeric
  from public.registros_bitacora b join public.operadores o using (no_empleado)
  where (b.cambiado_en at time zone 'America/Monterrey') >= (public.inicio_semana_vidusa(b.fecha) + 7) + time '12:00';

grant select on public.horas_analisis, public.analisis_semanal, public.alertas_horas to authenticated;

-- Verificación (solo lectura), después de importar:
-- select origen, count(*), min(fecha), max(fecha), sum(hrs_extra) from public.horas_analisis group by 1;
