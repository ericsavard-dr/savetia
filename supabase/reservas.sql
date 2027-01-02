-- Reserva de hora exacta desde el portal del tutor. Correr una vez en Supabase → SQL Editor → Run. Se puede repetir.
-- Agrega una columna a clinicas y funciones nuevas. No cambia ni borra fichas ni citas. Parte apagado en todas las clínicas.
-- El tutor solo recibe horas libres y nombres de profesionales: nunca las citas ni los datos de otras personas.
begin;
set local lock_timeout = '5s';   -- si la tabla está ocupada, se detiene sin cambiar nada y se vuelve a intentar

-- { activa, anticipacion (horas), dias (hasta cuándo se ofrece), excluir: [profesionales que no reciben reservas] }
alter table public.clinicas add column if not exists reservas jsonb default '{}'::jsonb not null;
alter table public.clinicas drop constraint if exists clinicas_reservas_check;
alter table public.clinicas add constraint clinicas_reservas_check check (
  jsonb_typeof(reservas) = 'object'
  and (not reservas ? 'activa' or jsonb_typeof(reservas->'activa') = 'boolean')
  and (not reservas ? 'anticipacion' or reservas->>'anticipacion' ~ '^\d{1,3}$')
  and (not reservas ? 'dias' or reservas->>'dias' ~ '^\d{1,2}$')
  and (not reservas ? 'excluir' or jsonb_typeof(reservas->'excluir') = 'array'));
update public.clinicas set actualizado = now();   -- para que cada equipo baje la columna nueva

-- Horas libres de una clínica. Mismas reglas que la agenda de la app: horario de cada profesional, citas con toda su duración y cierres.
-- Además se saltan los días libres, vacaciones, licencias y capacitaciones anotados en Turnos.
create or replace function privado.horas_libres(p_clinica uuid, p_desde date, p_hasta date)
returns table (veterinario text, inicio timestamptz, dia date, hora text)
language sql stable set search_path = '' as $$
  with c as (
    select x.id, x.zona, x.minutos_cita as m, x.reservas,
           now() + make_interval(hours => least(coalesce((x.reservas->>'anticipacion')::int, 12), 168)) as minimo
    from public.clinicas x where x.id = p_clinica
  ), v as (
    select distinct on (f.agenda_nombre) f.id, f.agenda_nombre, f.horario
    from public.perfiles f join c on c.id = f.clinica_id
    where f.activo and trim(f.agenda_nombre) <> '' and jsonb_typeof(f.horario) = 'object'
      and not coalesce(c.reservas->'excluir', '[]'::jsonb) ? f.agenda_nombre
    order by f.agenda_nombre, f.creado, f.id
  ), d as (
    select g::date as dia from generate_series(p_desde::timestamp, p_hasta::timestamp, interval '1 day') g
  ), tramo as (
    select v.id as perfil, v.agenda_nombre, d.dia, (r.x->>0)::time as abre, (r.x->>1)::time as cierra
    from v cross join d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(v.horario->extract(dow from d.dia)::int::text) = 'array'
      then v.horario->extract(dow from d.dia)::int::text else '[]'::jsonb end) r(x)
    where case when r.x->>0 ~ '^([01]\d|2[0-3]):[0-5]\d$' and r.x->>1 ~ '^([01]\d|2[0-3]):[0-5]\d$' then true else false end
  ), hora as (
    select distinct t.perfil, t.agenda_nombre, t.dia, t.dia + t.abre + make_interval(mins => n * c.m) as local,
           (t.dia + t.abre + make_interval(mins => n * c.m)) at time zone c.zona as ini, c.zona, c.m, c.minimo
    from tramo t cross join c
    cross join lateral generate_series(0, floor(extract(epoch from t.cierra - t.abre) / 60 / c.m)::int - 1) n
  )
  select h.agenda_nombre, h.ini, h.dia, to_char(h.local, 'HH24:MI')
  from hora h
  where h.ini >= h.minimo
    and h.ini at time zone h.zona = h.local   -- hora que no existe por el cambio de horario
    and not exists (select 1 from public.citas ci where ci.clinica_id = p_clinica and ci.veterinario = h.agenda_nombre and ci.estado <> 'cancelada'
      and ci.inicio < h.ini + make_interval(mins => h.m) and ci.inicio > h.ini - interval '8 hours'
      and ci.inicio + make_interval(mins => ci.duracion_min) > h.ini)
    and not exists (select 1 from public.bloqueos b where b.clinica_id = p_clinica and (coalesce(b.veterinario, '') = '' or b.veterinario = h.agenda_nombre)
      and h.dia between b.desde and b.hasta
      and (b.hora_inicio is null or (h.local < h.dia + b.hora_fin and h.local + make_interval(mins => h.m) > h.dia + b.hora_inicio)))
    and not exists (select 1 from public.turnos u where u.clinica_id = p_clinica and u.perfil_id = h.perfil and u.fecha = h.dia
      and u.tipo in ('Libre', 'Vacaciones', 'Licencia', 'Capacitación'))
  order by h.ini, h.agenda_nombre;
$$;
revoke all on function privado.horas_libres(uuid, date, date) from public, anon, authenticated;

