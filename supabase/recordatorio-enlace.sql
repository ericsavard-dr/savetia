-- Enlace del recordatorio: el tutor confirma o anula su cita sin crear una cuenta. Correr una vez en Supabase → SQL Editor → Run,
-- después de reservas.sql y reservas-cambios.sql. Se puede repetir. No cambia ni borra fichas ni citas.
-- Cada cita tiene un código largo al azar que solo viaja en su correo. Quien lo tiene ve esa cita y nada más.
begin;
set local lock_timeout = '5s';   -- si la tabla está ocupada, se detiene sin cambiar nada y se vuelve a intentar

create table if not exists privado.enlaces_cita (
  cita_id uuid primary key references public.citas(id) on delete cascade,
  codigo text not null unique default replace(gen_random_uuid()::text, '-', ''),
  creado timestamptz not null default now());
alter table privado.enlaces_cita enable row level security;
revoke all on privado.enlaces_cita from public, anon, authenticated;

-- Qué se puede hacer con una cita desde el enlace. Anular y cambiar siguen las reglas del portal (reservas-cambios.sql).
create or replace function privado.cita_por_enlace(p_codigo text)
returns table (cita uuid, clinica uuid, clinica_nombre text, telefono text, mascota text, inicio timestamptz, zona text, veterinario text, estado text, vigente boolean, anular boolean, cambiar boolean)
language sql stable set search_path = '' as $$
  select ci.id, c.id, c.nombre, c.telefono, coalesce(p.nombre, ci.mascota), ci.inicio, c.zona, ci.veterinario, ci.estado, x.vigente,
    x.vigente and x.enlinea, x.vigente and x.enlinea and ci.duracion_min = c.minutos_cita
  from privado.enlaces_cita e join public.citas ci on ci.id = e.cita_id join public.clinicas c on c.id = ci.clinica_id
  left join public.pacientes p on p.id = ci.paciente_id and p.clinica_id = ci.clinica_id
  cross join lateral (select ci.estado in ('agendada', 'confirmada') and ci.inicio > now() as vigente,
    ci.origen = 'web' and ci.paciente_id is not null and coalesce((c.reservas->>'activa')::boolean, false) and ci.inicio - privado.plazo_cambios(c.reservas) >= now() as enlinea) x
  where e.codigo = p_codigo and ci.inicio > now() - interval '7 days'
    and not exists (select 1 from public.caducadas k where k.clinica_id = c.id);
$$;
revoke all on function privado.cita_por_enlace(text) from public, anon, authenticated;

-- Solo la función de correo puede crear enlaces.
create or replace function public.enlace_cita(p_cita uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_codigo text;
begin
  insert into privado.enlaces_cita (cita_id) values (p_cita) on conflict (cita_id) do nothing;
  select e.codigo into v_codigo from privado.enlaces_cita e where e.cita_id = p_cita;
  return (select jsonb_build_object('codigo', v_codigo, 'anular', x.anular, 'cambiar', x.cambiar) from privado.cita_por_enlace(v_codigo) x);
end $$;
revoke all on function public.enlace_cita(uuid) from public, anon, authenticated;
grant execute on function public.enlace_cita(uuid) to service_role;

-- Lo que ve la página. No incluye datos del tutor ni el motivo.
create or replace function public.ver_cita(p_codigo text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('clinica', x.clinica_nombre, 'telefono', x.telefono, 'mascota', x.mascota, 'inicio', x.inicio, 'zona', x.zona, 'veterinario', x.veterinario,
    'estado', x.estado, 'vigente', x.vigente, 'anular', x.anular, 'cambiar', x.cambiar) from privado.cita_por_enlace(p_codigo) x;
$$;

-- p_inicio es la hora que la persona tiene en pantalla: si la cita se movió entretanto, no se confirma ni se anula otra hora.
create or replace function public.responder_cita(p_codigo text, p_inicio timestamptz, p_accion text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x record;
begin
  if p_accion is null or p_accion not in ('confirmar', 'anular') then raise exception 'Acción desconocida'; end if;
  select * into x from privado.cita_por_enlace(p_codigo);
  if not found then raise exception 'Este enlace ya no está disponible'; end if;
  perform pg_advisory_xact_lock(hashtextextended('reservas:' || x.clinica, 0));
  perform 1 from public.citas ci where ci.id = x.cita for update;
  select * into x from privado.cita_por_enlace(p_codigo);   -- de nuevo, por si cambió mientras esperaba
  if not found then raise exception 'Este enlace ya no está disponible'; end if;
  if not x.vigente then raise exception 'Esta hora ya no está vigente'; end if;
  if x.inicio is distinct from p_inicio then raise exception 'La hora cambió. Revisa la nueva antes de responder.'; end if;
  if p_accion = 'confirmar' then
    update public.citas set estado = 'confirmada' where id = x.cita and estado = 'agendada';
  else
    if not x.anular then raise exception 'Para anular esta hora, escribe o llama a la clínica'; end if;
    update public.citas set estado = 'cancelada', aviso_tutor = jsonb_build_object('tipo', 'anulada', 'en', now(), 'antes', x.inicio, 'antes_vet', x.veterinario) where id = x.cita;
  end if;
  return public.ver_cita(p_codigo);
end $$;
revoke all on function public.ver_cita(text) from public;
revoke all on function public.responder_cita(text, timestamptz, text) from public;
grant execute on function public.ver_cita(text) to anon, authenticated;
grant execute on function public.responder_cita(text, timestamptz, text) to anon, authenticated;
commit;
