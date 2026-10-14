-- ============================================================
-- Detalle para el dashboard de Análisis: día de la semana y hora de salida.
-- Correr en Supabase > SQL Editor DESPUÉS de historico_analisis.sql. Idempotente.
-- ============================================================

-- extra por día de la semana (1 = lunes … 7 = domingo)
create or replace view public.analisis_dia with (security_invoker = true) as
  select semana,
         coalesce(residente, '(sin residente)') as residente,
         coalesce(fraccionamiento, '(sin frente)') as fraccionamiento,
         extract(isodow from fecha)::int as dia,
         count(*) as jornadas,
         count(*) filter (where hrs_extra > 0) as con_extra,
         round(sum(hrs_extra), 2) as hrs_extra
  from public.horas_analisis
  where asistencia = 'Si'
  group by 1, 2, 3, 4;

-- de lunes a viernes, en los días con extra: a qué hora salieron
create or replace view public.analisis_salida with (security_invoker = true) as
  select semana,
         coalesce(residente, '(sin residente)') as residente,
         coalesce(fraccionamiento, '(sin frente)') as fraccionamiento,
         case
           when coalesce(fin_tar, fin_man) is null then 'sin hora'
           when coalesce(fin_tar, fin_man) <= time '17:30' then 'hasta 17:30'
           when coalesce(fin_tar, fin_man) <= time '18:30' then '17:31–18:30'
           when coalesce(fin_tar, fin_man) <= time '19:30' then '18:31–19:30'
           when coalesce(fin_tar, fin_man) <= time '20:30' then '19:31–20:30'
           else 'después de 20:30'
         end as salida,
         count(*) as jornadas,
         round(sum(hrs_extra), 2) as hrs_extra
  from public.horas_analisis
  where asistencia = 'Si' and hrs_extra > 0 and extract(isodow from fecha) between 1 and 5
  group by 1, 2, 3, 4;

grant select on public.analisis_dia, public.analisis_salida to authenticated;
