-- No repetir las dos últimas contraseñas (la actual y la anterior). Correr una vez en Supabase → SQL Editor → Run.
-- No cambia ninguna contraseña. Nunca se guarda la contraseña: solo su huella cifrada (bcrypt), igual que ya hace Supabase,
-- en un esquema que la app no puede leer. Empieza a recordar desde que se corre: las anteriores a eso no se conocen.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;
create table if not exists privado.clave_anterior (
  usuario uuid primary key references auth.users (id) on delete cascade,
  huella text not null,
  en timestamptz not null default now()
);
create table if not exists privado.clave_intentos (usuario uuid not null references auth.users (id) on delete cascade, en timestamptz not null default now());
alter table privado.clave_anterior enable row level security;   -- sin políticas: solo las funciones de abajo las usan
alter table privado.clave_intentos enable row level security;
create index if not exists clave_intentos_usuario on privado.clave_intentos (usuario, en);

-- Al cambiar la contraseña por cualquier camino, recuerda la que se reemplaza. Si algo falla aquí, el cambio sigue igual.
create or replace function privado.recordar_clave() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    insert into privado.clave_anterior (usuario, huella) values (old.id, old.encrypted_password)
      on conflict (usuario) do update set huella = excluded.huella, en = now();
  exception when others then raise warning 'No se pudo recordar la clave anterior: %', sqlerrm;
  end;
  return null;
end $$;
revoke all on function privado.recordar_clave() from public, anon, authenticated;
create or replace trigger recordar_clave after update of encrypted_password on auth.users for each row
  when (old.encrypted_password is distinct from new.encrypted_password and coalesce(old.encrypted_password, '') <> '')
  execute function privado.recordar_clave();

-- Responde 'ok', 'repetida' o 'espera' (más de 10 consultas en una hora, para que nadie la use para adivinar).
-- Cada persona solo puede preguntar por su propia cuenta.
create or replace function public.clave_repetida(p_nueva text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := auth.uid(); v_huella text;
begin
  if v_id is null then raise exception 'Sin sesión'; end if;
  perform pg_catalog.pg_advisory_xact_lock(4022, pg_catalog.hashtext(v_id::text));
  delete from privado.clave_intentos x where x.usuario = v_id and x.en < now() - interval '1 hour';
  if (select count(*) from privado.clave_intentos x where x.usuario = v_id) >= 10 then return 'espera'; end if;
  insert into privado.clave_intentos (usuario) values (v_id);
  for v_huella in select u.encrypted_password from auth.users u where u.id = v_id
    union all select x.huella from privado.clave_anterior x where x.usuario = v_id
  loop
    if v_huella like '$2%' and extensions.crypt(p_nueva, v_huella) = v_huella then return 'repetida'; end if;
  end loop;
  return 'ok';
end $$;
revoke all on function public.clave_repetida(text) from public, anon;
grant execute on function public.clave_repetida(text) to authenticated;
