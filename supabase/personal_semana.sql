-- ============================================================
-- Personal POR SEMANA Vidusa (jueves a miércoles). Correr DESPUÉS de integridad.sql (usa semana_vidusa). Idempotente.
--
-- DH sube el Excel de personal cada jueves/viernes y esa lista vale para ESA semana. Captura solo muestra a la gente
-- de la lista de la semana: si es jueves y DH aún no la sube, Captura no muestra a nadie.
-- La tabla operadores sigue siendo el catálogo (nombre, proveedor); operadores_semana dice quién trabaja qué semana.
-- ============================================================

create table if not exists public.operadores_semana (
  semana text not null,                                   -- etiqueta YYWW (semana_vidusa), p. ej. 2642
  no_empleado integer not null references public.operadores(no_empleado) on delete cascade,
  cargado_por uuid default auth.uid(),
  cargado_en timestamptz not null default now(),
  primary key (semana, no_empleado)
);

alter table public.operadores_semana enable row level security;
drop policy if exists op_semana_select on public.operadores_semana;
drop policy if exists op_semana_ins on public.operadores_semana;
drop policy if exists op_semana_del on public.operadores_semana;
create policy op_semana_select on public.operadores_semana for select to authenticated using (true);
create policy op_semana_ins on public.operadores_semana for insert to authenticated
  with check (public.mi_rol() in ('dh', 'pmo'));
create policy op_semana_del on public.operadores_semana for delete to authenticated
  using (public.mi_rol() in ('dh', 'pmo'));

-- Semanas pasadas: su lista = quien ya tenía filas en Captura (así no se pierde a nadie de lo ya capturado).
-- La semana en curso NO se siembra: la carga DH.
insert into public.operadores_semana (semana, no_empleado, cargado_por)
select distinct public.semana_vidusa(r.fecha), r.no_empleado, null::uuid
from public.registros r
where r.fecha < public.inicio_semana_vidusa(public.hoy_mty()::date)
on conflict do nothing;

-- generar_semana: crea las filas de captura SOLO para el personal de esa semana y quita las filas vacías
-- (sin asistencia ni horario) de quien no está en la lista. Nunca borra algo capturado.
create or replace function public.generar_semana(p_semana text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if coalesce(public.mi_rol(), '') not in ('obra', 'pmo') then
    raise exception 'Tu puesto no captura horas';
  end if;
  delete from public.registros r
  using public.semanas s
  where s.semana = p_semana and r.fecha = s.fecha
    and r.asistencia is null and r.ini_man is null and r.fin_man is null and r.ini_tar is null and r.fin_tar is null
    and coalesce(btrim(r.fraccionamientos), '') = '' and coalesce(btrim(r.residente), '') = ''
    and not exists (select 1 from public.operadores_semana os
                    where os.semana = public.semana_vidusa(r.fecha) and os.no_empleado = r.no_empleado);
  insert into public.registros (no_empleado, fecha, proveedor)
  select o.no_empleado, s.fecha, o.proveedor
  from public.semanas s
  join public.operadores_semana os on os.semana = public.semana_vidusa(s.fecha)
  join public.operadores o on o.no_empleado = os.no_empleado
  where s.semana = p_semana
  on conflict (no_empleado, fecha) do nothing;
  get diagnostics n = row_count;
  return n;
end; $$;

-- Verificación (solo lectura): personal por semana
-- select semana, count(*) from public.operadores_semana group by 1 order by 1 desc limit 5;
