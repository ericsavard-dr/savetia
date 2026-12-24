-- Pagos y boletas: configuración de cobro de cada clínica (cobros.js).
-- Correr una vez en Supabase → SQL Editor, antes de publicar la versión que trae la sección.
-- Solo agrega una columna: no borra ni cambia datos. Los permisos son los que ya tiene la tabla clinicas.
alter table public.clinicas add column if not exists cobros jsonb;
-- Marca las clínicas como cambiadas para que cada equipo descargue la columna nueva.
update public.clinicas set cobros = '{}'::jsonb, actualizado = now() where cobros is null;
