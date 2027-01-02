// Función "pagos" (Supabase Edge Function): cobro de suscripciones de SaVetia con Mercado Pago o transferencia.
//  - "estado": ¿con qué medios puede pagar esta persona desde la app? La app muestra los botones de pago solo si sí.
//  - "crear": calcula el precio AQUÍ (nunca el que manda la app) y anota el intento: una suscripción de Mercado Pago,
//    que cobra sola cada período hasta que se cancele, o una transferencia por confirmar.
//  - "revisar": consulta los pagos en espera y la renovación de la clínica. Sirve aunque el aviso no llegue.
//  - "cancelar": termina la renovación automática en Mercado Pago. "anular": descarta una transferencia que no se hará.
//  - "confirmar": el dueño de SaVetia dice si una transferencia llegó. "limpiar": termina en Mercado Pago lo que quedó por cancelar.
//  - Aviso de Mercado Pago (?aviso=mp): consulta ese pago o suscripción y lo aplica.
// El plan se activa en la base (supabase/pagos.sql) solo con lo que responde Mercado Pago a nuestra clave o confirma el dueño de SaVetia.
// Secrets (Edge Functions > Secrets):
//   PAGOS_MODO             "produccion" para cobrar de verdad. Con otro valor, o vacío, es modo de prueba.
//   PAGOS_PRUEBA_CORREOS   en modo de prueba, correos (separados por coma) que pueden pagar. Nadie más ve los botones.
//   MP_ACCESS_TOKEN        clave privada de Mercado Pago (la de prueba o la de producción, según el modo).
//   MP_WEBHOOK_SECRET      clave secreta de los avisos. Si está puesta, se rechazan los avisos sin firma válida.
//   MP_PRUEBA_PAGADOR      solo en prueba: correo del comprador de prueba de Mercado Pago, que no acepta mezclar cuentas reales y de prueba.
//   TRANSFERENCIA_DATOS    datos de la cuenta para transferir, tal como se mostrarán. Sin ellos no se ofrece la transferencia.
// Al desplegar: desactivar "Verify JWT" (Mercado Pago no manda sesión); las demás acciones validan la sesión aquí.
import { createClient } from 'npm:@supabase/supabase-js@2';

