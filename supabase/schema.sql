-- ============================================================
-- App Horas Extras Operadores - esquema completo
-- Correr UNA vez en Supabase > SQL Editor. Luego correr seed_semanas.sql y seed_catalogos.sql
-- ============================================================

-- ---------- Perfiles ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  correo text not null,
  nombre text,
  rol text not null default 'obra' check (rol in ('admin','obra')),
  created_at timestamptz not null default now()
);

create or replace function public.es_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and rol = 'admin');
$$;

-- Alta: solo @vidusa.com. El rol SIEMPRE es 'obra'; admin se asigna a mano en la base.
create or replace function public.manejar_nuevo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email !~* '@vidusa\.com$' then
    raise exception 'Solo se permiten cuentas con correo @vidusa.com';
  end if;
  insert into public.profiles (id, correo, nombre, rol)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nombre', new.email), 'obra');
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.manejar_nuevo_usuario();

alter table public.profiles enable row level security;
drop policy if exists profiles_select on public.profiles;
drop policy if exists profiles_update on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.es_admin());
create policy profiles_update on public.profiles for update to authenticated
  using (public.es_admin()) with check (public.es_admin());   -- nadie edita su propio rol

-- ---------- Catalogos ----------
create table if not exists public.semanas (
  fecha date primary key,
  semana text not null
);
create index if not exists semanas_semana_idx on public.semanas (semana);

create table if not exists public.operadores (
  no_empleado integer primary key,
  nombre text not null,
  proveedor text check (proveedor in ('Vidusa','TMR','MAQRO')),
  activo boolean not null default true
);

create table if not exists public.fraccionamientos (nombre text primary key);
create table if not exists public.residentes (nombre text primary key);
create table if not exists public.festivos (
  fecha date primary key,
  nombre text
);

-- ---------- Registros diarios ----------
create table if not exists public.registros (
  id bigint generated always as identity primary key,
  no_empleado integer not null references public.operadores(no_empleado) on delete cascade,
  fecha date not null,
  fraccionamientos text,
  residente text,
  asistencia text check (asistencia in ('Si','No','Vacaciones','Incapacidad')),
  proveedor text check (proveedor in ('Vidusa','TMR','MAQRO')),
  ini_man time, fin_man time, ini_tar time, fin_tar time,
  hrs_man numeric(8,4), hrs_tar numeric(8,4), hrs_dia numeric(8,4), hrs_extra numeric(8,4),
  actualizado_por uuid default auth.uid(),
  actualizado_en timestamptz not null default now(),
  unique (no_empleado, fecha)
);
create index if not exists registros_fecha_idx on public.registros (fecha);

-- Mismas formulas del Excel. Jornada normal segun el dia: L-V 8.5 h, sabado 5.5 h, domingo 0 h (todo es extra);
-- extra = lo que pase de la jornada, nunca negativo.
--   manana: min(fin, 13:30) - max(inicio, 07:00)
--   tarde : min(fin, 23:00) - max(inicio, 01:00)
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

drop trigger if exists registros_calcular on public.registros;
create trigger registros_calcular before insert or update on public.registros
  for each row execute function public.calcular_horas();

-- Crea las filas (operador x dia) de una semana vidusa. Idempotente: no pisa lo capturado.
create or replace function public.generar_semana(p_semana text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  insert into public.registros (no_empleado, fecha, proveedor)
  select o.no_empleado, s.fecha, o.proveedor
  from public.operadores o cross join public.semanas s
  where s.semana = p_semana and o.activo
  on conflict (no_empleado, fecha) do nothing;
  get diagnostics n = row_count;
  return n;
end; $$;

-- ---------- RLS ----------
alter table public.semanas          enable row level security;
alter table public.operadores       enable row level security;
alter table public.fraccionamientos enable row level security;
alter table public.residentes       enable row level security;
alter table public.festivos         enable row level security;
alter table public.registros        enable row level security;

do $$
declare t text;
begin
  foreach t in array array['semanas','operadores','fraccionamientos','residentes','festivos'] loop
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('drop policy if exists %I_admin on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select to authenticated using (true)', t, t);
    execute format('create policy %I_admin on public.%I for all to authenticated using (public.es_admin()) with check (public.es_admin())', t, t);
  end loop;
end $$;

drop policy if exists registros_select on public.registros;
drop policy if exists registros_insert on public.registros;
drop policy if exists registros_update on public.registros;
drop policy if exists registros_delete on public.registros;
create policy registros_select on public.registros for select to authenticated using (true);
create policy registros_insert on public.registros for insert to authenticated with check (true);
create policy registros_update on public.registros for update to authenticated using (true) with check (true);
create policy registros_delete on public.registros for delete to authenticated using (public.es_admin());

-- Para hacerte admin (despues de registrarte en la app), correr con TU correo:
--   update public.profiles set rol = 'admin' where correo = 'tu.correo@vidusa.com';
