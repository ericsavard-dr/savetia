-- Recordatorios por correo cada 15 minutos. Antes: Database → Extensions → activar pg_cron y pg_net.
-- Reemplazar TU-PROYECTO y TU_CRON_SECRET (el mismo de Edge Functions → Secrets) al pegarlo en Supabase. No guardar aquí los valores reales.
select cron.schedule('recordatorios', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://TU-PROYECTO.supabase.co/functions/v1/correo',
    headers := '{"Content-Type": "application/json", "Authorization": "Bearer TU_CRON_SECRET"}'::jsonb,
    body := '{"accion": "recordatorios"}'::jsonb,
    timeout_milliseconds := 30000)
$$);
