-- Pagos de suscripciones con Mercado Pago y transferencia. Correr una vez en Supabase → SQL Editor → Run, después de prueba.sql. Se puede repetir.
-- Crea dos tablas y sus funciones. No toca los datos existentes ni activa cobros por sí solo.

-- Cada intento de pago. Los escribe solo la función "pagos" (clave de servicio): la app no puede crear pagos ni activar un plan por su cuenta.
create table if not exists public.pagos (
  id uuid primary key default gen_random_uuid(),
  clinica_id uuid not null references public.clinicas(id) on delete cascade,
  usuario uuid references auth.users(id) on delete set null,
  plan text not null check (plan in ('Básico','Profesional','Clínica plus')),
  meses int not null check (meses in (1,3,6,12)),
  neto int not null,                 -- CLP sin IVA
  total int not null,                -- CLP con IVA, lo que se cobra
  estado text not null default 'pendiente' check (estado in ('pendiente','aprobado','rechazado','anulado')),
  prueba boolean not null default false,
  mp_pago text unique,
  plan_hasta date,                   -- vigencia que dejó este pago al aprobarse
  creado timestamptz not null default now(),
  pagado_en timestamptz
);
alter table public.pagos add column if not exists condiciones text;  -- versión de las condiciones que aceptó quien pagó
alter table public.pagos add column if not exists revisar text;      -- algo que el dueño de SaVetia debe resolver a mano
alter table public.pagos add column if not exists medio text not null default 'mercadopago' check (medio in ('mercadopago','transferencia'));
create index if not exists pagos_clinica on public.pagos (clinica_id, creado desc);
alter table public.pagos enable row level security;
revoke all on public.pagos from public, anon, authenticated;
grant select on public.pagos to authenticated;
grant all on public.pagos to service_role;
drop function if exists public.ver_pagos();
drop policy if exists "admin ve sus pagos" on public.pagos;
create policy "admin ve sus pagos" on public.pagos for select to authenticated using (clinica_id = public.mi_clinica() and public.es_admin());

-- Renovación automática: una suscripción de Mercado Pago, que guarda la tarjeta y cobra cada período hasta que se cancele.
-- iniciada: aún no la autoriza · activa · fallida: Mercado Pago la detuvo por falta de pago · cancelando: falta avisar a Mercado Pago · cancelada.
create table if not exists public.suscripciones (
  id uuid primary key default gen_random_uuid(),
  clinica_id uuid not null references public.clinicas(id) on delete cascade,
  usuario uuid references auth.users(id) on delete set null,
  plan text not null check (plan in ('Básico','Profesional','Clínica plus')),
  meses int not null check (meses in (1,3,6,12)),
  neto int not null, total int not null,   -- lo que se autorizó cobrar cada período
  estado text not null default 'iniciada' check (estado in ('iniciada','activa','fallida','cancelando','cancelada')),
  prueba boolean not null default false,
  condiciones text,
  mp_id text unique,                       -- número de la suscripción en Mercado Pago
  proximo date,                            -- próximo cobro
  creado timestamptz not null default now(), cancelada_en timestamptz
);
create index if not exists suscripciones_clinica on public.suscripciones (clinica_id, creado desc);
alter table public.suscripciones enable row level security;   -- sin políticas: la app no la lee ni la escribe directamente
revoke all on public.suscripciones from public, anon, authenticated;
grant all on public.suscripciones to service_role;
alter table public.pagos add column if not exists suscripcion_id uuid references public.suscripciones(id) on delete set null;

-- 10% de descuento en los primeros meses: cuántos cobros lo llevan (cobros_desc) y cuánto se cobra en ellos. Después se cobra total.
alter table public.suscripciones add column if not exists cobros_desc int not null default 0;
alter table public.suscripciones add column if not exists neto_desc int;
alter table public.suscripciones add column if not exists total_desc int;

-- Meses con 10% de descuento que le quedan a una clínica: los primeros 3 que pague, si alguien de su equipo dejó su opinión de la prueba.
create or replace function public.meses_con_descuento(p_clinica uuid) returns int
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.opiniones o where o.clinica_id = p_clinica)
    then greatest(0, 3 - coalesce((select sum(g.meses) from public.pagos g where g.clinica_id = p_clinica and g.estado = 'aprobado'), 0))::int else 0 end;
$$;
revoke all on function public.meses_con_descuento(uuid) from public, anon, authenticated;
grant execute on function public.meses_con_descuento(uuid) to service_role;

