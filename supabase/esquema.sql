-- Respaldo de la estructura de la base de SaVetia, leído de Supabase el 2-01-2027. Sin datos ni claves.
-- SOLO para levantar una base nueva y vacía. NO correr en la base en uso: ahí ya está todo.
-- Después: cron.sql, la función "correo" y sus secretos. Ya incluye lo de los demás .sql de esta carpeta que están instalados.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists privado;
set check_function_bodies = off;   -- las funciones se crean antes que las tablas que usan

-- ================= Funciones =================
CREATE OR REPLACE FUNCTION public.aceptar_invitacion()
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare inv public.invitaciones; correo_usuario text;
begin
  select email into correo_usuario from auth.users where id = auth.uid();
  if exists (select 1 from public.perfiles where id = auth.uid() and clinica_id is not null) then
    return (select clinica_id from public.perfiles where id = auth.uid());
  end if;
  select * into inv from public.invitaciones where lower(correo) = lower(correo_usuario) order by creado limit 1;
  if inv.id is null then return null; end if;
  update public.perfiles set clinica_id = inv.clinica_id, rol = inv.rol, activo = true where id = auth.uid();
  delete from public.invitaciones where id = inv.id;
  return inv.clinica_id;
end $function$;

CREATE OR REPLACE FUNCTION public.activar_prueba(p_clinica uuid, p_hasta date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  if p_hasta is null then delete from public.pruebas x where x.clinica_id = p_clinica; return; end if;
  insert into public.pruebas (clinica_id, hasta) values (p_clinica, p_hasta)
  on conflict (clinica_id) do update set hasta = excluded.hasta;
end $function$;

CREATE OR REPLACE FUNCTION public.actualizar_mis_datos(p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_correo text; m jsonb; t jsonb := p->'tutor';
begin
  select lower(email) into v_correo from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_correo is null then raise exception 'Confirma tu correo para actualizar tus datos'; end if;
  if t is not null then
    if coalesce(trim(t->>'nombre'), '') = '' then raise exception 'El nombre no puede quedar vacío'; end if;
    update public.tutores set
      nombre = left(trim(t->>'nombre'), 120),
      telefono = left(nullif(trim(t->>'telefono'), ''), 40),
      direccion = left(nullif(trim(t->>'direccion'), ''), 200),
      rut = left(nullif(trim(t->>'rut'), ''), 20),
      acepta_ofertas = coalesce((t->>'acepta_ofertas')::boolean, acepta_ofertas),
      actualizado_tutor = now()
    where lower(tutores.correo) = v_correo;
  end if;
  for m in select * from jsonb_array_elements(coalesce(p->'mascotas', '[]'::jsonb)) loop
    update public.pacientes x set
      color = left(nullif(trim(m->>'color'), ''), 60),
      chip = left(nullif(trim(m->>'chip'), ''), 40),
      nacimiento = nullif(m->>'nacimiento', '')::date,
      esterilizado = coalesce((m->>'esterilizado')::boolean, x.esterilizado),
      nota_tutor = left(nullif(trim(m->>'nota_tutor'), ''), 1000),
      actualizado_tutor = now()
    where x.id = (m->>'id')::uuid
      and exists (select 1 from public.tutores tu where tu.id = x.tutor_id and lower(tu.correo) = v_correo);
  end loop;
end $function$;

CREATE OR REPLACE FUNCTION public.anotar_auditoria()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare n jsonb; o jsonb; v_campos text[]; v_res text; v_clin uuid;
begin
  n := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  o := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  if tg_op = 'UPDATE' then
    select array_agg(k order by k) into v_campos from jsonb_object_keys(n) k
      where k not in ('actualizado','creado') and n->k is distinct from o->k;
    if v_campos is null then return new; end if;
  end if;
  v_res := left(coalesce(n, o)->>(case
    when coalesce(n, o) ? 'nombre' then 'nombre' when coalesce(n, o) ? 'titulo' then 'titulo'
    when coalesce(n, o) ? 'procedimiento' then 'procedimiento' when coalesce(n, o) ? 'examen' then 'examen'
    when coalesce(n, o) ? 'motivo' then 'motivo' when coalesce(n, o) ? 'folio' then 'folio' when coalesce(n, o) ? 'tipo' then 'tipo' else 'id' end), 120);
  if tg_table_name = 'cuentas' then v_res := 'Total $' || (coalesce(n, o)->>'total') || ' · pagado $' || (coalesce(n, o)->>'pagado'); end if;
  if tg_table_name = 'compras' then v_res := 'Total $' || (coalesce(n, o)->>'total') || ' · ' || (coalesce(n, o)->>'estado'); end if;
  v_clin := case when tg_table_name = 'clinicas' then (coalesce(n, o)->>'id')::uuid else (coalesce(n, o)->>'clinica_id')::uuid end;
  if v_clin is null then return coalesce(new, old); end if;
  insert into public.auditoria (clinica_id, usuario, tabla, fila_id, accion, campos, resumen)
  values (v_clin, auth.uid(), tg_table_name, (coalesce(n, o)->>'id')::uuid,
          case tg_op when 'INSERT' then 'crear' when 'UPDATE' then 'cambiar' else 'borrar' end, v_campos, v_res);
  return coalesce(new, old);
end $function$;

CREATE OR REPLACE FUNCTION public.anotar_borrado()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.borrados (clinica_id, tabla, fila_id)
  values (coalesce(old.clinica_id, public.mi_clinica()), tg_table_name, old.id);
  return old;
end $function$;

CREATE OR REPLACE FUNCTION public.bianca_contar(p_usuario uuid, p_limite integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare n int;
begin
  insert into public.bianca_uso as u (usuario, dia, preguntas) values (p_usuario, (now() at time zone 'America/Santiago')::date, 1)
  on conflict (usuario, dia) do update set preguntas = u.preguntas + 1
  returning preguntas into n;
  return n <= p_limite;
end $function$;

CREATE OR REPLACE FUNCTION public.caducar_clinica(p_clinica uuid, p_caducar boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  if p_caducar then
    if exists (select 1 from public.perfiles f where f.id = auth.uid() and f.clinica_id = p_clinica) then raise exception 'No puedes caducar tu propia clínica'; end if;
    insert into public.caducadas (clinica_id) values (p_clinica) on conflict do nothing;
  else
    delete from public.caducadas x where x.clinica_id = p_clinica;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.cambiar_plan(p_clinica uuid, p_plan text, p_hasta date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.soy_vendedor() then raise exception 'Solo para administradores de la plataforma'; end if;
  update public.clinicas set plan = p_plan, plan_hasta = p_hasta where id = p_clinica;
end $function$;

CREATE OR REPLACE FUNCTION public.clave_repetida(p_nueva text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.crear_clinica(p_nombre text, p_ciudad text DEFAULT NULL::text, p_telefono text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare nueva uuid;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
  if exists (select 1 from public.perfiles where id = auth.uid() and clinica_id is not null) then
    raise exception 'Tu cuenta ya pertenece a una clínica';
  end if;
  if coalesce(trim(p_nombre), '') = '' then raise exception 'Falta el nombre de la clínica'; end if;
  insert into public.clinicas (nombre, ciudad, telefono, correo)
    values (trim(p_nombre), p_ciudad, p_telefono, (select email from auth.users where id = auth.uid()))
    returning id into nueva;
  update public.perfiles set clinica_id = nueva, rol = 'admin', activo = true where id = auth.uid();
  return nueva;
end $function$;

CREATE OR REPLACE FUNCTION public.documento_folio()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform pg_advisory_xact_lock(hashtext(new.clinica_id::text || new.tipo));
  select coalesce(max(folio), 0) + 1 into new.folio from public.documentos where clinica_id = new.clinica_id and tipo = new.tipo;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.documento_inmutable()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if (new.contenido, new.firma_img, new.codigo, new.hash, new.folio, new.tipo, new.paciente_id, new.firmado_por, new.fecha, new.clinica_id)
     is distinct from
     (old.contenido, old.firma_img, old.codigo, old.hash, old.folio, old.tipo, old.paciente_id, old.firmado_por, old.fecha, old.clinica_id) then
    raise exception 'Un documento firmado no se puede modificar. Anúlalo y emite uno nuevo.';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.eliminar_ficha(p_paciente uuid, p_con_tutor boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.enviar_opinion(p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null then raise exception 'Inicia sesión para enviar tu opinión'; end if;
  if jsonb_typeof(p) is distinct from 'object' or length(p::text) > 20000 then raise exception 'Respuesta no válida'; end if;
  insert into public.opiniones (usuario, clinica_id, respuestas)
  values (auth.uid(), (select f.clinica_id from public.perfiles f where f.id = auth.uid()), p)
  on conflict (usuario) do update set respuestas = excluded.respuestas, clinica_id = excluded.clinica_id, creado = now();
end $function$;

CREATE OR REPLACE FUNCTION public.es_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from public.perfiles where id = auth.uid() and activo and rol = 'admin' and clinica_id is not null);
$function$;

CREATE OR REPLACE FUNCTION public.es_miembro()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.mi_clinica() is not null;
$function$;

CREATE OR REPLACE FUNCTION public.fijar_tope(p_clinica uuid, p_pacientes integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  if p_pacientes is not null then
    perform pg_catalog.pg_advisory_xact_lock(4021);
    if (select count(*) from public.pruebas x where x.pacientes is not null and x.hasta >= current_date and x.clinica_id <> p_clinica) >= 5
      then raise exception 'Ya hay 5 clínicas piloto vigentes'; end if;
  end if;
  update public.pruebas x set pacientes = p_pacientes where x.clinica_id = p_clinica;
  if not found then raise exception 'La clínica no está en prueba completa'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.marcar_actualizado()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin new.actualizado := clock_timestamp(); return new; end $function$;

CREATE OR REPLACE FUNCTION public.metricas_plataforma()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare desde timestamptz := now() - interval '30 days';
begin
  if not public.soy_vendedor() then raise exception 'Solo para administradores de la plataforma'; end if;
  return jsonb_build_object(
    'generado', now(),
    'clinicas', (select coalesce(jsonb_agg(x order by x->>'creado'), '[]'::jsonb) from (
      select jsonb_build_object('id', c.id, 'nombre', c.nombre, 'ciudad', c.ciudad, 'logo', c.logo, 'telefono', c.telefono, 'correo', c.correo, 'direccion', c.direccion, 'creado', c.creado, 'plan', c.plan, 'plan_hasta', c.plan_hasta,
        'usuarios', (select count(*) from public.perfiles pf where pf.clinica_id = c.id and pf.activo),
        'veterinarios', (select count(*) from public.perfiles pf where pf.clinica_id = c.id and pf.activo and pf.agenda_nombre is not null),
        'tutores', (select count(*) from public.tutores t where t.clinica_id = c.id),
        'tutores_portal', (select count(*) from public.tutores t join auth.users u on lower(u.email) = lower(t.correo) and u.email_confirmed_at is not null where t.clinica_id = c.id),
        'pacientes', (select count(*) from public.pacientes p where p.clinica_id = c.id),
        'consultas_30', (select count(*) from public.consultas k where k.clinica_id = c.id and k.fecha >= desde),
        'citas_30', (select count(*) from public.citas ci where ci.clinica_id = c.id and ci.inicio >= desde and ci.inicio < now()),
        'citas_web_30', (select count(*) from public.citas ci where ci.clinica_id = c.id and ci.inicio >= desde and ci.inicio < now() and ci.origen = 'web'),
        'documentos_30', (select count(*) from public.documentos d where d.clinica_id = c.id and d.fecha >= desde and d.folio is not null),
        'ultima_actividad', greatest(
          (select max(k.actualizado) from public.consultas k where k.clinica_id = c.id),
          (select max(ci.actualizado) from public.citas ci where ci.clinica_id = c.id),
          (select max(u.last_sign_in_at) from public.perfiles pf join auth.users u on u.id = pf.id where pf.clinica_id = c.id)),
        'consultas_mes', (select coalesce(jsonb_agg(n order by m), '[]'::jsonb) from (
            select g.m, (select count(*) from public.consultas k where k.clinica_id = c.id and date_trunc('month', k.fecha) = g.m) n
            from generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') g(m)) s)
      ) x from public.clinicas c) q),
    'bianca_30', (select coalesce(sum(preguntas), 0) from public.bianca_uso where dia >= (now() - interval '30 days')::date)
  );
end $function$;

CREATE OR REPLACE FUNCTION public.mi_clinica()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select clinica_id from public.perfiles where id = auth.uid() and activo;
$function$;

CREATE OR REPLACE FUNCTION public.mi_clinica_caducada()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.perfiles f join public.caducadas x on x.clinica_id = f.clinica_id where f.id = auth.uid());
$function$;

CREATE OR REPLACE FUNCTION public.mi_historial()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with yo as (select lower(email) as correo from auth.users where id = auth.uid() and email_confirmed_at is not null)
  select coalesce(jsonb_agg(jsonb_build_object(
    'paciente', jsonb_build_object('id', p.id, 'nombre', p.nombre, 'especie', p.especie, 'raza', p.raza, 'sexo', p.sexo,
                  'nacimiento', p.nacimiento, 'color', p.color, 'chip', p.chip, 'esterilizado', p.esterilizado, 'alergias', p.alergias, 'fallecido', p.fallecido,
                  'nota_tutor', p.nota_tutor),
    'tutor', jsonb_build_object('nombre', t.nombre, 'telefono', t.telefono, 'direccion', t.direccion, 'rut', t.rut, 'acepta_ofertas', t.acepta_ofertas),
    'clinica', (select jsonb_build_object('nombre', c.nombre, 'telefono', c.telefono, 'correo', c.correo, 'direccion', c.direccion,
                  'ciudad', c.ciudad, 'sitio_web', c.sitio_web, 'logo', c.logo, 'puntos_pct', c.puntos_pct) from public.clinicas c where c.id = p.clinica_id),
    'consultas', (select coalesce(jsonb_agg(jsonb_build_object('fecha', k.fecha, 'motivo', k.motivo, 'peso_kg', k.peso_kg,
                  'temperatura', k.temperatura, 'diagnostico', k.diagnostico, 'tratamiento', k.tratamiento, 'indicaciones', k.indicaciones,
                  'proximo_control', k.proximo_control, 'hallazgos', k.hallazgos, 'odontograma', k.odontograma,
                  'veterinario', (select nombre from public.perfiles where id = k.veterinario_id)) order by k.fecha desc), '[]'::jsonb)
                  from public.consultas k where k.paciente_id = p.id),
    'vacunas', (select coalesce(jsonb_agg(jsonb_build_object('tipo', v.tipo, 'producto', v.producto, 'fecha', v.fecha, 'proxima', v.proxima)
                  order by v.fecha desc), '[]'::jsonb) from public.vacunas v where v.paciente_id = p.id),
    'documentos', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'tipo', d.tipo, 'folio', d.folio, 'fecha', d.fecha,
                  'contenido', d.contenido, 'firma_img', d.firma_img, 'codigo', d.codigo, 'hash', d.hash, 'anulado', d.anulado)
                  order by d.fecha desc), '[]'::jsonb) from public.documentos d where d.paciente_id = p.id and d.folio is not null),
    'citas', (select coalesce(jsonb_agg(jsonb_build_object('inicio', ci.inicio, 'veterinario', ci.veterinario, 'motivo', ci.motivo, 'estado', ci.estado)
                  order by ci.inicio), '[]'::jsonb) from public.citas ci
                  where ci.paciente_id = p.id and ci.inicio > now() - interval '1 day' and ci.estado in ('agendada','confirmada')),
    'examenes', (select coalesce(jsonb_agg(jsonb_build_object('tipo', e.tipo, 'examen', e.examen, 'fecha', e.fecha, 'resultados', e.resultados,
                  'informe', e.informe, 'adjuntos', e.adjuntos) order by e.fecha desc), '[]'::jsonb)
                  from public.examenes e where e.paciente_id = p.id and e.visible_tutor and e.estado = 'listo'),
    'presupuestos', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'fecha', x.fecha, 'titulo', x.titulo, 'items', x.items, 'total', x.total,
                  'validez_dias', x.validez_dias, 'notas', x.notas, 'estado', x.estado, 'respondido', x.respondido) order by x.fecha desc), '[]'::jsonb)
                  from public.presupuestos x where x.paciente_id = p.id and x.estado <> 'borrador' and x.fecha > now() - interval '120 days'),
    'solicitudes', (select coalesce(jsonb_agg(jsonb_build_object('servicio', s.servicio, 'dia', s.dia, 'franja', s.franja, 'estado', s.estado,
                  'respuesta', s.respuesta, 'creado', s.creado) order by s.creado desc), '[]'::jsonb)
                  from public.solicitudes s where s.paciente_id = p.id and s.creado > now() - interval '30 days'),
    'puntos', (select greatest(0, floor(coalesce(sum(cu.pagado), 0) * c2.puntos_pct / 100)
                  - coalesce(sum((select coalesce(sum(-(i->>'precio')::numeric * (i->>'cantidad')::numeric), 0) from jsonb_array_elements(cu.items) i
                                  where i->>'nombre' = 'Canje de puntos')), 0))
                  from public.clinicas c2 left join public.cuentas cu on cu.tutor_id = t.id and cu.estado <> 'anulada'
                  where c2.id = p.clinica_id group by c2.puntos_pct)
  ) order by p.nombre), '[]'::jsonb)
  from public.pacientes p join public.tutores t on t.id = p.tutor_id join yo on lower(t.correo) = yo.correo;
$function$;

CREATE OR REPLACE FUNCTION public.mi_opinion()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select o.respuestas from public.opiniones o where o.usuario = auth.uid();
$function$;

CREATE OR REPLACE FUNCTION public.mi_prueba()
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select x.hasta from public.pruebas x join public.perfiles f on f.clinica_id = x.clinica_id where f.id = auth.uid();
$function$;

CREATE OR REPLACE FUNCTION public.mi_rol()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select rol from public.perfiles where id = auth.uid();
$function$;

CREATE OR REPLACE FUNCTION public.mi_tope()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select x.pacientes from public.pruebas x join public.perfiles f on f.clinica_id = x.clinica_id where f.id = auth.uid();
$function$;

CREATE OR REPLACE FUNCTION public.nuevo_perfil()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare inv public.invitaciones;
begin
  select * into inv from public.invitaciones where lower(correo) = lower(new.email) order by creado limit 1;
  insert into public.perfiles (id, correo, nombre, clinica_id, rol)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nombre', split_part(new.email,'@',1)),
          inv.clinica_id, coalesce(inv.rol, 'recepcion'))
  on conflict (id) do nothing;
  if inv.id is not null then delete from public.invitaciones where id = inv.id; end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.pedir_hora(p_paciente uuid, p_dia date, p_franja text, p_servicio text, p_motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_correo text; v_pac record; v_id uuid;
begin
  select lower(email) into v_correo from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_correo is null then raise exception 'Confirma tu correo para pedir horas'; end if;
  select p.id, p.clinica_id, p.tutor_id into v_pac from public.pacientes p join public.tutores t on t.id = p.tutor_id
    where p.id = p_paciente and lower(t.correo) = v_correo;
  if v_pac.id is null then raise exception 'Mascota no encontrada'; end if;
  if p_dia is null or p_dia < current_date or p_dia > current_date + 120 then raise exception 'Elige un día dentro de los próximos 4 meses'; end if;
  if (select count(*) from public.solicitudes s where s.tutor_id = v_pac.tutor_id and s.estado = 'pendiente') >= 3 then
    raise exception 'Ya tienes 3 solicitudes pendientes. La clínica te contactará pronto.';
  end if;
  insert into public.solicitudes (clinica_id, paciente_id, tutor_id, servicio, dia, franja, motivo)
  values (v_pac.clinica_id, v_pac.id, v_pac.tutor_id, left(coalesce(nullif(trim(p_servicio), ''), 'Consulta'), 40), p_dia,
          case when p_franja in ('Mañana','Tarde') then p_franja else 'Cualquiera' end, left(nullif(trim(p_motivo), ''), 500))
  returning id into v_id;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.proteger_firma()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if new.firma is distinct from old.firma and auth.uid() is not null and auth.uid() <> new.id then
    raise exception 'Solo cada profesional puede cambiar su propia firma';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.proteger_plan()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user in ('anon', 'authenticated') then
    new.plan := old.plan;
    new.plan_hasta := old.plan_hasta;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.responder_presupuesto(p_id uuid, p_acepta boolean, p_nombre text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_correo text;
begin
  select lower(email) into v_correo from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_correo is null then raise exception 'Confirma tu correo'; end if;
  if coalesce(trim(p_nombre), '') = '' then raise exception 'Escribe tu nombre'; end if;
  update public.presupuestos x set estado = case when p_acepta then 'aceptado' else 'rechazado' end,
    respuesta_nombre = left(trim(p_nombre), 120), respondido = now()
  where x.id = p_id and x.estado = 'enviado'
    and exists (select 1 from public.pacientes p join public.tutores t on t.id = p.tutor_id where p.id = x.paciente_id and lower(t.correo) = v_correo);
  if not found then raise exception 'Este presupuesto ya no está disponible'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.soy_tutor()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from public.tutores t join auth.users u on lower(u.email) = lower(t.correo)
                 where u.id = auth.uid() and u.email_confirmed_at is not null);
$function$;

CREATE OR REPLACE FUNCTION public.soy_vendedor()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from public.plataforma_admins where usuario = auth.uid());
$function$;

CREATE OR REPLACE FUNCTION public.ver_caducadas()
 RETURNS TABLE(clinica_id uuid, desde timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  return query select x.clinica_id, x.desde from public.caducadas x;
end $function$;

CREATE OR REPLACE FUNCTION public.ver_opiniones()
 RETURNS TABLE(creado timestamp with time zone, clinica text, nombre text, correo text, respuestas jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  return query select o.creado, c.nombre::text, f.nombre::text, u.email::text, o.respuestas
    from public.opiniones o join auth.users u on u.id = o.usuario
    left join public.perfiles f on f.id = o.usuario left join public.clinicas c on c.id = o.clinica_id
    order by o.creado desc;
end $function$;

CREATE OR REPLACE FUNCTION public.ver_pruebas()
 RETURNS TABLE(clinica_id uuid, hasta date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  return query select x.clinica_id, x.hasta from public.pruebas x;
end $function$;

CREATE OR REPLACE FUNCTION public.ver_topes()
 RETURNS TABLE(clinica_id uuid, pacientes integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  return query select x.clinica_id, x.pacientes from public.pruebas x where x.pacientes is not null;
end $function$;

CREATE OR REPLACE FUNCTION public.verificar_documento(p_codigo text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('tipo', d.tipo, 'folio', d.folio, 'fecha', d.fecha, 'contenido', d.contenido,
    'hash', d.hash, 'codigo', d.codigo, 'anulado', d.anulado, 'anulado_motivo', d.anulado_motivo)
  from public.documentos d where d.codigo = upper(trim(p_codigo));
$function$;

CREATE OR REPLACE FUNCTION privado.recordar_clave()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  begin
    insert into privado.clave_anterior (usuario, huella) values (old.id, old.encrypted_password)
      on conflict (usuario) do update set huella = excluded.huella, en = now();
  exception when others then raise warning 'No se pudo recordar la clave anterior: %', sqlerrm;
  end;
  return null;
end $function$;

-- ================= Tablas =================
create table if not exists privado.clave_anterior (
  usuario uuid not null,
  huella text not null,
  en timestamp with time zone default now() not null
);
alter table privado.clave_anterior enable row level security;

create table if not exists privado.clave_intentos (
  usuario uuid not null,
  en timestamp with time zone default now() not null
);
alter table privado.clave_intentos enable row level security;

create table if not exists public.auditoria (
  id bigint generated always as identity not null,
  clinica_id uuid not null,
  en timestamp with time zone default clock_timestamp() not null,
  usuario uuid,
  tabla text not null,
  fila_id uuid,
  accion text not null,
  campos text[],
  resumen text
);
alter table public.auditoria enable row level security;

create table if not exists public.bianca_uso (
  usuario uuid not null,
  dia date default ((now() AT TIME ZONE 'America/Santiago'::text))::date not null,
  preguntas integer default 0 not null
);
alter table public.bianca_uso enable row level security;

create table if not exists public.bloqueos (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  veterinario text,
  desde date not null,
  hasta date not null,
  hora_inicio time without time zone,
  hora_fin time without time zone,
  motivo text,
  creado_por uuid default auth.uid(),
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.bloqueos enable row level security;

create table if not exists public.borrados (
  id bigint generated always as identity not null,
  clinica_id uuid not null,
  tabla text not null,
  fila_id uuid not null,
  en timestamp with time zone default clock_timestamp() not null
);
alter table public.borrados enable row level security;

create table if not exists public.caducadas (
  clinica_id uuid not null,
  desde timestamp with time zone default now() not null
);
alter table public.caducadas enable row level security;

create table if not exists public.campanas (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  nombre text not null,
  segmento jsonb default '{}'::jsonb not null,
  mensaje text not null,
  enviados jsonb default '[]'::jsonb not null,
  creado_por uuid,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.campanas enable row level security;

create table if not exists public.cierres_caja (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  fecha date default CURRENT_DATE not null,
  esperado jsonb default '{}'::jsonb not null,
  contado_efectivo numeric(12,0),
  diferencia numeric(12,0),
  nota text,
  cerrado_por uuid default auth.uid(),
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.cierres_caja enable row level security;

create table if not exists public.cirugias (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  paciente_id uuid not null,
  fecha timestamp with time zone not null,
  procedimiento text not null,
  estado text default 'programada'::text not null,
  cirujano_id uuid,
  anestesista text,
  asa text,
  duracion_min integer,
  preop jsonb default '{}'::jsonb not null,
  protocolo text,
  monitoreo jsonb default '[]'::jsonb not null,
  descripcion text,
  complicaciones text,
  postop text,
  consentimiento jsonb,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.cirugias enable row level security;

create table if not exists public.citas (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  inicio timestamp with time zone not null,
  duracion_min integer default 30 not null,
  veterinario text not null,
  paciente_id uuid,
  tutor_id uuid,
  tutor_nombre text,
  telefono text,
  correo text,
  mascota text,
  especie text,
  motivo text,
  estado text default 'agendada'::text not null,
  origen text default 'app'::text not null,
  evento_google_id text,
  recordatorio_enviado timestamp with time zone,
  creado_por uuid,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.citas enable row level security;

create table if not exists public.clinicas (
  id uuid default gen_random_uuid() not null,
  nombre text not null,
  rut text,
  direccion text,
  ciudad text,
  telefono text,
  correo text,
  sitio_web text,
  logo text,
  minutos_cita integer default 30 not null,
  zona text default 'America/Santiago'::text not null,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null,
  plan text default 'Prueba'::text not null,
  plan_hasta date,
  puntos_pct numeric default 0 not null,
  cobros jsonb
);
alter table public.clinicas enable row level security;

create table if not exists public.compras (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  proveedor_id uuid,
  fecha timestamp with time zone default now() not null,
  estado text default 'borrador'::text not null,
  items jsonb default '[]'::jsonb not null,
  total numeric default 0 not null,
  factura text,
  recibida_en timestamp with time zone,
  notas text,
  creado_por uuid,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.compras enable row level security;

create table if not exists public.consultas (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  paciente_id uuid not null,
  fecha timestamp with time zone default now() not null,
  veterinario_id uuid,
  motivo text,
  anamnesis text,
  examen text,
  peso_kg numeric(6,2),
  temperatura numeric(4,1),
  diagnostico text,
  tratamiento text,
  indicaciones text,
  proximo_control date,
  creado_por uuid default auth.uid(),
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null,
  hallazgos jsonb,
  odontograma jsonb
);
alter table public.consultas enable row level security;

create table if not exists public.cuentas (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  fecha timestamp with time zone default now() not null,
  paciente_id uuid,
  tutor_id uuid,
  cliente text,
  estado text default 'abierta'::text not null,
  items jsonb default '[]'::jsonb not null,
  pagos jsonb default '[]'::jsonb not null,
  total numeric(12,0) default 0 not null,
  pagado numeric(12,0) default 0 not null,
  veterinario_id uuid,
  notas text,
  creado_por uuid default auth.uid(),
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.cuentas enable row level security;

create table if not exists public.documentos (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  folio bigint,
  tipo text not null,
  paciente_id uuid not null,
  consulta_id uuid,
  fecha timestamp with time zone default now() not null,
  contenido jsonb not null,
  firma_img text,
  firmado_por uuid default auth.uid() not null,
  codigo text not null,
  hash text not null,
  anulado boolean default false not null,
  anulado_motivo text,
  enviado_a text[],
  enviado_en timestamp with time zone,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.documentos enable row level security;

create table if not exists public.examenes (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  paciente_id uuid not null,
  tipo text default 'Laboratorio'::text not null,
  examen text not null,
  fecha date default CURRENT_DATE not null,
  estado text default 'solicitado'::text not null,
  laboratorio text,
  resultados jsonb default '[]'::jsonb not null,
  informe text,
  adjuntos jsonb default '[]'::jsonb not null,
  visible_tutor boolean default false not null,
  listo_en timestamp with time zone,
  solicitado_por uuid,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.examenes enable row level security;

create table if not exists public.hospitalizaciones (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  paciente_id uuid not null,
  area text default 'Hospitalización'::text not null,
  cama text,
  ingreso timestamp with time zone default now() not null,
  alta timestamp with time zone,
  estado text default 'internado'::text not null,
  motivo text,
  diagnostico text,
  veterinario_id uuid,
  indicaciones jsonb default '[]'::jsonb not null,
  registros jsonb default '[]'::jsonb not null,
  indicaciones_alta text,
  dias_cobrados integer default 0 not null,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.hospitalizaciones enable row level security;

create table if not exists public.invitaciones (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid not null,
  correo text not null,
  rol text default 'veterinario'::text not null,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.invitaciones enable row level security;

create table if not exists public.movimientos (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  producto_id uuid not null,
  fecha timestamp with time zone default now() not null,
  cantidad numeric(10,2) not null,
  tipo text default 'Ajuste'::text not null,
  lote text,
  vence date,
  costo_unit numeric(12,0),
  cuenta_id uuid,
  paciente_id uuid,
  nota text,
  creado_por uuid default auth.uid(),
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.movimientos enable row level security;

create table if not exists public.opiniones (
  usuario uuid not null,
  clinica_id uuid,
  creado timestamp with time zone default now() not null,
  respuestas jsonb not null
);
alter table public.opiniones enable row level security;

create table if not exists public.pacientes (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  tutor_id uuid,
  nombre text not null,
  especie text default 'Perro'::text not null,
  raza text,
  sexo text,
  nacimiento date,
  color text,
  chip text,
  esterilizado boolean default false not null,
  alergias text,
  notas text,
  fallecido boolean default false not null,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null,
  nota_tutor text,
  actualizado_tutor timestamp with time zone
);
alter table public.pacientes enable row level security;

create table if not exists public.peluqueria (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  paciente_id uuid not null,
  fecha timestamp with time zone not null,
  servicios jsonb default '[]'::jsonb not null,
  precio numeric default 0 not null,
  estado text default 'agendado'::text not null,
  peluquero text,
  indicaciones text,
  comportamiento text,
  observaciones text,
  fotos jsonb default '[]'::jsonb not null,
  cobrado boolean default false not null,
  avisado timestamp with time zone,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.peluqueria enable row level security;

create table if not exists public.perfiles (
  id uuid not null,
  clinica_id uuid,
  nombre text default ''::text not null,
  correo text,
  rol text default 'recepcion'::text not null,
  agenda_nombre text,
  horario jsonb,
  rut text,
  titulo text,
  firma text,
  activo boolean default true not null,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null,
  manual_enviado text,
  manual_enviado_en timestamp with time zone
);
alter table public.perfiles enable row level security;

create table if not exists public.plataforma_admins (
  usuario uuid not null
);
alter table public.plataforma_admins enable row level security;

create table if not exists public.presupuestos (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  paciente_id uuid not null,
  tutor_id uuid,
  fecha timestamp with time zone default now() not null,
  titulo text not null,
  items jsonb default '[]'::jsonb not null,
  total numeric default 0 not null,
  validez_dias integer default 15 not null,
  notas text,
  estado text default 'borrador'::text not null,
  respuesta_nombre text,
  respondido timestamp with time zone,
  cuenta_id uuid,
  creado_por uuid,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.presupuestos enable row level security;

create table if not exists public.productos (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  nombre text not null,
  tipo text default 'Servicio'::text not null,
  area text default 'Consulta'::text not null,
  codigo text,
  unidad text default 'unidad'::text,
  precio numeric(12,0) default 0 not null,
  costo numeric(12,0) default 0 not null,
  controla_stock boolean default false not null,
  stock_minimo numeric(10,2) default 0 not null,
  activo boolean default true not null,
  notas text,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.productos enable row level security;

create table if not exists public.proveedores (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  nombre text not null,
  rut text,
  contacto text,
  telefono text,
  correo text,
  condiciones text,
  notas text,
  activo boolean default true not null,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.proveedores enable row level security;

create table if not exists public.pruebas (
  clinica_id uuid not null,
  hasta date not null,
  pacientes integer
);
alter table public.pruebas enable row level security;

create table if not exists public.solicitudes (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  paciente_id uuid not null,
  tutor_id uuid,
  servicio text default 'Consulta'::text not null,
  dia date not null,
  franja text default 'Cualquiera'::text not null,
  motivo text,
  estado text default 'pendiente'::text not null,
  respuesta text,
  cita_id uuid,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.solicitudes enable row level security;

create table if not exists public.turnos (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  perfil_id uuid not null,
  fecha date not null,
  tipo text default 'Turno'::text not null,
  inicio time without time zone,
  fin time without time zone,
  nota text,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.turnos enable row level security;

create table if not exists public.tutores (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  nombre text not null,
  rut text,
  telefono text,
  correo text,
  direccion text,
  acepta_ofertas boolean default false not null,
  notas text,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null,
  actualizado_tutor timestamp with time zone
);
alter table public.tutores enable row level security;

create table if not exists public.vacunas (
  id uuid default gen_random_uuid() not null,
  clinica_id uuid default mi_clinica() not null,
  paciente_id uuid not null,
  tipo text default 'Vacuna'::text not null,
  producto text not null,
  fecha date default CURRENT_DATE not null,
  proxima date,
  lote text,
  veterinario_id uuid,
  notas text,
  recordatorio_enviado timestamp with time zone,
  creado timestamp with time zone default now() not null,
  actualizado timestamp with time zone default now() not null
);
alter table public.vacunas enable row level security;

-- ================= Restricciones =================
alter table privado.clave_anterior add constraint clave_anterior_pkey PRIMARY KEY (usuario);
alter table public.auditoria add constraint auditoria_pkey PRIMARY KEY (id);
alter table public.bianca_uso add constraint bianca_uso_pkey PRIMARY KEY (usuario, dia);
alter table public.bloqueos add constraint bloqueos_pkey PRIMARY KEY (id);
alter table public.borrados add constraint borrados_pkey PRIMARY KEY (id);
alter table public.caducadas add constraint caducadas_pkey PRIMARY KEY (clinica_id);
alter table public.campanas add constraint campanas_pkey PRIMARY KEY (id);
alter table public.cierres_caja add constraint cierres_caja_pkey PRIMARY KEY (id);
alter table public.cirugias add constraint cirugias_pkey PRIMARY KEY (id);
alter table public.citas add constraint citas_pkey PRIMARY KEY (id);
alter table public.clinicas add constraint clinicas_pkey PRIMARY KEY (id);
alter table public.compras add constraint compras_pkey PRIMARY KEY (id);
alter table public.consultas add constraint consultas_pkey PRIMARY KEY (id);
alter table public.cuentas add constraint cuentas_pkey PRIMARY KEY (id);
alter table public.documentos add constraint documentos_pkey PRIMARY KEY (id);
alter table public.examenes add constraint examenes_pkey PRIMARY KEY (id);
alter table public.hospitalizaciones add constraint hospitalizaciones_pkey PRIMARY KEY (id);
alter table public.invitaciones add constraint invitaciones_pkey PRIMARY KEY (id);
alter table public.movimientos add constraint movimientos_pkey PRIMARY KEY (id);
alter table public.opiniones add constraint opiniones_pkey PRIMARY KEY (usuario);
alter table public.pacientes add constraint pacientes_pkey PRIMARY KEY (id);
alter table public.peluqueria add constraint peluqueria_pkey PRIMARY KEY (id);
alter table public.perfiles add constraint perfiles_pkey PRIMARY KEY (id);
alter table public.plataforma_admins add constraint plataforma_admins_pkey PRIMARY KEY (usuario);
alter table public.presupuestos add constraint presupuestos_pkey PRIMARY KEY (id);
alter table public.productos add constraint productos_pkey PRIMARY KEY (id);
alter table public.proveedores add constraint proveedores_pkey PRIMARY KEY (id);
alter table public.pruebas add constraint pruebas_pkey PRIMARY KEY (clinica_id);
alter table public.solicitudes add constraint solicitudes_pkey PRIMARY KEY (id);
alter table public.turnos add constraint turnos_pkey PRIMARY KEY (id);
alter table public.tutores add constraint tutores_pkey PRIMARY KEY (id);
alter table public.vacunas add constraint vacunas_pkey PRIMARY KEY (id);
alter table public.documentos add constraint documentos_codigo_key UNIQUE (codigo);
alter table public.invitaciones add constraint invitaciones_clinica_id_correo_key UNIQUE (clinica_id, correo);
alter table public.auditoria add constraint auditoria_accion_check CHECK ((accion = ANY (ARRAY['crear'::text, 'cambiar'::text, 'borrar'::text])));
alter table public.bloqueos add constraint bloqueos_check CHECK ((hasta >= desde));
alter table public.bloqueos add constraint bloqueos_check1 CHECK ((((hora_inicio IS NULL) AND (hora_fin IS NULL)) OR ((hora_inicio IS NOT NULL) AND (hora_fin IS NOT NULL) AND (hora_fin > hora_inicio))));
alter table public.cirugias add constraint cirugias_estado_check CHECK ((estado = ANY (ARRAY['programada'::text, 'en_curso'::text, 'realizada'::text, 'cancelada'::text])));
alter table public.citas add constraint citas_duracion_min_check CHECK (((duracion_min >= 5) AND (duracion_min <= 480)));
alter table public.citas add constraint citas_estado_check CHECK ((estado = ANY (ARRAY['agendada'::text, 'confirmada'::text, 'atendida'::text, 'no_asistio'::text, 'cancelada'::text])));
alter table public.citas add constraint citas_origen_check CHECK ((origen = ANY (ARRAY['app'::text, 'web'::text])));
alter table public.clinicas add constraint clinicas_minutos_cita_check CHECK (((minutos_cita >= 5) AND (minutos_cita <= 240)));
alter table public.clinicas add constraint clinicas_puntos_pct_check CHECK (((puntos_pct >= (0)::numeric) AND (puntos_pct <= (20)::numeric)));
alter table public.compras add constraint compras_estado_check CHECK ((estado = ANY (ARRAY['borrador'::text, 'enviada'::text, 'recibida'::text, 'anulada'::text])));
alter table public.cuentas add constraint cuentas_estado_check CHECK ((estado = ANY (ARRAY['abierta'::text, 'cerrada'::text, 'anulada'::text])));
alter table public.documentos add constraint documentos_tipo_check CHECK ((tipo = ANY (ARRAY['receta'::text, 'orden'::text])));
alter table public.examenes add constraint examenes_estado_check CHECK ((estado = ANY (ARRAY['solicitado'::text, 'en_proceso'::text, 'listo'::text])));
alter table public.hospitalizaciones add constraint hospitalizaciones_estado_check CHECK ((estado = ANY (ARRAY['internado'::text, 'alta'::text, 'fallecido'::text])));
alter table public.invitaciones add constraint invitaciones_rol_check CHECK ((rol = ANY (ARRAY['admin'::text, 'veterinario'::text, 'recepcion'::text])));
alter table public.movimientos add constraint movimientos_cantidad_check CHECK ((cantidad <> (0)::numeric));
alter table public.pacientes add constraint pacientes_sexo_check CHECK (((sexo = ANY (ARRAY['Macho'::text, 'Hembra'::text])) OR (sexo IS NULL)));
alter table public.peluqueria add constraint peluqueria_estado_check CHECK ((estado = ANY (ARRAY['agendado'::text, 'en_proceso'::text, 'listo'::text, 'entregado'::text, 'cancelado'::text])));
alter table public.perfiles add constraint perfiles_rol_check CHECK ((rol = ANY (ARRAY['admin'::text, 'veterinario'::text, 'recepcion'::text])));
alter table public.presupuestos add constraint presupuestos_estado_check CHECK ((estado = ANY (ARRAY['borrador'::text, 'enviado'::text, 'aceptado'::text, 'rechazado'::text, 'convertido'::text])));
alter table public.productos add constraint productos_costo_check CHECK ((costo >= (0)::numeric));
alter table public.productos add constraint productos_precio_check CHECK ((precio >= (0)::numeric));
alter table public.pruebas add constraint pruebas_pacientes_check CHECK (((pacientes >= 1) AND (pacientes <= 1000)));
alter table public.solicitudes add constraint solicitudes_estado_check CHECK ((estado = ANY (ARRAY['pendiente'::text, 'agendada'::text, 'rechazada'::text])));
alter table public.turnos add constraint turnos_tipo_check CHECK ((tipo = ANY (ARRAY['Turno'::text, 'Guardia'::text, 'Libre'::text, 'Vacaciones'::text, 'Licencia'::text, 'Capacitación'::text])));
alter table public.vacunas add constraint vacunas_tipo_check CHECK ((tipo = ANY (ARRAY['Vacuna'::text, 'Antiparasitario interno'::text, 'Antiparasitario externo'::text, 'Otro'::text])));
alter table privado.clave_anterior add constraint clave_anterior_usuario_fkey FOREIGN KEY (usuario) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table privado.clave_intentos add constraint clave_intentos_usuario_fkey FOREIGN KEY (usuario) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.bianca_uso add constraint bianca_uso_usuario_fkey FOREIGN KEY (usuario) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.bloqueos add constraint bloqueos_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.caducadas add constraint caducadas_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.campanas add constraint campanas_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.campanas add constraint campanas_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES perfiles(id);
alter table public.cierres_caja add constraint cierres_caja_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.cirugias add constraint cirugias_cirujano_id_fkey FOREIGN KEY (cirujano_id) REFERENCES perfiles(id);
alter table public.cirugias add constraint cirugias_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.cirugias add constraint cirugias_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE CASCADE;
alter table public.citas add constraint citas_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.citas add constraint citas_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES perfiles(id);
alter table public.citas add constraint citas_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE SET NULL;
alter table public.citas add constraint citas_tutor_id_fkey FOREIGN KEY (tutor_id) REFERENCES tutores(id) ON DELETE SET NULL;
alter table public.compras add constraint compras_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.compras add constraint compras_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES perfiles(id);
alter table public.compras add constraint compras_proveedor_id_fkey FOREIGN KEY (proveedor_id) REFERENCES proveedores(id) ON DELETE SET NULL;
alter table public.consultas add constraint consultas_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.consultas add constraint consultas_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES perfiles(id);
alter table public.consultas add constraint consultas_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE CASCADE;
alter table public.consultas add constraint consultas_veterinario_id_fkey FOREIGN KEY (veterinario_id) REFERENCES perfiles(id);
alter table public.cuentas add constraint cuentas_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.cuentas add constraint cuentas_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE SET NULL;
alter table public.cuentas add constraint cuentas_tutor_id_fkey FOREIGN KEY (tutor_id) REFERENCES tutores(id) ON DELETE SET NULL;
alter table public.cuentas add constraint cuentas_veterinario_id_fkey FOREIGN KEY (veterinario_id) REFERENCES perfiles(id);
alter table public.documentos add constraint documentos_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.documentos add constraint documentos_consulta_id_fkey FOREIGN KEY (consulta_id) REFERENCES consultas(id) ON DELETE SET NULL;
alter table public.documentos add constraint documentos_firmado_por_fkey FOREIGN KEY (firmado_por) REFERENCES perfiles(id);
alter table public.documentos add constraint documentos_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE CASCADE;
alter table public.examenes add constraint examenes_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.examenes add constraint examenes_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE CASCADE;
alter table public.examenes add constraint examenes_solicitado_por_fkey FOREIGN KEY (solicitado_por) REFERENCES perfiles(id);
alter table public.hospitalizaciones add constraint hospitalizaciones_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.hospitalizaciones add constraint hospitalizaciones_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE CASCADE;
alter table public.hospitalizaciones add constraint hospitalizaciones_veterinario_id_fkey FOREIGN KEY (veterinario_id) REFERENCES perfiles(id);
alter table public.invitaciones add constraint invitaciones_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.movimientos add constraint movimientos_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.movimientos add constraint movimientos_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE SET NULL;
alter table public.movimientos add constraint movimientos_producto_id_fkey FOREIGN KEY (producto_id) REFERENCES productos(id) ON DELETE CASCADE;
alter table public.opiniones add constraint opiniones_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.opiniones add constraint opiniones_usuario_fkey FOREIGN KEY (usuario) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.pacientes add constraint pacientes_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.pacientes add constraint pacientes_tutor_id_fkey FOREIGN KEY (tutor_id) REFERENCES tutores(id) ON DELETE SET NULL;
alter table public.peluqueria add constraint peluqueria_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.peluqueria add constraint peluqueria_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE CASCADE;
alter table public.perfiles add constraint perfiles_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE SET NULL;
alter table public.perfiles add constraint perfiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.plataforma_admins add constraint plataforma_admins_usuario_fkey FOREIGN KEY (usuario) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.presupuestos add constraint presupuestos_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.presupuestos add constraint presupuestos_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES perfiles(id);
alter table public.presupuestos add constraint presupuestos_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE CASCADE;
alter table public.presupuestos add constraint presupuestos_tutor_id_fkey FOREIGN KEY (tutor_id) REFERENCES tutores(id) ON DELETE SET NULL;
alter table public.productos add constraint productos_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.proveedores add constraint proveedores_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.pruebas add constraint pruebas_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.solicitudes add constraint solicitudes_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.solicitudes add constraint solicitudes_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE CASCADE;
alter table public.solicitudes add constraint solicitudes_tutor_id_fkey FOREIGN KEY (tutor_id) REFERENCES tutores(id) ON DELETE SET NULL;
alter table public.turnos add constraint turnos_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.turnos add constraint turnos_perfil_id_fkey FOREIGN KEY (perfil_id) REFERENCES perfiles(id) ON DELETE CASCADE;
alter table public.tutores add constraint tutores_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.vacunas add constraint vacunas_clinica_id_fkey FOREIGN KEY (clinica_id) REFERENCES clinicas(id) ON DELETE CASCADE;
alter table public.vacunas add constraint vacunas_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE CASCADE;
alter table public.vacunas add constraint vacunas_veterinario_id_fkey FOREIGN KEY (veterinario_id) REFERENCES perfiles(id);

-- ================= Índices =================
CREATE INDEX auditoria_clinica ON public.auditoria USING btree (clinica_id, en DESC);
CREATE INDEX bloqueos_actualizado ON public.bloqueos USING btree (actualizado);
CREATE INDEX bloqueos_clinica ON public.bloqueos USING btree (clinica_id, desde, hasta);
CREATE INDEX borrados_clinica ON public.borrados USING btree (clinica_id, en);
CREATE INDEX campanas_actualizado ON public.campanas USING btree (actualizado);
CREATE INDEX cierres_caja_actualizado ON public.cierres_caja USING btree (actualizado);
CREATE INDEX cierres_clinica ON public.cierres_caja USING btree (clinica_id, fecha);
CREATE INDEX cirugias_actualizado ON public.cirugias USING btree (actualizado);
CREATE INDEX cirugias_clinica ON public.cirugias USING btree (clinica_id, fecha);
CREATE INDEX cirugias_paciente ON public.cirugias USING btree (paciente_id);
CREATE INDEX citas_actualizado ON public.citas USING btree (actualizado);
CREATE INDEX citas_inicio ON public.citas USING btree (clinica_id, inicio);
CREATE INDEX clinicas_actualizado ON public.clinicas USING btree (actualizado);
CREATE INDEX compras_actualizado ON public.compras USING btree (actualizado);
CREATE INDEX compras_clinica ON public.compras USING btree (clinica_id, fecha);
CREATE INDEX consultas_actualizado ON public.consultas USING btree (actualizado);
CREATE INDEX consultas_paciente ON public.consultas USING btree (paciente_id, fecha DESC);
CREATE INDEX cuentas_actualizado ON public.cuentas USING btree (actualizado);
CREATE INDEX cuentas_clinica ON public.cuentas USING btree (clinica_id, fecha);
CREATE INDEX cuentas_paciente ON public.cuentas USING btree (paciente_id);
CREATE INDEX documentos_actualizado ON public.documentos USING btree (actualizado);
CREATE INDEX documentos_paciente ON public.documentos USING btree (paciente_id, fecha DESC);
CREATE INDEX examenes_actualizado ON public.examenes USING btree (actualizado);
CREATE INDEX examenes_clinica ON public.examenes USING btree (clinica_id, estado);
CREATE INDEX examenes_paciente ON public.examenes USING btree (paciente_id);
CREATE INDEX hosp_clinica ON public.hospitalizaciones USING btree (clinica_id, estado);
CREATE INDEX hosp_paciente ON public.hospitalizaciones USING btree (paciente_id);
CREATE INDEX hospitalizaciones_actualizado ON public.hospitalizaciones USING btree (actualizado);
CREATE INDEX invitaciones_actualizado ON public.invitaciones USING btree (actualizado);
CREATE INDEX movimientos_actualizado ON public.movimientos USING btree (actualizado);
CREATE INDEX movimientos_clinica ON public.movimientos USING btree (clinica_id, fecha);
CREATE INDEX movimientos_producto ON public.movimientos USING btree (producto_id);
CREATE INDEX pacientes_actualizado ON public.pacientes USING btree (actualizado);
CREATE INDEX pacientes_clinica ON public.pacientes USING btree (clinica_id);
CREATE INDEX pacientes_tutor ON public.pacientes USING btree (tutor_id);
CREATE INDEX peluqueria_actualizado ON public.peluqueria USING btree (actualizado);
CREATE INDEX peluqueria_clinica ON public.peluqueria USING btree (clinica_id, fecha);
CREATE INDEX perfiles_actualizado ON public.perfiles USING btree (actualizado);
CREATE INDEX presupuestos_actualizado ON public.presupuestos USING btree (actualizado);
CREATE INDEX presupuestos_clinica ON public.presupuestos USING btree (clinica_id, estado);
CREATE INDEX presupuestos_paciente ON public.presupuestos USING btree (paciente_id);
CREATE INDEX clave_intentos_usuario ON privado.clave_intentos USING btree (usuario, en);
CREATE INDEX productos_actualizado ON public.productos USING btree (actualizado);
CREATE INDEX productos_clinica ON public.productos USING btree (clinica_id);
CREATE INDEX proveedores_actualizado ON public.proveedores USING btree (actualizado);
CREATE INDEX solicitudes_actualizado ON public.solicitudes USING btree (actualizado);
CREATE INDEX solicitudes_clinica ON public.solicitudes USING btree (clinica_id, estado);
CREATE INDEX turnos_actualizado ON public.turnos USING btree (actualizado);
CREATE INDEX turnos_clinica ON public.turnos USING btree (clinica_id, fecha);
CREATE INDEX tutores_actualizado ON public.tutores USING btree (actualizado);
CREATE INDEX tutores_clinica ON public.tutores USING btree (clinica_id);
CREATE INDEX vacunas_actualizado ON public.vacunas USING btree (actualizado);
CREATE INDEX vacunas_proxima ON public.vacunas USING btree (proxima) WHERE (recordatorio_enviado IS NULL);

-- ================= Permisos por fila =================
create policy "admin lee auditoria" on public.auditoria as PERMISSIVE for SELECT to public using (((clinica_id = mi_clinica()) AND es_admin()));
create policy clinica_vigente on public.auditoria as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "admin cierra" on public.bloqueos as PERMISSIVE for ALL to public using (((clinica_id = mi_clinica()) AND es_admin())) with check (((clinica_id = mi_clinica()) AND es_admin()));
create policy clinica_vigente on public.bloqueos as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo ve cierres" on public.bloqueos as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy clinica_vigente on public.borrados as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo ve borrados" on public.borrados as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy "admin borra" on public.campanas as PERMISSIVE for DELETE to public using (((clinica_id = mi_clinica()) AND es_admin()));
create policy clinica_vigente on public.campanas as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.campanas as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo corrige" on public.campanas as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.campanas as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy clinica_vigente on public.cierres_caja as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.cierres_caja as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo borra" on public.cierres_caja as PERMISSIVE for DELETE to public using (((clinica_id = mi_clinica()) AND (es_admin() OR ('cierres_caja'::text = 'movimientos'::text))));
create policy "equipo corrige" on public.cierres_caja as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.cierres_caja as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy "admin borra" on public.cirugias as PERMISSIVE for DELETE to public using (((clinica_id = mi_clinica()) AND es_admin()));
create policy clinica_vigente on public.cirugias as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.cirugias as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo corrige" on public.cirugias as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.cirugias as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy clinica_vigente on public.citas as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo trabaja" on public.citas as PERMISSIVE for ALL to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "admin edita clinica" on public.clinicas as PERMISSIVE for UPDATE to public using (((id = mi_clinica()) AND es_admin())) with check ((id = mi_clinica()));
create policy "ver mi clinica" on public.clinicas as PERMISSIVE for SELECT to public using ((id = mi_clinica()));
create policy "admin borra" on public.compras as PERMISSIVE for DELETE to public using (((clinica_id = mi_clinica()) AND es_admin()));
create policy clinica_vigente on public.compras as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.compras as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo corrige" on public.compras as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.compras as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy "admin borra" on public.consultas as PERMISSIVE for DELETE to public using (((clinica_id = mi_clinica()) AND es_admin()));
create policy clinica_vigente on public.consultas as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.consultas as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo corrige" on public.consultas as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.consultas as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy clinica_vigente on public.cuentas as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.cuentas as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo borra" on public.cuentas as PERMISSIVE for DELETE to public using (((clinica_id = mi_clinica()) AND (es_admin() OR ('cuentas'::text = 'movimientos'::text))));
create policy "equipo corrige" on public.cuentas as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.cuentas as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy "admin anula" on public.documentos as PERMISSIVE for UPDATE to public using (((clinica_id = mi_clinica()) AND (es_admin() OR (firmado_por = auth.uid())))) with check ((clinica_id = mi_clinica()));
create policy clinica_vigente on public.documentos as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo lee documentos" on public.documentos as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy "profesional firma" on public.documentos as PERMISSIVE for INSERT to public with check (((clinica_id = mi_clinica()) AND (firmado_por = auth.uid()) AND (mi_rol() = ANY (ARRAY['veterinario'::text, 'admin'::text]))));
create policy "admin borra" on public.examenes as PERMISSIVE for DELETE to public using (((clinica_id = mi_clinica()) AND es_admin()));
create policy clinica_vigente on public.examenes as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.examenes as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo corrige" on public.examenes as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.examenes as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy "admin borra" on public.hospitalizaciones as PERMISSIVE for DELETE to public using (((clinica_id = mi_clinica()) AND es_admin()));
create policy clinica_vigente on public.hospitalizaciones as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.hospitalizaciones as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo corrige" on public.hospitalizaciones as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.hospitalizaciones as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy "admin invita" on public.invitaciones as PERMISSIVE for ALL to public using ((es_admin() AND (clinica_id = mi_clinica()))) with check ((es_admin() AND (clinica_id = mi_clinica())));
create policy clinica_vigente on public.invitaciones as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy clinica_vigente on public.movimientos as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.movimientos as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo borra" on public.movimientos as PERMISSIVE for DELETE to public using (((clinica_id = mi_clinica()) AND (es_admin() OR ('movimientos'::text = 'movimientos'::text))));
create policy "equipo corrige" on public.movimientos as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.movimientos as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy clinica_vigente on public.opiniones as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy clinica_vigente on public.pacientes as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo trabaja" on public.pacientes as PERMISSIVE for ALL to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy clinica_vigente on public.peluqueria as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.peluqueria as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo borra" on public.peluqueria as PERMISSIVE for DELETE to public using ((clinica_id = mi_clinica()));
create policy "equipo corrige" on public.peluqueria as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.peluqueria as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy "admin edita equipo" on public.perfiles as PERMISSIVE for UPDATE to public using ((es_admin() AND (clinica_id = mi_clinica()))) with check ((clinica_id = mi_clinica()));
create policy "cada uno edita lo suyo" on public.perfiles as PERMISSIVE for UPDATE to public using (((id = auth.uid()) AND es_miembro())) with check (((id = auth.uid()) AND (rol = mi_rol()) AND (clinica_id = mi_clinica()) AND activo));
create policy "ver equipo" on public.perfiles as PERMISSIVE for SELECT to public using (((id = auth.uid()) OR (clinica_id = mi_clinica())));
create policy "admin borra" on public.presupuestos as PERMISSIVE for DELETE to public using (((clinica_id = mi_clinica()) AND es_admin()));
create policy clinica_vigente on public.presupuestos as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.presupuestos as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo corrige" on public.presupuestos as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.presupuestos as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy clinica_vigente on public.productos as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.productos as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo borra" on public.productos as PERMISSIVE for DELETE to public using (((clinica_id = mi_clinica()) AND (es_admin() OR ('productos'::text = 'movimientos'::text))));
create policy "equipo corrige" on public.productos as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.productos as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy "admin borra" on public.proveedores as PERMISSIVE for DELETE to public using (((clinica_id = mi_clinica()) AND es_admin()));
create policy clinica_vigente on public.proveedores as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.proveedores as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo corrige" on public.proveedores as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.proveedores as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy clinica_vigente on public.pruebas as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy clinica_vigente on public.solicitudes as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo agrega" on public.solicitudes as PERMISSIVE for INSERT to public with check ((clinica_id = mi_clinica()));
create policy "equipo borra" on public.solicitudes as PERMISSIVE for DELETE to public using ((clinica_id = mi_clinica()));
create policy "equipo corrige" on public.solicitudes as PERMISSIVE for UPDATE to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy "equipo lee" on public.solicitudes as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy "admin agrega" on public.turnos as PERMISSIVE for INSERT to public with check (((clinica_id = mi_clinica()) AND es_admin()));
create policy "admin borra" on public.turnos as PERMISSIVE for DELETE to public using (((clinica_id = mi_clinica()) AND es_admin()));
create policy "admin corrige" on public.turnos as PERMISSIVE for UPDATE to public using (((clinica_id = mi_clinica()) AND es_admin())) with check ((clinica_id = mi_clinica()));
create policy clinica_vigente on public.turnos as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo lee" on public.turnos as PERMISSIVE for SELECT to public using ((clinica_id = mi_clinica()));
create policy clinica_vigente on public.tutores as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo trabaja" on public.tutores as PERMISSIVE for ALL to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));
create policy clinica_vigente on public.vacunas as RESTRICTIVE for ALL to authenticated using ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada))) with check ((NOT ( SELECT mi_clinica_caducada() AS mi_clinica_caducada)));
create policy "equipo trabaja" on public.vacunas as PERMISSIVE for ALL to public using ((clinica_id = mi_clinica())) with check ((clinica_id = mi_clinica()));

-- ================= Disparadores =================
CREATE TRIGGER al_crear_usuario AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION nuevo_perfil();
CREATE TRIGGER recordar_clave AFTER UPDATE OF encrypted_password ON auth.users FOR EACH ROW WHEN ((((old.encrypted_password)::text IS DISTINCT FROM (new.encrypted_password)::text) AND ((COALESCE(old.encrypted_password, ''::character varying))::text <> ''::text))) EXECUTE FUNCTION privado.recordar_clave();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.bloqueos FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.bloqueos FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.campanas FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.campanas FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.cierres_caja FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.cierres_caja FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.cierres_caja FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.cirugias FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.cirugias FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.cirugias FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.citas FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.citas FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.citas FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.clinicas FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.clinicas FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER proteger_plan BEFORE UPDATE ON public.clinicas FOR EACH ROW EXECUTE FUNCTION proteger_plan();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.compras FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.compras FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.compras FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.consultas FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.consultas FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.consultas FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.cuentas FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.cuentas FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.cuentas FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.documentos FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.documentos FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER documento_folio BEFORE INSERT ON public.documentos FOR EACH ROW EXECUTE FUNCTION documento_folio();
CREATE TRIGGER documento_inmutable BEFORE UPDATE ON public.documentos FOR EACH ROW EXECUTE FUNCTION documento_inmutable();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.documentos FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.examenes FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.examenes FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.examenes FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.hospitalizaciones FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.hospitalizaciones FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.hospitalizaciones FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.invitaciones FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.invitaciones FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.movimientos FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.movimientos FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.movimientos FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.pacientes FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.pacientes FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.pacientes FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.peluqueria FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.peluqueria FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.perfiles FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.perfiles FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER proteger_firma BEFORE UPDATE ON public.perfiles FOR EACH ROW EXECUTE FUNCTION proteger_firma();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.presupuestos FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.presupuestos FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.presupuestos FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.productos FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.productos FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.productos FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.proveedores FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.proveedores FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.proveedores FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.solicitudes FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.solicitudes FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.turnos FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.turnos FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.turnos FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.tutores FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.tutores FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.tutores FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();
CREATE TRIGGER anotar_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.vacunas FOR EACH ROW EXECUTE FUNCTION anotar_auditoria();
CREATE TRIGGER anotar_borrado AFTER DELETE ON public.vacunas FOR EACH ROW EXECUTE FUNCTION anotar_borrado();
CREATE TRIGGER marcar_actualizado BEFORE INSERT OR UPDATE ON public.vacunas FOR EACH ROW EXECUTE FUNCTION marcar_actualizado();

-- ================= Permisos de tablas y funciones =================
revoke all on all tables in schema public, privado from anon, authenticated;
grant select on public.auditoria to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.bloqueos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.borrados to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.campanas to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.cierres_caja to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.cirugias to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.citas to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.clinicas to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.compras to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.consultas to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.cuentas to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.documentos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.examenes to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.hospitalizaciones to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.invitaciones to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.movimientos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.pacientes to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.peluqueria to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.perfiles to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.presupuestos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.productos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.proveedores to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.solicitudes to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.turnos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.tutores to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.vacunas to authenticated;
revoke all on function aceptar_invitacion() from public, anon, authenticated;
grant execute on function aceptar_invitacion() to authenticated;
revoke all on function activar_prueba(uuid,date) from public, anon, authenticated;
grant execute on function activar_prueba(uuid,date) to authenticated;
revoke all on function actualizar_mis_datos(jsonb) from public, anon, authenticated;
grant execute on function actualizar_mis_datos(jsonb) to authenticated;
revoke all on function anotar_auditoria() from public, anon, authenticated;
revoke all on function anotar_borrado() from public, anon, authenticated;
revoke all on function bianca_contar(uuid,integer) from public, anon, authenticated;
revoke all on function caducar_clinica(uuid,boolean) from public, anon, authenticated;
grant execute on function caducar_clinica(uuid,boolean) to authenticated;
revoke all on function cambiar_plan(uuid,text,date) from public, anon, authenticated;
grant execute on function cambiar_plan(uuid,text,date) to authenticated;
revoke all on function clave_repetida(text) from public, anon, authenticated;
grant execute on function clave_repetida(text) to authenticated;
revoke all on function crear_clinica(text,text,text) from public, anon, authenticated;
grant execute on function crear_clinica(text,text,text) to authenticated;
revoke all on function documento_folio() from public, anon, authenticated;
revoke all on function documento_inmutable() from public, anon, authenticated;
grant execute on function documento_inmutable() to anon, authenticated;
revoke all on function eliminar_ficha(uuid,boolean) from public, anon, authenticated;
grant execute on function eliminar_ficha(uuid,boolean) to authenticated;
revoke all on function enviar_opinion(jsonb) from public, anon, authenticated;
grant execute on function enviar_opinion(jsonb) to authenticated;
revoke all on function es_admin() from public, anon, authenticated;
grant execute on function es_admin() to authenticated;
revoke all on function es_miembro() from public, anon, authenticated;
grant execute on function es_miembro() to authenticated;
revoke all on function fijar_tope(uuid,integer) from public, anon, authenticated;
grant execute on function fijar_tope(uuid,integer) to authenticated;
revoke all on function marcar_actualizado() from public, anon, authenticated;
grant execute on function marcar_actualizado() to anon, authenticated;
revoke all on function metricas_plataforma() from public, anon, authenticated;
grant execute on function metricas_plataforma() to authenticated;
revoke all on function mi_clinica() from public, anon, authenticated;
grant execute on function mi_clinica() to authenticated;
revoke all on function mi_clinica_caducada() from public, anon, authenticated;
grant execute on function mi_clinica_caducada() to authenticated;
revoke all on function mi_historial() from public, anon, authenticated;
grant execute on function mi_historial() to authenticated;
revoke all on function mi_opinion() from public, anon, authenticated;
grant execute on function mi_opinion() to authenticated;
revoke all on function mi_prueba() from public, anon, authenticated;
grant execute on function mi_prueba() to authenticated;
revoke all on function mi_rol() from public, anon, authenticated;
grant execute on function mi_rol() to authenticated;
revoke all on function mi_tope() from public, anon, authenticated;
grant execute on function mi_tope() to authenticated;
revoke all on function nuevo_perfil() from public, anon, authenticated;
revoke all on function pedir_hora(uuid,date,text,text,text) from public, anon, authenticated;
grant execute on function pedir_hora(uuid,date,text,text,text) to authenticated;
revoke all on function proteger_firma() from public, anon, authenticated;
grant execute on function proteger_firma() to anon, authenticated;
revoke all on function proteger_plan() from public, anon, authenticated;
revoke all on function privado.recordar_clave() from public, anon, authenticated;
revoke all on function responder_presupuesto(uuid,boolean,text) from public, anon, authenticated;
grant execute on function responder_presupuesto(uuid,boolean,text) to authenticated;
revoke all on function rls_auto_enable() from public, anon, authenticated;
revoke all on function soy_tutor() from public, anon, authenticated;
grant execute on function soy_tutor() to authenticated;
revoke all on function soy_vendedor() from public, anon, authenticated;
grant execute on function soy_vendedor() to authenticated;
revoke all on function ver_caducadas() from public, anon, authenticated;
grant execute on function ver_caducadas() to authenticated;
revoke all on function ver_opiniones() from public, anon, authenticated;
grant execute on function ver_opiniones() to authenticated;
revoke all on function ver_pruebas() from public, anon, authenticated;
grant execute on function ver_pruebas() to authenticated;
revoke all on function ver_topes() from public, anon, authenticated;
grant execute on function ver_topes() to authenticated;
revoke all on function verificar_documento(text) from public, anon, authenticated;
grant execute on function verificar_documento(text) to anon, authenticated;

-- ================= Protección automática de tablas nuevas =================
create event trigger ensure_rls on ddl_command_end execute function rls_auto_enable();
