-- Clínicas piloto: la misma prueba completa, con un tope de pacientes más alto. Correr una vez en Supabase → SQL Editor, después de prueba.sql.
-- Solo agrega una columna y tres funciones. No cambia las pruebas ya activas: siguen con el tope normal.
alter table public.pruebas add column if not exists pacientes int check (pacientes between 1 and 1000);

-- Tope de pacientes de la prueba de mi clínica (vacío = el tope normal).
create or replace function public.mi_tope() returns int
language sql stable security definer set search_path = '' as $$
  select x.pacientes from public.pruebas x join public.perfiles f on f.clinica_id = x.clinica_id where f.id = auth.uid();
$$;

-- Marca una clínica en prueba como piloto o (con el tope vacío) la devuelve al tope normal. Solo el dueño de SaVetia.
-- Acepta hasta 5 pilotos vigentes a la vez.
create or replace function public.fijar_tope(p_clinica uuid, p_pacientes int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  if p_pacientes is not null then
    perform pg_catalog.pg_advisory_xact_lock(4021);
    if (select count(*) from public.pruebas x where x.pacientes is not null and x.hasta >= current_date and x.clinica_id <> p_clinica) >= 5
      then raise exception 'Ya hay 5 clínicas piloto vigentes'; end if;
  end if;
  update public.pruebas x set pacientes = p_pacientes where x.clinica_id = p_clinica;
  if not found then raise exception 'La clínica no está en prueba completa'; end if;
end $$;

-- Topes de todas las pruebas: solo el dueño de SaVetia.
create or replace function public.ver_topes() returns table (clinica_id uuid, pacientes int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  return query select x.clinica_id, x.pacientes from public.pruebas x where x.pacientes is not null;
end $$;

revoke all on function public.mi_tope(), public.fijar_tope(uuid, int), public.ver_topes() from public, anon;
grant execute on function public.mi_tope(), public.fijar_tope(uuid, int), public.ver_topes() to authenticated;