const URL_SB = Deno.env.get('SUPABASE_URL')!;
const MP_TOKEN = Deno.env.get('MP_ACCESS_TOKEN') || '';
const MP_SECRETO = Deno.env.get('MP_WEBHOOK_SECRET') || '';
const PRUEBA = Deno.env.get('PAGOS_MODO') !== 'produccion';
const TRANSFERENCIA = (Deno.env.get('TRANSFERENCIA_DATOS') || '').trim();
const CORREOS_PRUEBA = (Deno.env.get('PAGOS_PRUEBA_CORREOS') || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
const APP = 'https://ericsavard-dr.github.io/savetia/';
const CORREO = 'savetia.app@gmail.com';

// Igual que planes.js (precio por mes, con IVA incluido). El servidor manda: si cambian aquí, cambiarlos también allá.
const PRECIO_MES: Record<string, Record<number, number>> = {
  'Básico': { 1: 17000, 3: 16800, 6: 16500, 12: 15300 },
  'Profesional': { 1: 25000, 3: 24400, 6: 22300, 12: 21700 },
  'Clínica plus': { 1: 40000, 3: 39500, 6: 38400, 12: 36800 }
};
const PERIODO: Record<number, string> = { 1: 'mensual', 3: 'trimestral', 6: 'semestral', 12: 'anual' };

// El neto sale del total con IVA. Igual que netoDe en planes.js.
const netoDe = (total: number) => Math.round(total / 1.19);

// 10% menos en los meses que correspondan (meses_con_descuento, supabase/pagos.sql). Igual que aPagar en planes.js.
function precioDe(precio: number, meses: number, conDescuento: number) {
  const lista = precio * meses, total = lista - Math.round(precio * Math.min(conDescuento, meses) / 10);
  return { neto: netoDe(total), total, siempre: lista, cobros: total === lista ? 0 : meses === 1 ? conDescuento : 1 };
}
async function descuentoDe(clinica: string) {
  const { data, error } = await admin.rpc('meses_con_descuento', { p_clinica: clinica });
  if (error) throw error;
  return Number(data) || 0;
}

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
const mediosDe = (correo: string) => PRUEBA && !CORREOS_PRUEBA.includes(correo.toLowerCase()) ? []
  : [...(MP_TOKEN && (PRUEBA || !MP_TOKEN.startsWith('TEST-')) ? ['mercadopago'] : []), ...(TRANSFERENCIA ? ['transferencia'] : [])];

async function crear(req: Request, cuerpo: any) {
  const yo = await quien(req);
  if (!yo) return falla('Solo el administrador de la clínica puede pagar el plan. Si lo eres, inicia sesión de nuevo.', 403);
  const medio = String(cuerpo.medio || '');
  if (!mediosDe(yo.correo).includes(medio)) return falla(`Ese medio de pago aún no está activado. Escribe a ${CORREO}.`, 403);
  const plan = String(cuerpo.plan || ''), meses = Number(cuerpo.meses), precio = PRECIO_MES[plan]?.[meses];
  if (!precio) return falla('Plan o período no válido.', 400);
  if (!cuerpo.condiciones) return falla('Falta aceptar las condiciones del pago.', 400);
  const { neto, total, siempre, cobros } = precioDe(precio, meses, await descuentoDe(yo.clinica));
  // Si la app quedó con precios antiguos, no se cobra algo distinto de lo que la persona vio.
  if (Number(cuerpo.total) !== total) return falla('Los precios cambiaron. Cierra y vuelve a abrir la app para verlos.', 409);
  const { data: clinica, error: e1 } = await admin.from('clinicas').select('plan, plan_hasta').eq('id', yo.clinica).single();
  if (e1) throw e1;
  if (clinica.plan !== 'Prueba' && !clinica.plan_hasta) return falla('Tu plan no tiene fecha de término: no necesitas pagar.', 409);
  const datos = { clinica_id: yo.clinica, usuario: yo.id, plan, meses, prueba: PRUEBA, condiciones: String(cuerpo.condiciones).slice(0, 40) };
  if (medio === 'mercadopago') return await suscribir(yo.correo, { ...datos, neto: netoDe(siempre), total: siempre, cobros_desc: cobros, ...(cobros ? { neto_desc: neto, total_desc: total } : {}) });
  const { data: ya } = await admin.from('pagos').select('id').eq('clinica_id', yo.clinica).eq('medio', 'transferencia').eq('estado', 'pendiente').limit(1);
  if (ya?.length) return falla('Ya tienes una transferencia por confirmar. Si elegiste mal, descártala en Tu suscripción y elige de nuevo.', 409);
  const { error } = await admin.from('pagos').insert({ ...datos, neto, total, medio });
  if (error) throw error;
  return json({ ok: true });
}

// Renovación automática. Mercado Pago guarda la tarjeta y cobra cada período, partiendo hoy.
// Con descuento parte por el monto rebajado y sincronizar() lo sube al normal cuando ya se hicieron esos cobros.
type Susc = { id: string; clinica_id: string; estado: string; mp_id: string | null; total: number; cobros_desc: number };
const SUSC = 'id, clinica_id, estado, mp_id, total, cobros_desc';
async function suscribir(correo: string, datos: { plan: string; meses: number; total: number; total_desc?: number; [k: string]: unknown }) {
  const { data: s, error } = await admin.from('suscripciones').insert(datos).select('id').single();
  if (error) throw error;
  const r = await mp('/preapproval', { method: 'POST', body: JSON.stringify({
    reason: `SaVetia plan ${datos.plan} · pago ${PERIODO[datos.meses]} (IVA incluido)`,
    external_reference: s.id,
    payer_email: (PRUEBA && Deno.env.get('MP_PRUEBA_PAGADOR')) || correo,
    back_url: APP + '?pago=ok',
    auto_recurring: { frequency: datos.meses, frequency_type: 'months', transaction_amount: datos.total_desc ?? datos.total, currency_id: 'CLP' },
    status: 'pending'
  }) });
  if (!r.ok) { console.error('Mercado Pago, suscribir:', r.status, await r.text()); return falla('Mercado Pago no respondió. Intenta de nuevo en un momento.', 502); }
  const pre = await r.json();
  const { error: e2 } = await admin.from('suscripciones').update({ mp_id: pre.id }).eq('id', s.id);   // sin esto no se podría cancelar
  if (e2) throw e2;
  return json({ ok: true, url: pre.init_point });
}

// Pone al día una renovación con lo que dice Mercado Pago: sus cobros y si sigue vigente. Responde si la persona ya la autorizó.
async function sincronizar(s: Susc) {
  if (!s.mp_id) return false;
  if (s.estado === 'cancelando') { await terminar(s); return false; }
  const [a, b] = await Promise.all([mp('/preapproval/' + s.mp_id), mp('/authorized_payments/search?preapproval_id=' + s.mp_id)]);
  if (!a.ok || !b.ok) { console.error('Mercado Pago, suscripción:', a.status, b.status); await a.body?.cancel(); await b.body?.cancel(); return false; }
  const pre = await a.json(), cobros = ((await b.json()).results || []).filter((x: any) => x.preapproval_id === s.mp_id && x.payment?.id);
  const { data: listos } = await admin.from('pagos').select('mp_pago').eq('suscripcion_id', s.id).in('estado', ['aprobado', 'anulado']);
  const sabidos = new Set((listos || []).map(x => x.mp_pago));
  for (const x of cobros) {
    if (sabidos.has(String(x.payment.id))) continue;
    const r = await mp('/v1/payments/' + x.payment.id);
    if (r.ok) await aplicar(await r.json(), s.id); else await r.body?.cancel();
  }
  const proximo = pre.next_payment_date ? new Date(pre.next_payment_date).toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' }) : null;
  const estado = pre.status === 'authorized' ? 'activa' : pre.status === 'paused' ? 'fallida' : pre.status === 'cancelled' ? 'cancelada' : null;
  if (!estado) return false;
  let final = estado;
  if (estado === 'cancelada') {   // ¿la canceló la persona en Mercado Pago, o se cayó porque no se pudo cobrar?
    const { data: u } = await admin.from('pagos').select('estado').eq('suscripcion_id', s.id).order('creado', { ascending: false }).limit(1).maybeSingle();
    if (u?.estado === 'rechazado' && s.estado !== 'iniciada') final = 'fallida';
  }
  // Solo si nadie la canceló mientras tanto.
  const { error } = await admin.from('suscripciones').update({ estado: final, proximo, ...(final === 'cancelada' ? { cancelada_en: new Date().toISOString() } : {}) })
    .eq('id', s.id).in('estado', ['iniciada', 'activa', 'fallida']);
  if (error) throw error;
  if (estado === 'activa' && s.cobros_desc && pre.auto_recurring?.transaction_amount !== s.total) {
    const { count } = await admin.from('pagos').select('id', { count: 'exact', head: true }).eq('suscripcion_id', s.id).in('estado', ['aprobado', 'anulado']);
    if ((count || 0) >= s.cobros_desc) {   // terminó el descuento: desde el próximo cobro, el precio normal que la persona aceptó
      const r = await mp('/preapproval/' + s.mp_id, { method: 'PUT', body: JSON.stringify({ auto_recurring: { transaction_amount: s.total, currency_id: 'CLP' } }) });
      if (!r.ok) console.error('Mercado Pago, terminar descuento:', r.status, await r.text()); else await r.body?.cancel();   // se reintenta en el próximo aviso o al abrir la app
    }
  }
  return estado === 'activa';
}

// Cancela en Mercado Pago. Queda "cancelada" solo cuando Mercado Pago lo confirma; si no responde, se reintenta después.
async function terminar(s: Susc) {
  if (s.mp_id) {
    const r = await mp('/preapproval/' + s.mp_id, { method: 'PUT', body: JSON.stringify({ status: 'cancelled' }) }); await r.body?.cancel();
    if (!r.ok) {
      const c = await mp('/preapproval/' + s.mp_id), estado = c.ok ? (await c.json()).status : (await c.body?.cancel(), null);
      if (estado !== 'cancelled' && c.status !== 404) { console.error('Mercado Pago, cancelar:', r.status, s.mp_id); return false; }
    }
  }
  const { error } = await admin.from('suscripciones').update({ estado: 'cancelada' }).eq('id', s.id);
  if (error) throw error;
  return true;
}
async function limpiar() {
  const { data } = await admin.from('suscripciones').select(SUSC).eq('estado', 'cancelando').limit(20);
  let bien = true;
  for (const s of data || []) try { bien = await terminar(s) && bien; } catch (e) { console.error(e); bien = false; }
  return bien;
}
async function cancelar(req: Request) {
  const yo = await quien(req);
  if (!yo) return falla('Solo el administrador de la clínica puede cancelar la renovación. Si lo eres, inicia sesión de nuevo.', 403);
  const { error } = await admin.from('suscripciones').update({ estado: 'cancelando', cancelada_en: new Date().toISOString() })
    .eq('clinica_id', yo.clinica).in('estado', ['iniciada', 'activa', 'fallida']);
  if (error) throw error;
  const { data } = await admin.from('suscripciones').select(SUSC).eq('clinica_id', yo.clinica).eq('estado', 'cancelando');
  let bien = true;
  for (const s of data || []) try { bien = await terminar(s) && bien; } catch (e) { console.error(e); bien = false; }
  return json({ ok: true, lista: bien });
}

// Transferencias: las confirma el dueño de SaVetia desde su panel, después de verla en el banco.
async function esDueno(req: Request) {
  const { data: { user } } = await admin.auth.getUser((req.headers.get('Authorization') || '').replace(/^Bearer /i, ''));
  if (!user) return false;
  const { data } = await admin.from('plataforma_admins').select('usuario').eq('usuario', user.id).maybeSingle();
  return !!data;
}
async function confirmar(req: Request, cuerpo: any) {
  if (!(await esDueno(req))) return falla('Sin permiso', 403);
  const { data: g } = await admin.from('pagos').select('id, total, estado').eq('id', String(cuerpo.pago)).eq('medio', 'transferencia').maybeSingle();
  if (g?.estado !== 'pendiente') return falla('Esa transferencia ya no está por confirmar. Actualiza el panel.', 409);
  const { data, error } = await admin.rpc('aplicar_pago', { p_pago: g.id, p_mp: 'transferencia ' + g.id, p_estado: cuerpo.recibida === true ? 'approved' : 'rejected', p_monto: g.total, p_moneda: 'CLP', p_real: true });
  if (error) throw error;
  await limpiar();
  return json({ ok: true, ...data });
}
async function anular(req: Request) {
  const yo = await quien(req);
  if (!yo) return falla('Solo el administrador de la clínica puede hacerlo.', 403);
  const { error } = await admin.from('pagos').delete().eq('clinica_id', yo.clinica).eq('medio', 'transferencia').eq('estado', 'pendiente');
  if (error) throw error;
  return json({ ok: true });
}

// Aplica un pago tal como lo informa Mercado Pago (respuesta de su API, nunca lo que llega en el aviso).
// La referencia es la de la suscripción.
async function aplicar(p: any, susc = String(p.external_reference || '')) {
  if (!/^[0-9a-f-]{36}$/i.test(susc) || p.operation_type === 'card_validation') return;
  const { error } = await admin.rpc('cobro_suscripcion', { p_suscripcion: susc, p_mp: String(p.id), p_estado: p.status,
    p_monto: p.transaction_amount, p_moneda: p.currency_id, p_real: p.live_mode === true, p_fecha: p.date_approved || null });
  if (error) throw error;
}

async function revisar(req: Request) {
  const yo = await quien(req);
  if (!yo) return json({ ok: true, estado: null });
  const desde = new Date(Date.now() - 4 * 864e5).toISOString();
  const { data: suscs } = await admin.from('suscripciones').select(SUSC + ', creado').eq('clinica_id', yo.clinica).neq('estado', 'cancelada').order('creado', { ascending: false }).limit(5);
  let autorizada = '';   // la más nueva que ya autorizó, aunque Mercado Pago todavía no cobre
  for (const s of (suscs || []) as unknown as (Susc & { creado: string })[])
    if (s.estado !== 'iniciada' || s.creado > desde) { if (await sincronizar(s) && !autorizada) autorizada = s.id; }
  await limpiar();
  const { data: ultimo } = await admin.from('pagos').select('estado, plan_hasta, total, mp_pago, creado').eq('clinica_id', yo.clinica).eq('medio', 'mercadopago').order('creado', { ascending: false }).limit(1).maybeSingle();
  if (autorizada) {
    const { data: cobro } = await admin.from('pagos').select('id').eq('suscripcion_id', autorizada).limit(1);
    if (!cobro?.length) return json({ ok: true, estado: 'en_proceso' });
  }
  // Volvió de autorizar una renovación y Mercado Pago aún no la muestra: no confundirla con un pago anterior.
  const { data: nueva } = await admin.from('suscripciones').select('creado').eq('clinica_id', yo.clinica).eq('estado', 'iniciada').order('creado', { ascending: false }).limit(1).maybeSingle();
  if (nueva && nueva.creado > (ultimo?.creado || '')) return json({ ok: true, estado: 'pendiente' });
  return json({ ok: true, estado: ultimo?.estado || null, hasta: ultimo?.plan_hasta || null, total: ultimo?.total, pago: ultimo?.mp_pago || null });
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
  if (!(tipo === 'payment' || tipo === 'subscription_authorized_payment' ? /^\d+$/ : tipo === 'subscription_preapproval' ? /^[\w-]{6,64}$/ : /^$/).test(id) || !id) return json({ ok: true, ignorado: true });
  if (MP_SECRETO && !(await firmaValida(req, id))) { console.warn('Aviso con firma inválida', id); return json({ ok: false }, 401); }
  let suscripcion = id;
  if (tipo !== 'subscription_preapproval') {
    const r = await mp((tipo === 'payment' ? '/v1/payments/' : '/authorized_payments/') + id);
    if (r.status === 404) return json({ ok: true, ignorado: true });
    if (!r.ok) { console.error('Mercado Pago, aviso:', tipo, r.status, await r.text()); return json({ ok: false }, 502); }   // Mercado Pago reintenta
    const x = await r.json();
    if (tipo === 'payment') await aplicar(x);
    suscripcion = tipo === 'payment' ? String(x.external_reference || '') : String(x.preapproval_id || '');
  }
  const { data: s } = await admin.from('suscripciones').select(SUSC).eq(tipo === 'payment' ? 'id' : 'mp_id', suscripcion).maybeSingle();
  if (s && s.estado !== 'cancelada') await sincronizar(s);
  await limpiar();
  return json({ ok: true });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (req.method !== 'POST') return json({ ok: false }, 405);
    if (new URL(req.url).searchParams.get('aviso') === 'mp') return await aviso(req);
    const cuerpo = await req.json();
    if (cuerpo.accion === 'estado') {
      const yo = await quien(req), medios = yo ? mediosDe(yo.correo) : [];
      return json({ ok: true, medios, prueba: PRUEBA, transferencia: medios.includes('transferencia') ? TRANSFERENCIA : null, descuento: yo && medios.length ? await descuentoDe(yo.clinica) : 0 });
    }
    if (cuerpo.accion === 'crear') return await crear(req, cuerpo);
    if (cuerpo.accion === 'revisar') return await revisar(req);
    if (cuerpo.accion === 'cancelar') return await cancelar(req);
    if (cuerpo.accion === 'anular') return await anular(req);
    if (cuerpo.accion === 'confirmar') return await confirmar(req, cuerpo);
    if (cuerpo.accion === 'limpiar') return await esDueno(req) ? json({ ok: await limpiar() }) : falla('Sin permiso', 403);
    return falla('Acción desconocida', 400);
  } catch (e) {
    console.error(e);
    return falla('Algo falló de nuestro lado. Intenta de nuevo en un momento.', 500);
  }
});
