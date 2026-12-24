-- Prueba con veterinarios: opiniones y prueba completa. Correr una vez en Supabase → SQL Editor.
-- Crea dos tablas nuevas y sus funciones. No toca los datos existentes.

-- ===== Opiniones (opiniones.js) =====
create table if not exists public.opiniones (
  usuario uuid primary key references auth.users(id) on delete cascade,
  clinica_id uuid references public.clinicas(id) on delete cascade,
  creado timestamptz not null default now(),
  respuestas jsonb not null
);
-- Sin políticas: nadie lee ni escribe la tabla directamente, solo a través de las funciones.
alter table public.opiniones enable row level security;
revoke all on public.opiniones from anon, authenticated;

-- Guarda (o reemplaza) la opinión de quien tiene la sesión abierta.
create or replace function public.enviar_opinion(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión para enviar tu opinión'; end if;
  if jsonb_typeof(p) is distinct from 'object' or length(p::text) > 20000 then raise exception 'Respuesta no válida'; end if;
  insert into public.opiniones (usuario, clinica_id, respuestas)
  values (auth.uid(), (select f.clinica_id from public.perfiles f where f.id = auth.uid()), p)
  on conflict (usuario) do update set respuestas = excluded.respuestas, clinica_id = excluded.clinica_id, creado = now();
end $$;

-- La opinión propia, para poder corregirla.
create or replace function public.mi_opinion() returns jsonb
language sql stable security definer set search_path = '' as $$
  select o.respuestas from public.opiniones o where o.usuario = auth.uid();
$$;

-- Todas las opiniones: solo para el dueño de SaVetia (tabla plataforma_admins).
create or replace function public.ver_opiniones()
returns table (creado timestamptz, clinica text, nombre text, correo text, respuestas jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  return query select o.creado, c.nombre::text, f.nombre::text, u.email::text, o.respuestas
    from public.opiniones o join auth.users u on u.id = o.usuario
    left join public.perfiles f on f.id = o.usuario left join public.clinicas c on c.id = o.clinica_id
    order by o.creado desc;
end $$;

revoke all on function public.enviar_opinion(jsonb), public.mi_opinion(), public.ver_opiniones() from public, anon;
grant execute on function public.enviar_opinion(jsonb), public.mi_opinion(), public.ver_opiniones() to authenticated;

-- ===== Prueba completa (planes.js) =====
-- Marca qué clínicas prueban con todas las funciones. La clínica queda además en Clínica plus con la misma fecha de término;
-- si después contrata un plan, la fecha deja de coincidir y los topes de la prueba no se aplican.
create table if not exists public.pruebas (
  clinica_id uuid primary key references public.clinicas(id) on delete cascade,
  hasta date not null
);
alter table public.pruebas enable row level security;
revoke all on public.pruebas from anon, authenticated;

-- Activa, extiende o (con fecha vacía) quita la prueba. Solo el dueño de SaVetia.
create or replace function public.activar_prueba(p_clinica uuid, p_hasta date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  if p_hasta is null then delete from public.pruebas x where x.clinica_id = p_clinica; return; end if;
  insert into public.pruebas (clinica_id, hasta) values (p_clinica, p_hasta)
  on conflict (clinica_id) do update set hasta = excluded.hasta;
end $$;

-- Fecha de término de la prueba de mi clínica (vacío si no está en prueba).
create or replace function public.mi_prueba() returns date
language sql stable security definer set search_path = '' as $$
  select x.hasta from public.pruebas x join public.perfiles f on f.clinica_id = x.clinica_id where f.id = auth.uid();
$$;

-- Pruebas de todas las clínicas: solo el dueño de SaVetia.
create or replace function public.ver_pruebas() returns table (clinica_id uuid, hasta date)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  return query select x.clinica_id, x.hasta from public.pruebas x;
end $$;

revoke all on function public.activar_prueba(uuid, date), public.mi_prueba(), public.ver_pruebas() from public, anon;
grant execute on function public.activar_prueba(uuid, date), public.mi_prueba(), public.ver_pruebas() to authenticated;
