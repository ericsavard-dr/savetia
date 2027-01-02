-- El tutor anula o cambia su hora desde el portal. Correr una vez en Supabase → SQL Editor → Run, después de reservas.sql. Se puede repetir.
-- Agrega una columna a citas (vacía en las que ya existen) y funciones nuevas. No cambia ni borra fichas ni citas.
-- Solo sirve para horas reservadas en línea (origen web), de la propia mascota, vigentes y dentro del plazo que define la clínica.
begin;
set local lock_timeout = '5s';   -- si la tabla está ocupada, se detiene sin cambiar nada y se vuelve a intentar

-- Lo último que hizo el tutor: { tipo: 'anulada' | 'cambiada', en, antes, antes_vet }
alter table public.citas add column if not exists aviso_tutor jsonb;
-- reservas.cambios: horas de anticipación para anular o cambiar
alter table public.clinicas drop constraint if exists clinicas_reservas_cambios_check;
alter table public.clinicas add constraint clinicas_reservas_cambios_check check (not reservas ? 'cambios' or reservas->>'cambios' ~ '^\d{1,3}$');

-- Hasta cuándo se puede anular o cambiar una cita.
create or replace function privado.plazo_cambios(p_reservas jsonb) returns interval
language sql immutable set search_path = '' as $$ select make_interval(hours => least(coalesce((p_reservas->>'cambios')::int, 12), 168)) $$;
revoke all on function privado.plazo_cambios(jsonb) from public, anon, authenticated;

-- Horas en línea del tutor que pregunta. «cambiar» es falso si la clínica alargó la cita: esa la coordina la clínica.
create or replace function public.mis_horas() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', ci.id, 'paciente', p.id, 'inicio', ci.inicio, 'veterinario', ci.veterinario,
      'plazo', extract(epoch from privado.plazo_cambios(c.reservas))::int / 3600,
      'anular', ci.inicio - privado.plazo_cambios(c.reservas) >= now(),
      'cambiar', ci.inicio - privado.plazo_cambios(c.reservas) >= now() and ci.duracion_min = c.minutos_cita) order by ci.inicio), '[]'::jsonb)
  from auth.users u
  join public.tutores t on lower(t.correo) = lower(u.email)
  join public.pacientes p on p.tutor_id = t.id and p.clinica_id = t.clinica_id and not coalesce(p.fallecido, false)
  join public.clinicas c on c.id = p.clinica_id
  join public.citas ci on ci.paciente_id = p.id and ci.clinica_id = c.id
  where u.id = auth.uid() and u.email_confirmed_at is not null
    and ci.origen = 'web' and ci.estado in ('agendada', 'confirmada') and ci.inicio > now()
    and coalesce((c.reservas->>'activa')::boolean, false)
    and not exists (select 1 from public.caducadas x where x.clinica_id = c.id);
$$;
revoke all on function public.mis_horas() from public, anon;
grant execute on function public.mis_horas() to authenticated;

-- Revisa que la cita sea de quien pregunta y que aún se pueda tocar. Deja tomada la agenda de la clínica, igual que reservar_hora.
create or replace function privado.hora_del_tutor(p_cita uuid)
returns table (cita uuid, inicio timestamptz, veterinario text, duracion int, paciente uuid, clinica uuid, zona text, minutos int, reservas jsonb)
language plpgsql volatile set search_path = '' as $$
declare m record; v public.citas;
begin
  select * into v from public.citas ci where ci.id = p_cita and ci.origen = 'web';
  if not found or v.paciente_id is null then raise exception 'Hora no encontrada'; end if;
  select * into m from privado.mascota_del_tutor(v.paciente_id);
  if m.clinica <> v.clinica_id then raise exception 'Hora no encontrada'; end if;
  perform pg_advisory_xact_lock(hashtextextended('reservas:' || m.clinica, 0));
  select * into v from public.citas ci where ci.id = p_cita for update;   -- de nuevo, por si cambió mientras esperaba
  if not found or v.paciente_id is distinct from m.paciente or v.clinica_id <> m.clinica or v.origen <> 'web' then raise exception 'Hora no encontrada'; end if;
  select c.reservas, c.minutos_cita, c.zona into m.reservas, m.minutos, m.zona from public.clinicas c where c.id = v.clinica_id;
  if not coalesce((m.reservas->>'activa')::boolean, false) then raise exception 'Para anular o cambiar tu hora, escribe a la clínica'; end if;
  if v.estado not in ('agendada', 'confirmada') or v.inicio <= now() then raise exception 'Esta hora ya no está vigente'; end if;
  if v.inicio - privado.plazo_cambios(m.reservas) < now() then raise exception 'Ya pasó el plazo para hacerlo en línea. Llama a la clínica.'; end if;
  return query select v.id, v.inicio, v.veterinario, v.duracion_min, v.paciente_id, v.clinica_id, m.zona, m.minutos, m.reservas;
end $$;
revoke all on function privado.hora_del_tutor(uuid) from public, anon, authenticated;

create or replace function public.anular_hora(p_cita uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare h record;
begin
  select * into h from privado.hora_del_tutor(p_cita);
  update public.citas set estado = 'cancelada', aviso_tutor = jsonb_build_object('tipo', 'anulada', 'en', now(), 'antes', h.inicio, 'antes_vet', h.veterinario) where id = h.cita;
end $$;
revoke all on function public.anular_hora(uuid) from public, anon;
grant execute on function public.anular_hora(uuid) to authenticated;

-- Mueve la misma cita: o queda en la hora nueva o sigue en la anterior.
create or replace function public.cambiar_hora(p_cita uuid, p_veterinario text, p_inicio timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare h record; v_hoy date; v_dia date;
begin
  select * into h from privado.hora_del_tutor(p_cita);
  if h.duracion <> h.minutos then raise exception 'Esta cita es más larga. Para cambiarla, escribe a la clínica.'; end if;
  v_hoy := (now() at time zone h.zona)::date; v_dia := (p_inicio at time zone h.zona)::date;
  if p_inicio is null or v_dia not between v_hoy and v_hoy + least(coalesce((h.reservas->>'dias')::int, 30), 60)
     or not exists (select 1 from privado.horas_libres(h.clinica, v_dia, v_dia) x where x.veterinario = p_veterinario and x.inicio = p_inicio) then
    raise exception 'Esa hora ya no está disponible. Elige otra.';
  end if;
  if exists (select 1 from public.citas ci where ci.clinica_id = h.clinica and ci.paciente_id = h.paciente and ci.id <> h.cita and ci.estado in ('agendada', 'confirmada')
      and ci.inicio < p_inicio + make_interval(mins => h.minutos) and ci.inicio + make_interval(mins => ci.duracion_min) > p_inicio) then
    raise exception 'Tu mascota ya tiene una cita a esa hora';
  end if;
  -- El recordatorio se vuelve a enviar y la clínica vuelve a confirmar.
  update public.citas set inicio = p_inicio, veterinario = p_veterinario, estado = 'agendada', recordatorio_enviado = null,
    aviso_tutor = jsonb_build_object('tipo', 'cambiada', 'en', now(), 'antes', h.inicio, 'antes_vet', h.veterinario) where id = h.cita;
end $$;
revoke all on function public.cambiar_hora(uuid, text, timestamptz) from public, anon;
grant execute on function public.cambiar_hora(uuid, text, timestamptz) to authenticated;
commit;
