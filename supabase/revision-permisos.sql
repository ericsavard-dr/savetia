-- Revisión de permisos. Solo lee: no cambia nada. Pegar en Supabase → SQL Editor → Run, y mandar el resultado completo.
-- "REVISAR" marca lo que hay que mirar; "ok" es lo esperado. No muestra datos de clínicas ni de tutores.
with tablas as (
  select c.oid, c.relname::text as nombre, c.relrowsecurity as rls,
    (select count(*) from pg_catalog.pg_policy p where p.polrelid = c.oid) as politicas,
    has_table_privilege('anon', c.oid, 'select') as anon_lee,
    has_table_privilege('anon', c.oid, 'insert, update, delete') as anon_escribe
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
), politicas as (
  select tablename::text as tabla, policyname::text as nombre, cmd::text as accion, roles::text as roles,
    coalesce(qual, '') as condicion, coalesce(with_check, '') as al_guardar
  from pg_catalog.pg_policies where schemaname = 'public'
), funciones as (
  select p.oid, p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')' as nombre, p.prosecdef as elevada,
    exists (select 1 from unnest(coalesce(p.proconfig, '{}')) x where x like 'search_path=%') as ruta_fija,
    has_function_privilege('anon', p.oid, 'execute') as anon
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f'
), vistas as (
  select c.relname::text as nombre, coalesce(c.reloptions::text, '') as opciones
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('v', 'm')
), resultado as (
select '1 tabla' as tipo, nombre, case when not rls or anon_escribe then 'REVISAR' else 'ok' end as estado,
  format('rls=%s, politicas=%s, sin sesion: lee=%s escribe=%s', rls, politicas, anon_lee, anon_escribe) as detalle from tablas
union all
select '2 politica', tabla || ' · ' || nombre, case when condicion = 'true' or al_guardar = 'true' then 'REVISAR' else 'ok' end,
  format('%s %s | ve: %s | guarda: %s', accion, roles, condicion, al_guardar) from politicas
union all
select '3 funcion', nombre, case when elevada and (not ruta_fija or anon) then 'REVISAR' else 'ok' end,
  format('elevada=%s, search_path fijo=%s, sin sesion=%s', elevada, ruta_fija, anon) from funciones
union all
select '4 vista', nombre, case when opciones like '%security_invoker=true%' or opciones like '%security_invoker=on%' then 'ok' else 'REVISAR' end, opciones from vistas
)
select * from resultado order by estado = 'ok', tipo, nombre;
