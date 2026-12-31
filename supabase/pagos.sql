-- Pagos de suscripciones con Webpay y Mercado Pago. Correr una vez en Supabase → SQL Editor → Run, después de prueba.sql. Se puede repetir.
-- Crea una tabla y sus funciones. No toca los datos existentes ni activa cobros por sí solo.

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
  mp_preferencia text,
  mp_pago text unique,
  plan_hasta date,                   -- vigencia que dejó este pago al aprobarse
  creado timestamptz not null default now(),
  pagado_en timestamptz
);
alter table public.pagos add column if not exists condiciones text;  -- versión de las condiciones que aceptó quien pagó
alter table public.pagos add column if not exists revisar text;      -- algo que el dueño de SaVetia debe resolver a mano
alter table public.pagos add column if not exists medio text not null default 'mercadopago' check (medio in ('mercadopago','webpay'));
alter table public.pagos add column if not exists webpay_token text unique;
alter table public.pagos add column if not exists detalle jsonb;     -- comprobante de Webpay: orden, autorización, últimos 4 dígitos, tipo y cuotas
create index if not exists pagos_clinica on public.pagos (clinica_id, creado desc);
alter table public.pagos enable row level security;
revoke all on public.pagos from public, anon, authenticated;
grant select on public.pagos to authenticated;
grant all on public.pagos to service_role;
drop function if exists public.ver_pagos();
drop policy if exists "admin ve sus pagos" on public.pagos;
create policy "admin ve sus pagos" on public.pagos for select to authenticated using (clinica_id = public.mi_clinica() and public.es_admin());

-- Aplica lo que informó Mercado Pago o Webpay de un pago (p_mp es su número). Todo o nada, y repetirlo no suma vigencia dos veces.
create or replace function public.aplicar_pago(p_pago uuid, p_mp text, p_estado text, p_monto numeric, p_moneda text, p_real boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g public.pagos; c public.clinicas;
  hoy date := (now() at time zone 'America/Santiago')::date;
  quedan int := 0; anterior numeric; hasta date; donde text;
begin
  select * into g from public.pagos where id = p_pago for update;
  if not found then return jsonb_build_object('estado', 'desconocido'); end if;

  donde := case g.medio when 'webpay' then 'Webpay' else 'Mercado Pago' end;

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
    update public.clinicas set plan = g.plan, plan_hasta = hasta where id = c.id;
    delete from public.pruebas x where x.clinica_id = c.id;   -- deja de regir el tope de la prueba
    update public.pagos set estado = 'aprobado', mp_pago = p_mp, pagado_en = now(), plan_hasta = hasta where id = g.id;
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

-- Pagos de todas las clínicas, para el Panel del vendedor: solo el dueño de SaVetia.
create or replace function public.ver_pagos()
returns table (creado timestamptz, pagado_en timestamptz, clinica text, rut text, plan text, meses int, neto int, total int, estado text, prueba boolean, plan_hasta date, revisar text, medio text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.plataforma_admins a where a.usuario = auth.uid()) then raise exception 'Sin permiso'; end if;
  return query select g.creado, g.pagado_en, c.nombre, c.rut, g.plan, g.meses, g.neto, g.total, g.estado, g.prueba, g.plan_hasta, g.revisar, g.medio
    from public.pagos g join public.clinicas c on c.id = g.clinica_id
    where g.estado <> 'pendiente' or g.revisar is not null
    order by (g.revisar is null), coalesce(g.pagado_en, g.creado) desc limit 200;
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