-- La renovación de mi clínica, para mostrarla en Tu suscripción. Solo su administrador. Se cancela por la función "pagos", que avisa a Mercado Pago.
drop function if exists public.mi_renovacion();
create function public.mi_renovacion() returns table (plan text, meses int, total int, estado text, proximo date, pagada boolean, rechazado boolean, total_desc int, quedan_desc int)
language sql stable security definer set search_path = '' as $$
  select s.plan, s.meses, s.total, s.estado, s.proximo,
    exists (select 1 from public.pagos g where g.suscripcion_id = s.id and g.estado = 'aprobado'),
    coalesce((select g.estado = 'rechazado' from public.pagos g where g.suscripcion_id = s.id order by g.creado desc limit 1), false),
    s.total_desc, greatest(0, s.cobros_desc - (select count(*) from public.pagos g where g.suscripcion_id = s.id and g.estado in ('aprobado','anulado')))::int
  from public.suscripciones s
  where public.es_admin() and s.clinica_id = public.mi_clinica() and s.estado in ('activa','fallida','cancelando') order by s.creado desc limit 1;
$$;
revoke all on function public.mi_renovacion() from public, anon;
grant execute on function public.mi_renovacion() to authenticated;

-- A una clínica caducada no se le sigue cobrando.
create or replace function public.caducada_sin_renovacion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.suscripciones s set estado = 'cancelando', cancelada_en = now() where s.clinica_id = new.clinica_id and s.estado not in ('cancelando','cancelada');
  return new;
end $$;
revoke all on function public.caducada_sin_renovacion() from public, anon, authenticated;
create or replace trigger caducada_sin_renovacion after insert on public.caducadas for each row execute function public.caducada_sin_renovacion();

