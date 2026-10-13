-- ============================================================
-- Puestos: Obra, DH y PMO (reemplaza admin/obra). Correr UNA vez en Supabase > SQL Editor, después de schema.sql.
-- Idempotente: se puede volver a correr. Quien hoy es 'admin' pasa a 'pmo'.
--
--   Obra : captura las horas y descarga el Excel.
--   DH   : da de alta a la gente (Operadores) y descarga el Excel para pagos. No captura.
--   PMO  : todo (como el admin de antes): captura, catálogos, semanas, festivos, usuarios y borrar.
-- Al crear su cuenta cada quien elige su puesto (obra/dh/pmo); un PMO lo puede cambiar después en Usuarios.
-- ============================================================

-- ---------- puesto en profiles ----------
alter table public.profiles drop constraint if exists profiles_rol_check;
update public.profiles set rol = 'pmo' where rol = 'admin';
alter table public.profiles add constraint profiles_rol_check check (rol in ('obra', 'dh', 'pmo'));

create or replace function public.mi_rol()
returns text language sql stable security definer set search_path = public as $$
  select rol from public.profiles where id = auth.uid();
$$;

-- es_admin() se queda (las políticas existentes la usan) y ahora significa PMO
create or replace function public.es_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.mi_rol() = 'pmo', false);
$$;

-- ---------- operadores: DH y PMO dan de alta y editan ----------
drop policy if exists operadores_admin on public.operadores;
drop policy if exists operadores_dh on public.operadores;
drop policy if exists operadores_dh_upd on public.operadores;
drop policy if exists operadores_pmo_borra on public.operadores;
create policy operadores_dh on public.operadores for insert to authenticated
  with check (public.mi_rol() in ('dh', 'pmo'));
create policy operadores_dh_upd on public.operadores for update to authenticated
  using (public.mi_rol() in ('dh', 'pmo')) with check (public.mi_rol() in ('dh', 'pmo'));
create policy operadores_pmo_borra on public.operadores for delete to authenticated
  using (public.es_admin());
-- (semanas, festivos, fraccionamientos y residentes siguen con <tabla>_admin = solo PMO)

-- ---------- registros: capturan Obra y PMO; todos leen (Descargar); borra solo PMO ----------
drop policy if exists registros_insert on public.registros;
drop policy if exists registros_update on public.registros;
create policy registros_insert on public.registros for insert to authenticated
  with check (public.mi_rol() in ('obra', 'pmo'));
create policy registros_update on public.registros for update to authenticated
  using (public.mi_rol() in ('obra', 'pmo')) with check (public.mi_rol() in ('obra', 'pmo'));
-- registros_select (todos) y registros_delete (es_admin = PMO) quedan como estaban

-- generar_semana crea las filas de captura: solo quien captura
create or replace function public.generar_semana(p_semana text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if coalesce(public.mi_rol(), '') not in ('obra', 'pmo') then
    raise exception 'Tu puesto no captura horas';
  end if;
  insert into public.registros (no_empleado, fecha, proveedor)
  select o.no_empleado, s.fecha, o.proveedor
  from public.operadores o cross join public.semanas s
  where s.semana = p_semana and o.activo
  on conflict (no_empleado, fecha) do nothing;
  get diagnostics n = row_count;
  return n;
end; $$;

-- Verificación (solo lectura): cuántos hay de cada puesto
-- select rol, count(*) from public.profiles group by rol;

-- ---------- alta: el puesto lo elige quien se registra ----------
-- Llega en raw_user_meta_data->>'puesto'; si falta o no es válido, queda 'obra'. Solo @vidusa.com.
create or replace function public.manejar_nuevo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
declare p text := lower(coalesce(new.raw_user_meta_data->>'puesto', ''));
begin
  if new.email !~* '@vidusa\.com$' then
    raise exception 'Solo se permiten cuentas con correo @vidusa.com';
  end if;
  insert into public.profiles (id, correo, nombre, rol)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nombre', new.email),
          case when p in ('obra', 'dh', 'pmo') then p else 'obra' end);
  return new;
end; $$;
