-- Caducar una clínica desde el Panel del vendedor. Correr una vez en Supabase → SQL Editor → Run.
-- No borra ni cambia datos. Mientras una clínica está caducada, su equipo no puede leer ni guardar nada. Al reactivarla vuelve todo.
create table if not exists public.caducadas (
  clinica_id uuid primary key references public.clinicas (id) on delete cascade,
  desde timestamptz not null default now()
);
alter table public.caducadas enable row level security;
revoke all on table public.caducadas from public, anon, authenticated;

-- ¿Está caducada la clínica de quien pregunta?
create or replace function public.mi_clinica_caducada() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.perfiles f join public.caducadas x on x.clinica_id = f.clinica_id where f.id = auth.uid());
$$;

-- Caducar (true) o reactivar (false). Solo el dueño de SaVetia.
create or replace function public.caducar_clinica(p_clinica uuid, p_caducar boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  if p_caducar then
    if exists (select 1 from public.perfiles f where f.id = auth.uid() and f.clinica_id = p_clinica) then raise exception 'No puedes caducar tu propia clínica'; end if;
    insert into public.caducadas (clinica_id) values (p_clinica) on conflict do nothing;
  else
    delete from public.caducadas x where x.clinica_id = p_clinica;
  end if;
end $$;

-- Clínicas caducadas: solo el dueño de SaVetia.
create or replace function public.ver_caducadas() returns table (clinica_id uuid, desde timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  return query select x.clinica_id, x.desde from public.caducadas x;
end $$;

revoke all on function public.mi_clinica_caducada(), public.caducar_clinica(uuid, boolean), public.ver_caducadas() from public, anon;
grant execute on function public.mi_clinica_caducada(), public.caducar_clinica(uuid, boolean), public.ver_caducadas() to authenticated;

-- Regla extra en cada tabla con datos de clínicas. Se suma a los permisos que ya existen: nunca da acceso, solo lo quita.
do $$ declare t text; begin
  for t in select c.relname from pg_catalog.pg_class c join pg_catalog.pg_attribute a on a.attrelid = c.oid
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity and a.attname = 'clinica_id' and not a.attisdropped
      and c.relname not in ('perfiles', 'caducadas')
  loop
    execute format('drop policy if exists clinica_vigente on public.%I', t);
    execute format('create policy clinica_vigente on public.%I as restrictive for all to authenticated using (not (select public.mi_clinica_caducada())) with check (not (select public.mi_clinica_caducada()))', t);
  end loop;
end $$;
