// Función "pagos" (Supabase Edge Function): cobro de suscripciones de SaVetia con Mercado Pago (Checkout Pro).
//  - "estado": ¿esta persona puede pagar desde la app? La app muestra los botones de pago solo si sí.
//  - "crear": calcula el precio AQUÍ (nunca el que manda la app), anota el intento y devuelve el enlace de Mercado Pago.
//  - "revisar": al volver de pagar, consulta a Mercado Pago los pagos en espera de la clínica. Sirve aunque el aviso no llegue.
//  - Aviso de Mercado Pago (?aviso=mp): consulta ese pago y lo aplica.
// El plan se activa en la base (aplicar_pago, supabase/pagos.sql) solo con lo que responde Mercado Pago a nuestra clave.
// Secrets (Edge Functions > Secrets):
//   MP_ACCESS_TOKEN     clave privada de Mercado Pago. Sin ella no se puede pagar.
//   MP_MODO             "produccion" para cobrar de verdad. Con otro valor, o vacío, es modo de prueba.
//   MP_PRUEBA_CORREOS   en modo de prueba, correos (separados por coma) que pueden pagar. Nadie más ve los botones.
//   MP_WEBHOOK_SECRET   clave secreta de los avisos. Si está puesta, se rechazan los avisos sin firma válida.
// Al desplegar: desactivar "Verify JWT" (Mercado Pago no manda sesión); las demás acciones validan la sesión aquí.
import { createClient } from 'npm:@supabase/supabase-js@2';

