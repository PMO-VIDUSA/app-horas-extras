-- ============================================================
-- Jornada normal según el día (antes: 8.5 h todos los días). Correr en Supabase > SQL Editor. Idempotente.
--   Lunes a viernes : 8.5 h  -> extra = lo que pase de 8.5
--   Sábado          : 5.5 h  -> extra = lo que pase de 5.5
--   Domingo         : 0 h    -> extra = todas las horas trabajadas
-- Las ventanas de mañana/tarde (07:00–13:30 y 01:00–23:00) no cambian.
-- ============================================================

create or replace function public.jornada_normal(p_fecha date)
returns numeric language sql immutable as $$
  select case extract(isodow from p_fecha) when 6 then 5.5 when 7 then 0 else 8.5 end;
$$;

create or replace function public.calcular_horas()
returns trigger language plpgsql as $$
begin
  new.hrs_man := null; new.hrs_tar := null; new.hrs_dia := null; new.hrs_extra := null;
  if new.asistencia = 'Si' then
    if new.ini_man is not null and new.fin_man is not null then
      new.hrs_man := greatest(0, round(extract(epoch from
        (least(new.fin_man, time '13:30') - greatest(new.ini_man, time '07:00')))::numeric / 3600, 4));
    end if;
    if new.ini_tar is not null and new.fin_tar is not null then
      new.hrs_tar := greatest(0, round(extract(epoch from
        (least(new.fin_tar, time '23:00') - greatest(new.ini_tar, time '01:00')))::numeric / 3600, 4));
    end if;
    if new.hrs_man is not null or new.hrs_tar is not null then
      new.hrs_dia   := coalesce(new.hrs_man, 0) + coalesce(new.hrs_tar, 0);
      new.hrs_extra := greatest(0, new.hrs_dia - public.jornada_normal(new.fecha));
    end if;
  else
    new.ini_man := null; new.fin_man := null; new.ini_tar := null; new.fin_tar := null;
  end if;
  new.actualizado_por := auth.uid();
  new.actualizado_en  := now();
  return new;
end; $$;

-- Recalcula lo YA capturado en sábado y domingo. Se hace sin el trigger para no borrar quién lo capturó
-- (el trigger pondría actualizado_por = nulo al correr desde el SQL Editor).
alter table public.registros disable trigger registros_calcular;
update public.registros
   set hrs_extra = greatest(0, hrs_dia - public.jornada_normal(fecha))
 where hrs_dia is not null and extract(isodow from fecha) in (6, 7);
alter table public.registros enable trigger registros_calcular;

-- Verificación (solo lectura): por día de la semana, horas trabajadas vs extra
-- select extract(isodow from fecha) as dia, sum(hrs_dia) as trabajadas, sum(hrs_extra) as extra
--   from public.registros where hrs_dia is not null group by 1 order by 1;