-- Aplica lo que informó Mercado Pago de un pago, o la transferencia que confirmó el vendedor (p_mp es su número). Todo o nada, y repetirlo no suma vigencia dos veces.
create or replace function public.aplicar_pago(p_pago uuid, p_mp text, p_estado text, p_monto numeric, p_moneda text, p_real boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g public.pagos; c public.clinicas; s public.suscripciones;
  hoy date := (now() at time zone 'America/Santiago')::date;
  quedan int := 0; anterior numeric; hasta date; donde text;
begin
  select * into g from public.pagos where id = p_pago for update;
  if not found then return jsonb_build_object('estado', 'desconocido'); end if;

  select * into s from public.suscripciones x where x.id = g.suscripcion_id;
  donde := case g.medio when 'transferencia' then 'transferencia' else 'Mercado Pago' end;

  if p_estado in ('refunded', 'charged_back') then
    update public.pagos set revisar = 'Se devolvió el pago ' || p_mp || ' de ' || donde || '. Decide si corresponde cambiar el plan.',
      estado = case when g.mp_pago = p_mp then 'anulado' else g.estado end where id = g.id;
    return jsonb_build_object('estado', 'devuelto');
  end if;

  if p_estado = 'approved' then
    if g.mp_pago = p_mp and g.estado in ('aprobado', 'anulado') then return jsonb_build_object('estado', g.estado, 'hasta', g.plan_hasta); end if;
    if g.estado = 'aprobado' then
      update public.pagos set revisar = 'La clínica pagó dos veces. Devuelve en ' || donde || ' el pago ' || p_mp || '.' where id = g.id;
      return jsonb_build_object('estado', 'aprobado', 'hasta', g.plan_hasta);
    end if;
    if p_monto is distinct from g.total or p_moneda is distinct from 'CLP' or (not g.prueba and p_real is not true) then
      update public.pagos set revisar = 'El pago ' || p_mp || ' no coincide con lo cobrado (' || coalesce(p_monto::text, '?') || ' ' || coalesce(p_moneda, '?') || '). No se activó el plan.' where id = g.id;
      return jsonb_build_object('estado', 'revisar');
    end if;

    select * into c from public.clinicas where id = g.clinica_id for update;
    -- Los días que quedaban no se pierden. Entre dos planes pagados distintos se convierten según el precio de cada uno.
    if c.plan <> 'Prueba' and c.plan_hasta > hoy then
      quedan := c.plan_hasta - hoy;
      if c.plan <> g.plan and not exists (select 1 from public.pruebas x where x.clinica_id = c.id and x.hasta = c.plan_hasta) then
        select a.neto::numeric / a.meses into anterior from public.pagos a
          where a.clinica_id = c.id and a.plan = c.plan and a.estado = 'aprobado' order by a.pagado_en desc limit 1;
        if anterior is not null then quedan := round(quedan * anterior / (g.neto::numeric / g.meses)); end if;
      end if;
    end if;
    hasta := (hoy + quedan + make_interval(months => g.meses))::date;
    -- La primera compra con renovación deja 3 días de margen, para que el plan no se corte mientras se cobra el período siguiente.
    if s.id is not null and not exists (select 1 from public.pagos a where a.suscripcion_id = s.id and a.estado in ('aprobado', 'anulado')) then hasta := hasta + 3; end if;
    update public.clinicas set plan = g.plan, plan_hasta = hasta where id = c.id;
    delete from public.pruebas x where x.clinica_id = c.id;   -- deja de regir el tope de la prueba
    update public.pagos set estado = 'aprobado', mp_pago = p_mp, pagado_en = now(), plan_hasta = hasta where id = g.id;
    -- La compra más reciente manda: termina las renovaciones anteriores. La función "pagos" avisa enseguida a Mercado Pago.
    if s.id is null or s.estado not in ('cancelando', 'cancelada') then
      update public.suscripciones x set estado = 'cancelando', cancelada_en = now()
        where x.clinica_id = g.clinica_id and x.id is distinct from s.id and x.creado < coalesce(s.creado, g.creado) and x.estado not in ('cancelando', 'cancelada');
      update public.suscripciones x set estado = 'activa' where x.id = s.id;
    end if;
    return jsonb_build_object('estado', 'aprobado', 'hasta', hasta);
  end if;

  if p_estado in ('rejected', 'cancelled') and g.estado = 'pendiente' then
    update public.pagos set estado = 'rechazado' where id = g.id;   -- si después lo intenta de nuevo y se aprueba, pasa a aprobado
    return jsonb_build_object('estado', 'rechazado');
  end if;
  return jsonb_build_object('estado', g.estado, 'hasta', g.plan_hasta);
end $$;
revoke all on function public.aplicar_pago(uuid, text, text, numeric, text, boolean) from public, anon, authenticated;
grant execute on function public.aplicar_pago(uuid, text, text, numeric, text, boolean) to service_role;

-- Un cobro de la renovación automática: lo anota la primera vez que Mercado Pago lo informa y lo aplica como cualquier pago.
create or replace function public.cobro_suscripcion(p_suscripcion uuid, p_mp text, p_estado text, p_monto numeric, p_moneda text, p_real boolean, p_fecha timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.suscripciones; g public.pagos; con_desc boolean; van int;
begin
  select * into s from public.suscripciones x where x.id = p_suscripcion for update;
  if not found then return jsonb_build_object('estado', 'desconocido'); end if;
  select * into g from public.pagos x where x.mp_pago = p_mp;
  if not found then
    select count(*) into van from public.pagos x where x.suscripcion_id = s.id and x.estado in ('aprobado', 'anulado');
    con_desc := s.cobros_desc > 0 and p_monto = s.total_desc;
    insert into public.pagos (clinica_id, usuario, plan, meses, neto, total, revisar, prueba, condiciones, suscripcion_id, mp_pago)
      values (s.clinica_id, s.usuario, s.plan, s.meses, case when con_desc then s.neto_desc else s.neto end, case when con_desc then s.total_desc else s.total end,
        case when van < s.cobros_desc and p_monto = s.total and p_estado = 'approved' then 'Se cobró sin el 10% de descuento. Devuelve $' || (s.total - s.total_desc) || ' del pago ' || p_mp || '.' end, s.prueba, s.condiciones, s.id, p_mp) returning * into g;
  end if;
  if p_estado = 'approved' and g.estado in ('pendiente', 'rechazado') and s.estado in ('cancelando', 'cancelada') and coalesce(p_fecha, now()) > s.cancelada_en then
    update public.pagos set revisar = 'Mercado Pago cobró una renovación que ya estaba cancelada. Devuelve el pago ' || p_mp || '.' where id = g.id;
    return jsonb_build_object('estado', 'revisar');
  end if;
  return public.aplicar_pago(g.id, p_mp, p_estado, p_monto, p_moneda, p_real);
end $$;
revoke all on function public.cobro_suscripcion(uuid, text, text, numeric, text, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.cobro_suscripcion(uuid, text, text, numeric, text, boolean, timestamptz) to service_role;

-- Pagos de todas las clínicas, para el Panel del vendedor: solo el dueño de SaVetia.
create or replace function public.ver_pagos()
returns table (id uuid, creado timestamptz, pagado_en timestamptz, clinica text, rut text, plan text, meses int, neto int, total int, estado text, prueba boolean, plan_hasta date, revisar text, medio text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  return query select g.id, g.creado, g.pagado_en, c.nombre, c.rut, g.plan, g.meses, g.neto, g.total, g.estado, g.prueba, g.plan_hasta, g.revisar, g.medio
    from public.pagos g join public.clinicas c on c.id = g.clinica_id
    where g.estado <> 'pendiente' or g.revisar is not null or g.medio = 'transferencia'
    order by (g.revisar is null), (g.estado <> 'pendiente'), coalesce(g.pagado_en, g.creado) desc limit 200;
end $$;
revoke all on function public.ver_pagos() from public, anon;
grant execute on function public.ver_pagos() to authenticated;

-- El plan y su vencimiento no se pueden cambiar desde la cuenta de una clínica: solo el Panel del vendedor o un pago aprobado.
-- Es lo mismo que ya trae texto-cerrar-permisos.txt; se repite aquí porque sin esto una clínica podría darse un plan sin pagar.
create or replace function public.proteger_plan() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    new.plan := old.plan;
    new.plan_hasta := old.plan_hasta;
  end if;
  return new;
end $$;
revoke execute on function public.proteger_plan() from public, anon, authenticated;
create or replace trigger proteger_plan before update on public.clinicas for each row execute function public.proteger_plan();