const URL_SB = Deno.env.get('SUPABASE_URL')!;
const MP_TOKEN = Deno.env.get('MP_ACCESS_TOKEN') || '';
const MP_SECRETO = Deno.env.get('MP_WEBHOOK_SECRET') || '';
const PRUEBA = Deno.env.get('MP_MODO') !== 'produccion' || MP_TOKEN.startsWith('TEST-');
const CORREOS_PRUEBA = (Deno.env.get('MP_PRUEBA_CORREOS') || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
const APP = 'https://ericsavard-dr.github.io/savetia/';
const CORREO = 'savetia.app@gmail.com';

// Igual que planes.js (precio por mes, neto). El servidor manda: si cambian aquí, cambiarlos también allá.
const PRECIO_MES: Record<string, Record<number, number>> = {
  'Básico': { 1: 14990, 3: 13490, 6: 12490, 12: 10990 },
  'Profesional': { 1: 24990, 3: 22490, 6: 20990, 12: 18990 },
  'Clínica plus': { 1: 39990, 3: 35990, 6: 33490, 12: 29990 }
};
const PERIODO: Record<number, string> = { 1: 'mensual', 3: 'trimestral', 6: 'semestral', 12: 'anual' };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const falla = (error: string, status: number) => json({ ok: false, error }, status);
const admin = createClient(URL_SB, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const mp = (ruta: string, init: RequestInit = {}) => fetch('https://api.mercadopago.com' + ruta, {
  ...init, headers: { Authorization: `Bearer ${MP_TOKEN}`, 'Content-Type': 'application/json' } });

// Quién llama, si es administrador activo de una clínica con acceso vigente.
async function quien(req: Request) {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer /i, '');
  const { data: { user } } = await admin.auth.getUser(token);
  if (!user) return null;
  const { data: p } = await admin.from('perfiles').select('clinica_id, rol, activo').eq('id', user.id).maybeSingle();
  if (!p?.clinica_id || !p.activo || p.rol !== 'admin') return null;
  const { data: fuera } = await admin.from('caducadas').select('clinica_id').eq('clinica_id', p.clinica_id).maybeSingle();
  if (fuera) return null;
  return { id: user.id, correo: user.email || '', clinica: p.clinica_id as string };
}
const habilitado = (correo: string) => !!MP_TOKEN && (!PRUEBA || CORREOS_PRUEBA.includes(correo.toLowerCase()));

async function crear(req: Request, cuerpo: any) {
  const yo = await quien(req);
  if (!yo) return falla('Solo el administrador de la clínica puede pagar el plan. Si lo eres, inicia sesión de nuevo.', 403);
  if (!habilitado(yo.correo)) return falla(`Los pagos aún no están activados. Escribe a ${CORREO}.`, 403);
  const plan = String(cuerpo.plan || ''), meses = Number(cuerpo.meses), precio = PRECIO_MES[plan]?.[meses];
  if (!precio) return falla('Plan o período no válido.', 400);
  if (!cuerpo.condiciones) return falla('Falta aceptar las condiciones del pago.', 400);
  const neto = precio * meses, total = Math.round(neto * 1.19);
  // Si la app quedó con precios antiguos, no se cobra algo distinto de lo que la persona vio.
  if (Number(cuerpo.total) !== total) return falla('Los precios cambiaron. Cierra y vuelve a abrir la app para verlos.', 409);
  const { data: clinica, error: e1 } = await admin.from('clinicas').select('nombre, plan, plan_hasta').eq('id', yo.clinica).single();
  if (e1) throw e1;
  if (clinica.plan !== 'Prueba' && !clinica.plan_hasta) return falla('Tu plan no tiene fecha de término: no necesitas pagar.', 409);
  const { data: pago, error } = await admin.from('pagos').insert({ clinica_id: yo.clinica, usuario: yo.id, plan, meses, neto, total, prueba: PRUEBA,
    condiciones: String(cuerpo.condiciones).slice(0, 40) }).select('id').single();
  if (error) throw error;
  const r = await mp('/checkout/preferences', { method: 'POST', body: JSON.stringify({
    items: [{ id: `savetia-${meses}`, title: `SaVetia plan ${plan} · pago ${PERIODO[meses]}`, description: `${clinica.nombre} · ${meses} ${meses === 1 ? 'mes' : 'meses'} (IVA incluido)`,
      quantity: 1, currency_id: 'CLP', unit_price: total }],
    payer: { email: yo.correo },
    external_reference: pago.id,
    statement_descriptor: 'SAVETIA',
    notification_url: `${URL_SB}/functions/v1/pagos?aviso=mp`,
    // Sin "#": Mercado Pago agrega sus propios datos al final de la dirección. La app lleva a la pantalla que corresponde.
    back_urls: { success: APP + '?pago=ok', pending: APP + '?pago=pendiente', failure: APP + '?pago=error' },
    auto_return: 'approved',
    expires: true, expiration_date_to: new Date(Date.now() + 48 * 3600e3).toISOString()
  }) });
  if (!r.ok) { console.error('Mercado Pago, crear:', r.status, await r.text()); return falla('Mercado Pago no respondió. Intenta de nuevo en un momento.', 502); }
  const pref = await r.json();
  await admin.from('pagos').update({ mp_preferencia: pref.id }).eq('id', pago.id);
  return json({ ok: true, url: pref.init_point });
}

// Aplica un pago tal como lo informa Mercado Pago (respuesta de su API, nunca lo que llega en el aviso).
async function aplicar(p: any) {
  if (!/^[0-9a-f-]{36}$/i.test(p.external_reference || '')) return { estado: 'desconocido' };
  const { data, error } = await admin.rpc('aplicar_pago', { p_pago: p.external_reference, p_mp: String(p.id), p_estado: p.status,
    p_monto: p.transaction_amount, p_moneda: p.currency_id, p_real: p.live_mode === true });
  if (error) throw error;
  return data;
}

async function revisar(req: Request) {
  const yo = await quien(req);
  if (!yo || !MP_TOKEN) return json({ ok: true, estado: null });
  const { data: abiertos, error } = await admin.from('pagos').select('id').eq('clinica_id', yo.clinica).in('estado', ['pendiente', 'rechazado'])
    .gte('creado', new Date(Date.now() - 4 * 864e5).toISOString()).order('creado', { ascending: false }).limit(5);
  if (error) throw error;
  for (const g of abiertos || []) {
    const r = await mp('/v1/payments/search?external_reference=' + g.id);
    if (!r.ok) { console.error('Mercado Pago, buscar:', r.status, await r.text()); continue; }
    for (const p of (await r.json()).results || []) await aplicar(p);
  }
  const { data: ultimo } = await admin.from('pagos').select('estado, plan_hasta').eq('clinica_id', yo.clinica).order('creado', { ascending: false }).limit(1).maybeSingle();
  return json({ ok: true, estado: ultimo?.estado || null, hasta: ultimo?.plan_hasta || null });
}

// Firma: x-signature "ts=...,v1=..." = HMAC-SHA256(secreto, "id:<data.id>;request-id:<x-request-id>;ts:<ts>;")
async function firmaValida(req: Request, idDato: string) {
  const partes = Object.fromEntries((req.headers.get('x-signature') || '').split(',').map(p => p.trim().split('=') as [string, string]));
  const rid = req.headers.get('x-request-id') || '';
  if (!partes.ts || !/^([0-9a-f]{2})+$/i.test(partes.v1 || '')) return false;
  const texto = new TextEncoder(), manifiesto = `id:${idDato.toLowerCase()};` + (rid ? `request-id:${rid};` : '') + `ts:${partes.ts};`;
  const clave = await crypto.subtle.importKey('raw', texto.encode(MP_SECRETO), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', clave, Uint8Array.from(partes.v1.match(/../g)!, x => parseInt(x, 16)), texto.encode(manifiesto));
}

async function aviso(req: Request) {
  const q = new URL(req.url).searchParams, cuerpo: any = await req.json().catch(() => ({}));
  const tipo = q.get('type') || q.get('topic') || cuerpo.type || cuerpo.topic;
  const id = q.get('data.id') || q.get('id') || String(cuerpo?.data?.id || '');
  if (tipo !== 'payment' || !/^\d+$/.test(id)) return json({ ok: true, ignorado: true });
  if (MP_SECRETO && !(await firmaValida(req, id))) { console.warn('Aviso con firma inválida', id); return json({ ok: false }, 401); }
  const r = await mp('/v1/payments/' + id);
  if (r.status === 404) return json({ ok: true, ignorado: true });
  if (!r.ok) { console.error('Mercado Pago, pago:', r.status, await r.text()); return json({ ok: false }, 502); }   // Mercado Pago reintenta
  await aplicar(await r.json());
  return json({ ok: true });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  try {
    if (new URL(req.url).searchParams.get('aviso') === 'mp') return await aviso(req);
    const cuerpo = await req.json();
    if (cuerpo.accion === 'estado') { const yo = await quien(req); return json({ ok: true, puede: !!yo && habilitado(yo.correo), prueba: PRUEBA }); }
    if (cuerpo.accion === 'crear') return await crear(req, cuerpo);
    if (cuerpo.accion === 'revisar') return await revisar(req);
    return falla('Acción desconocida', 400);
  } catch (e) {
    console.error(e);
    return falla('Algo falló de nuestro lado. Intenta de nuevo en un momento.', 500);
  }
});
