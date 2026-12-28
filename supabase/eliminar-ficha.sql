-- Eliminar un paciente (y su tutor) desde la app. Correr una vez en Supabase → SQL Editor → Run.
-- Solo agrega una función. No borra ni cambia nada al instalarla.
-- Solo puede usarla el administrador activo de la clínica, con fichas de su propia clínica. Si algo falla, no se borra nada.
-- Las cuentas de Caja y los movimientos de stock se conservan sin el nombre, para no cambiar los totales.
create or replace function public.eliminar_ficha(p_paciente uuid, p_con_tutor boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare v_clinica uuid; v_tutor uuid; t text;
begin
  select f.clinica_id into v_clinica from public.perfiles f where f.id = auth.uid() and f.rol = 'admin' and f.activo;
  if v_clinica is null then raise exception 'Solo el administrador de la clínica puede eliminar pacientes'; end if;
  select x.tutor_id into v_tutor from public.pacientes x where x.id = p_paciente and x.clinica_id = v_clinica for update;
  if not found then raise exception 'Este paciente ya no existe'; end if;
  if v_tutor is null then p_con_tutor := false; end if;
  if p_con_tutor then
    perform 1 from public.tutores x where x.id = v_tutor and x.clinica_id = v_clinica for update;
    if exists (select 1 from public.pacientes x where x.tutor_id = v_tutor and x.id <> p_paciente) then
      raise exception 'Este tutor tiene otras mascotas'; end if;
  end if;

  if to_regclass('public.cuentas') is not null then
    update public.cuentas x set paciente_id = null, tutor_id = null, cliente = 'Ficha eliminada'
      where x.clinica_id = v_clinica and (x.paciente_id = p_paciente or (p_con_tutor and x.tutor_id = v_tutor));
  end if;
  if to_regclass('public.movimientos') is not null then
    update public.movimientos x set paciente_id = null where x.clinica_id = v_clinica and x.paciente_id = p_paciente;
  end if;

  -- Todo lo demás que cuelga del paciente. Primero los documentos y al final las consultas, porque unos apuntan a otras.
  for t in select c.relname from pg_catalog.pg_class c join pg_catalog.pg_attribute a on a.attrelid = c.oid
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attname = 'paciente_id' and not a.attisdropped
      and c.relname not in ('cuentas', 'movimientos') order by c.relname <> 'documentos', c.relname = 'consultas', c.relname
  loop execute pg_catalog.format('delete from public.%I where paciente_id = $1', t) using p_paciente; end loop;
  delete from public.pacientes x where x.id = p_paciente;

  if p_con_tutor then
    for t in select c.relname from pg_catalog.pg_class c join pg_catalog.pg_attribute a on a.attrelid = c.oid
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attname = 'tutor_id' and not a.attisdropped
        and c.relname not in ('cuentas', 'pacientes') order by c.relname
    loop execute pg_catalog.format('delete from public.%I where tutor_id = $1', t) using v_tutor; end loop;
    delete from public.tutores x where x.id = v_tutor;
  end if;
end $$;
revoke all on function public.eliminar_ficha(uuid, boolean) from public, anon;
grant execute on function public.eliminar_ficha(uuid, boolean) to authenticated;
