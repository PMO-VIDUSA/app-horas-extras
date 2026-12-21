-- Ejecutar después de roles_puestos e integridad. Una reserva por operador, incluso entre días.
begin;
-- ---------- alta: el puesto lo elige quien se registra ----------
-- Llega en raw_user_meta_data->>'puesto'; si falta o no es válido, queda 'obra'. Solo @vidusa.com.
create or replace function public.manejar_nuevo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
declare p text := lower(coalesce(new.raw_user_meta_data->>'puesto', ''));
begin
  if new.email is null or new.email !~* '^[^@[:space:]]+@vidusa\.com$' then
    raise exception 'Solo se permiten cuentas con correo @vidusa.com';
  end if;
  insert into public.profiles (id, correo, nombre, rol)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nombre', new.email),
          case when p = 'dh' then 'dh' else 'obra' end);
  return new;
end; $$;


create table if not exists public.ediciones_operador (
  empleado integer primary key,
  usuario uuid not null,
  llave uuid not null,
  vence timestamptz not null
);
alter table public.ediciones_operador enable row level security;
revoke all on public.ediciones_operador from public, anon, authenticated;

create or replace function public.editar_operador(p_empleado integer, p_llave uuid, p_accion text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  u uuid := auth.uid();
begin
  if u is null or coalesce(public.mi_rol(),'') not in ('obra','pmo') or p_llave is null then
    raise exception 'Sin permiso de captura';
  end if;
  perform pg_advisory_xact_lock(6021, p_empleado);
  if p_accion = 'soltar' then
    delete from public.ediciones_operador where empleado=p_empleado and usuario=u and llave=p_llave;
  elsif p_accion = 'renovar' then
    update public.ediciones_operador set vence=clock_timestamp()+interval '90 seconds'
      where empleado=p_empleado and usuario=u and llave=p_llave and vence>clock_timestamp();
  elsif p_accion = 'tomar' then
    insert into public.ediciones_operador as e values (p_empleado,u,p_llave,clock_timestamp()+interval '90 seconds')
    on conflict (empleado) do update set usuario=u, llave=p_llave, vence=excluded.vence
    where e.vence<=clock_timestamp();
  else
    raise exception 'Acción desconocida';
  end if;
  return found;
end $$;
revoke all on function public.editar_operador(integer,uuid,text) from public,anon;
grant execute on function public.editar_operador(integer,uuid,text) to authenticated;

-- La llave viaja solo en la escritura. Nunca se guarda en la fila ni se muestra a otros usuarios.
alter table public.registros add column if not exists llave_edicion uuid;
create or replace function public.validar_edicion()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n integer := case when tg_op='DELETE' then old.no_empleado else new.no_empleado end;
  e public.ediciones_operador;
begin
  if auth.uid() is not null then
    if tg_op='UPDATE' and (old.no_empleado,old.fecha) is distinct from (new.no_empleado,new.fecha) then
      raise exception 'No se puede mover el registro';
    end if;
    if tg_op='INSERT' and new.asistencia is null and new.residente is null and new.fraccionamientos is null
      and new.ini_man is null and new.ini_tar is null and new.fin_man is null and new.fin_tar is null then
      new.llave_edicion := null;
      return new;
    end if;
    perform pg_advisory_xact_lock(6021,n);
    select * into e from public.ediciones_operador where empleado=n and vence>clock_timestamp();
    if tg_op='DELETE' then
      if found then raise exception 'Operador en edición'; end if;
    elsif e.usuario is distinct from auth.uid() or e.llave is distinct from new.llave_edicion then
      raise exception 'Sin reserva vigente. Vuelve a editar el operador.';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  new.llave_edicion := null;
  return new;
end $$;
drop trigger if exists registros_edicion on public.registros;
create trigger registros_edicion before insert or update or delete on public.registros
for each row execute function public.validar_edicion();

-- Copia únicamente filas que siguen vacías y sin cambios desde la lectura de pantalla.
create or replace function public.copiar_anterior(p_fecha date,p_filas jsonb)
returns integer language plpgsql security invoker set search_path = public as $$
declare
  r record;
  k uuid := gen_random_uuid();
  total integer := 0;
begin
  for r in select d.id,d.no_empleado,d.actualizado_en from public.registros d
    join jsonb_to_recordset(p_filas) x(id bigint, actualizado_en timestamptz)
      on d.id=x.id and d.actualizado_en=x.actualizado_en
    where d.fecha=p_fecha and d.asistencia is null order by d.no_empleado
  loop
    if public.editar_operador(r.no_empleado,k,'tomar') then
      update public.registros d set llave_edicion=k, fraccionamientos=a.fraccionamientos,
        residente=a.residente, asistencia=a.asistencia, proveedor=a.proveedor,
        ini_man=a.ini_man, fin_man=a.fin_man, ini_tar=a.ini_tar, fin_tar=a.fin_tar
      from public.registros a where d.id=r.id and d.asistencia is null and d.actualizado_en=r.actualizado_en
        and a.no_empleado=d.no_empleado and a.fecha=p_fecha-1 and a.asistencia is not null;
      if found then total := total+1; end if;
      perform public.editar_operador(r.no_empleado,k,'soltar');
    end if;
  end loop;
  return total;
end $$;
revoke all on function public.copiar_anterior(date,jsonb) from public,anon;
grant execute on function public.copiar_anterior(date,jsonb) to authenticated;
commit;
