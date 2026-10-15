-- ============================================================
-- Análisis en UNA llamada: antes el dashboard pedía 4 vistas paginadas de 1000 en 1000 y cada página recalculaba todo
-- (histórico + app, agrupado). Esta función junta los datos UNA vez (CTE materializado) y devuelve los 4 bloques
-- en un solo JSON compacto (arreglos en vez de objetos). Correr DESPUÉS de analisis_detalle.sql. Idempotente.
-- security invoker: respeta RLS (el histórico solo lo ven DH y PMO).
-- ============================================================

create or replace function public.analisis_datos()
returns jsonb language sql stable security invoker set search_path = public as $$
  with h as materialized (
    select no_empleado, nombre, fecha, semana, residente, fraccionamiento, asistencia, proveedor,
           ini_man, fin_man, ini_tar, fin_tar, hrs_dia, hrs_extra
    from public.horas_analisis
  ),
  semanal as (
    select semana, no_empleado, max(nombre) as nombre,
           coalesce(residente, '(sin residente)') as residente, coalesce(fraccionamiento, '(sin frente)') as fraccionamiento,
           max(proveedor) as proveedor, count(*) filter (where asistencia = 'Si') as dias,
           round(sum(hrs_dia), 2) as hrs_dia, round(sum(hrs_extra), 2) as hrs_extra
    from h group by 1, 2, 4, 5
  ),
  dia as (
    select semana, coalesce(residente, '(sin residente)') as residente, coalesce(fraccionamiento, '(sin frente)') as fraccionamiento,
           extract(isodow from fecha)::int as dia, count(*) as jornadas,
           count(*) filter (where hrs_extra > 0) as con_extra, round(sum(hrs_extra), 2) as hrs_extra
    from h where asistencia = 'Si' group by 1, 2, 3, 4
  ),
  salida as (
    select semana, coalesce(residente, '(sin residente)') as residente, coalesce(fraccionamiento, '(sin frente)') as fraccionamiento,
           case
             when coalesce(fin_tar, fin_man) is null then 'sin hora'
             when coalesce(fin_tar, fin_man) <= time '17:30' then 'hasta 17:30'
             when coalesce(fin_tar, fin_man) <= time '18:30' then '17:31–18:30'
             when coalesce(fin_tar, fin_man) <= time '19:30' then '18:31–19:30'
             when coalesce(fin_tar, fin_man) <= time '20:30' then '19:31–20:30'
             else 'después de 20:30'
           end as salida,
           count(*) as jornadas, round(sum(hrs_extra), 2) as hrs_extra
    from h where asistencia = 'Si' and hrs_extra > 0 and extract(isodow from fecha) between 1 and 5
    group by 1, 2, 3, 4
  ),
  alertas as (
    select semana, no_empleado, max(nombre) as nombre, max(residente) as residente, 'Mismo horario toda la semana' as tipo,
           count(*) || ' días con ' || to_char(min(ini_man), 'HH24:MI') || '–' || to_char(min(coalesce(fin_tar, fin_man)), 'HH24:MI')
             || ' y ' || round(sum(hrs_extra), 2) || ' h extra' as detalle
    from h where asistencia = 'Si'
    group by semana, no_empleado
    having count(*) >= 5 and sum(hrs_extra) > 0 and count(distinct (ini_man, fin_man, ini_tar, fin_tar)) = 1
    union all
    select semana, no_empleado, max(nombre), max(residente), 'Más de 15 h extra en la semana',
           round(sum(hrs_extra), 2) || ' h extra en ' || count(*) filter (where asistencia = 'Si') || ' días'
    from h group by semana, no_empleado having sum(hrs_extra) > 15
    union all
    select public.semana_vidusa(b.fecha), b.no_empleado, o.nombre, null, 'Cambio después del cierre',
           'Por ' || coalesce(b.correo, '¿?') || ' el ' || to_char(b.cambiado_en at time zone 'America/Monterrey', 'DD/MM/YYYY HH24:MI')
    from public.registros_bitacora b join public.operadores o using (no_empleado)
    where (b.cambiado_en at time zone 'America/Monterrey') >= (public.inicio_semana_vidusa(b.fecha) + 7) + time '12:00'
  )
  select jsonb_build_object(
    'semanal', coalesce((select jsonb_agg(jsonb_build_array(semana, no_empleado, nombre, residente, fraccionamiento, proveedor, dias, hrs_dia, hrs_extra)) from semanal), '[]'),
    'dia',     coalesce((select jsonb_agg(jsonb_build_array(semana, residente, fraccionamiento, dia, jornadas, con_extra, hrs_extra)) from dia), '[]'),
    'salida',  coalesce((select jsonb_agg(jsonb_build_array(semana, residente, fraccionamiento, salida, jornadas, hrs_extra)) from salida), '[]'),
    'alertas', coalesce((select jsonb_agg(jsonb_build_array(semana, no_empleado, nombre, residente, tipo, detalle)
                                          order by semana desc, no_empleado, tipo) from alertas), '[]')
  );
$$;

revoke execute on function public.analisis_datos() from public, anon;
grant execute on function public.analisis_datos() to authenticated;

-- Verificación (solo lectura): tamaño de cada bloque
-- select jsonb_array_length(d->'semanal'), jsonb_array_length(d->'dia'), jsonb_array_length(d->'salida'), jsonb_array_length(d->'alertas')
--   from (select public.analisis_datos() as d) x;