-- La mascota, solo si es de quien pregunta (correo confirmado), está viva y su clínica sigue activa.
create or replace function privado.mascota_del_tutor(p_paciente uuid)
returns table (paciente uuid, nombre text, especie text, tutor uuid, tutor_nombre text, telefono text, correo text, clinica uuid, zona text, minutos int, reservas jsonb)
language plpgsql stable set search_path = '' as $$
declare v_correo text;
begin
  select lower(u.email) into v_correo from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
  if v_correo is null then raise exception 'Confirma tu correo para pedir horas'; end if;
  return query select p.id, p.nombre, p.especie, t.id, t.nombre, t.telefono, t.correo, c.id, c.zona, c.minutos_cita, c.reservas
    from public.pacientes p join public.tutores t on t.id = p.tutor_id and t.clinica_id = p.clinica_id join public.clinicas c on c.id = p.clinica_id
    where p.id = p_paciente and lower(t.correo) = v_correo and not coalesce(p.fallecido, false)
      and not exists (select 1 from public.caducadas x where x.clinica_id = c.id);
  if not found then raise exception 'Mascota no encontrada'; end if;
end $$;
revoke all on function privado.mascota_del_tutor(uuid) from public, anon, authenticated;

-- Lo que ve el tutor: { activa, minutos, horas: [[profesional, inicio, día, hora], …] }
create or replace function public.horas_libres(p_paciente uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m record; v_hoy date;
begin
  select * into m from privado.mascota_del_tutor(p_paciente);
  if not coalesce((m.reservas->>'activa')::boolean, false) then return jsonb_build_object('activa', false); end if;
  v_hoy := (now() at time zone m.zona)::date;
  return jsonb_build_object('activa', true, 'minutos', m.minutos, 'horas', coalesce(
    (select jsonb_agg(jsonb_build_array(h.veterinario, h.inicio, h.dia, h.hora) order by h.inicio, h.veterinario)
     from privado.horas_libres(m.clinica, v_hoy, v_hoy + least(coalesce((m.reservas->>'dias')::int, 30), 60)) h), '[]'::jsonb));
end $$;
revoke all on function public.horas_libres(uuid) from public, anon;
grant execute on function public.horas_libres(uuid) to authenticated;

-- Reserva al instante. Las reservas de una misma clínica pasan de a una: la segunda vuelve a mirar la agenda y ya no encuentra la hora.
create or replace function public.reservar_hora(p_paciente uuid, p_veterinario text, p_inicio timestamptz, p_servicio text, p_motivo text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare m record; v_hoy date; v_dia date; v_id uuid;
begin
  if p_servicio is null or p_servicio not in ('Consulta', 'Control', 'Vacuna') then raise exception 'Ese servicio se coordina con la clínica'; end if;
  select * into m from privado.mascota_del_tutor(p_paciente);
  perform pg_advisory_xact_lock(hashtextextended('reservas:' || m.clinica, 0));
  select * into m from privado.mascota_del_tutor(p_paciente);   -- de nuevo, por si cambió mientras esperaba
  if not coalesce((m.reservas->>'activa')::boolean, false) then raise exception 'La clínica no está recibiendo reservas en línea'; end if;
  if (select count(*) from public.citas ci join public.tutores t on t.id = ci.tutor_id
      where ci.clinica_id = m.clinica and lower(t.correo) = lower(m.correo) and ci.origen = 'web' and ci.inicio > now() and ci.estado in ('agendada', 'confirmada')) >= 3 then
    raise exception 'Ya tienes 3 horas reservadas. Para otra, escribe a la clínica.';
  end if;
  v_hoy := (now() at time zone m.zona)::date; v_dia := (p_inicio at time zone m.zona)::date;
  if p_inicio is null or v_dia not between v_hoy and v_hoy + least(coalesce((m.reservas->>'dias')::int, 30), 60)
     or not exists (select 1 from privado.horas_libres(m.clinica, v_dia, v_dia) h where h.veterinario = p_veterinario and h.inicio = p_inicio) then
    raise exception 'Esa hora ya no está disponible. Elige otra.';
  end if;
  if exists (select 1 from public.citas ci where ci.clinica_id = m.clinica and ci.paciente_id = m.paciente and ci.estado in ('agendada', 'confirmada')
      and ci.inicio < p_inicio + make_interval(mins => m.minutos) and ci.inicio + make_interval(mins => ci.duracion_min) > p_inicio) then
    raise exception 'Tu mascota ya tiene una cita a esa hora';
  end if;
  insert into public.citas (clinica_id, inicio, duracion_min, veterinario, paciente_id, tutor_id, tutor_nombre, telefono, correo, mascota, especie, motivo, origen)
  values (m.clinica, p_inicio, m.minutos, p_veterinario, m.paciente, m.tutor, m.tutor_nombre, m.telefono, m.correo, m.nombre, m.especie,
          p_servicio || coalesce(': ' || left(nullif(trim(p_motivo), ''), 500), ''), 'web')
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.reservar_hora(uuid, text, timestamptz, text, text) from public, anon;
grant execute on function public.reservar_hora(uuid, text, timestamptz, text, text) to authenticated;
commit;
