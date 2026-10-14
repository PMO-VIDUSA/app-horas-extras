-- ============================================================
-- Candados de integridad: que nadie sume horas que no se trabajaron.
-- Correr en Supabase > SQL Editor DESPUÉS de roles_puestos.sql y jornada_fin_de_semana.sql. Idempotente.
--
--   1. No se captura un día que todavía no llega.
--   2. Cierre de semana: la semana Vidusa (jueves a miércoles) se puede corregir hasta el JUEVES SIGUIENTE
--      A LAS 12:00 (hora de Monterrey). Después solo un PMO puede modificarla.
--   3. Horarios coherentes: el fin no puede ser antes del inicio y nadie trabaja más de 16 h en un día.
--   4. Bitácora: cada cambio de asistencia, horario, frente o residente queda registrado (quién, cuándo,
--      antes y después). La consultan DH y PMO.
-- Las filas vacías que crea generar_semana no se bloquean (no traen horas).
-- ============================================================

-- ---------- semana Vidusa a partir de la fecha ----------
-- Semana 1 = la de jueves a miércoles que contiene el 1 de enero. Etiqueta 'YYWW' (p. ej. 2641).
create or replace function public.inicio_semana_vidusa(p_fecha date)
returns date language sql immutable as $$
  select p_fecha - ((extract(isodow from p_fecha)::int - 4 + 7) % 7);
$$;

create or replace function public.semana_vidusa(p_fecha date)
returns text language sql immutable as $$
  with s as (select public.inicio_semana_vidusa(p_fecha) as ini)
  select to_char(extract(year from (s.ini + 6))::int % 100, 'FM00')
      || to_char(((s.ini - public.inicio_semana_vidusa(make_date(extract(year from (s.ini + 6))::int, 1, 1))) / 7) + 1, 'FM00')
  from s;
$$;

create or replace function public.hoy_mty()
returns timestamp language sql stable as $$ select (now() at time zone 'America/Monterrey'); $$;

-- cierre = jueves siguiente al miércoles en que termina la semana, 12:00 (Monterrey)
create or replace function public.semana_cerrada(p_fecha date)
returns boolean language sql stable as $$
  select public.hoy_mty() >= (public.inicio_semana_vidusa(p_fecha) + 7) + time '12:00';
$$;

-- ---------- candados en registros ----------
create or replace function public.validar_registro()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  con_datos_nuevo boolean := new.asistencia is not null or new.ini_man is not null or new.ini_tar is not null;
  con_datos_viejo boolean := false;
  es_pmo boolean;
begin
  -- desde el SQL Editor (sin usuario) no se bloquea: es mantenimiento
  if auth.uid() is null then return new; end if;
  es_pmo := coalesce(public.mi_rol() = 'pmo', false);
  if tg_op = 'UPDATE' then
    con_datos_viejo := old.asistencia is not null or old.ini_man is not null or old.ini_tar is not null;
  end if;

  if not es_pmo and (con_datos_nuevo or con_datos_viejo) then
    if new.fecha > public.hoy_mty()::date then
      raise exception 'No se puede capturar un día que todavía no llega (%).', to_char(new.fecha, 'DD/MM/YYYY');
    end if;
    if public.semana_cerrada(new.fecha) then
      raise exception 'La semana % ya cerró (jueves 12:00). Solo un PMO puede modificarla.', public.semana_vidusa(new.fecha);
    end if;
  end if;

  if new.asistencia = 'Si' then
    if (new.ini_man is not null and new.fin_man is not null and new.fin_man <= new.ini_man)
       or (new.ini_tar is not null and new.fin_tar is not null and new.fin_tar <= new.ini_tar) then
      raise exception 'La hora de fin debe ser después de la de inicio.';
    end if;
    if coalesce(new.hrs_dia, 0) > 16 then
      raise exception 'Más de 16 horas en un día (%). Revisa el horario.', round(new.hrs_dia, 2);
    end if;
  end if;
  return new;
end; $$;

-- «registros_validar» corre después de «registros_calcular» (orden alfabético): ya trae hrs_dia calculado
drop trigger if exists registros_validar on public.registros;
create trigger registros_validar before insert or update on public.registros
  for each row execute function public.validar_registro();

-- ---------- bitácora de cambios ----------
create table if not exists public.registros_bitacora (
  id bigint generated always as identity primary key,
  registro_id bigint,
  no_empleado integer not null,
  fecha date not null,
  usuario uuid,
  correo text,
  rol text,
  cambiado_en timestamptz not null default now(),
  antes jsonb,
  despues jsonb
);
create index if not exists registros_bitacora_fecha_idx on public.registros_bitacora (fecha);
create index if not exists registros_bitacora_emp_idx on public.registros_bitacora (no_empleado, fecha);

create or replace function public.bitacora_registro()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  campos text[] := array['asistencia','fraccionamientos','residente','proveedor','ini_man','fin_man','ini_tar','fin_tar'];
  a jsonb := '{}'::jsonb;
  d jsonb := to_jsonb(new);
  antes jsonb := '{}'; despues jsonb := '{}'; c text;
begin
  if tg_op = 'UPDATE' then
    a := to_jsonb(old);
  elsif new.asistencia is null then
    return null;   -- fila vacía creada por generar_semana: no es una captura
  end if;
  foreach c in array campos loop
    if (a -> c) is distinct from (d -> c) and not (coalesce(a ->> c, '') = '' and coalesce(d ->> c, '') = '') then
      antes := antes || jsonb_build_object(c, a -> c);
      despues := despues || jsonb_build_object(c, d -> c);
    end if;
  end loop;
  if despues <> '{}'::jsonb then
    insert into public.registros_bitacora (registro_id, no_empleado, fecha, usuario, correo, rol, antes, despues)
    select new.id, new.no_empleado, new.fecha, auth.uid(), p.correo, p.rol,
           antes || jsonb_build_object('hrs_extra', a -> 'hrs_extra'),
           despues || jsonb_build_object('hrs_extra', d -> 'hrs_extra')
    from (select 1) x left join public.profiles p on p.id = auth.uid();
  end if;
  return null;
end; $$;

drop trigger if exists registros_bitacora on public.registros;
create trigger registros_bitacora after insert or update on public.registros
  for each row execute function public.bitacora_registro();

alter table public.registros_bitacora enable row level security;
drop policy if exists bitacora_select on public.registros_bitacora;
create policy bitacora_select on public.registros_bitacora for select to authenticated
  using (public.mi_rol() in ('dh', 'pmo'));
-- nadie escribe ni borra la bitácora desde la app: solo el trigger (security definer)
revoke insert, update, delete on public.registros_bitacora from anon, authenticated;

-- Verificación (solo lectura):
-- select public.semana_vidusa('2026-10-13'), public.semana_vidusa('2025-12-11'), public.semana_cerrada('2026-10-07');
--   -> 2641 | 2551 | true
