// Suscripción a SaVetia: la pantalla Planes, el resumen antes de pagar y los avisos de vencimiento.
// El pago ocurre en el sitio de Webpay o de Mercado Pago. Lo crea y lo confirma la función "pagos" (supabase/functions/pagos), que además decide quién ve los botones.
import { MOSTRAR_PLANES, VENTAS_CORREO, CONDICIONES_PAGO } from './config.js';
import { tarjetasPlanes, activarPeriodos, vencido, totalPeriodo, PERIODOS, RESUMEN, ORDEN } from './planes.js';
import { pesos } from './gestion.js';

// Después de pagar se vuelve a la app con ?pago=…: se cambia por la pantalla Planes.
const vuelta = new URLSearchParams(location.search).get('pago');
if (['ok', 'pendiente', 'error'].includes(vuelta)) history.replaceState(null, '', location.pathname + '#/planes?pago=' + vuelta);

const dia = f => new Date(f + 'T12:00').toLocaleDateString('es-CL');
const diasPara = f => Math.round((new Date(f + 'T12:00') - new Date(new Date().toLocaleDateString('sv-SE') + 'T12:00')) / 864e5);

const MEDIOS = { webpay: ['Webpay', 'Tarjeta de débito, crédito o prepago, en el sitio de Transbank'], mercadopago: ['Mercado Pago', 'Tarjeta o saldo de tu cuenta de Mercado Pago'] };
const TIPO_WEBPAY = { VD: 'Débito', VP: 'Prepago' };   // los demás códigos son crédito, con o sin cuotas
const comprobante = d => d ? `Webpay · orden ${d.orden} · autorización ${d.autorizacion} · ${TIPO_WEBPAY[d.tipo] || 'Crédito'}${d.cuotas > 1 ? ` en ${d.cuotas} cuotas` : ''} · tarjeta terminada en ${d.tarjeta}` : '';

// h: { db, sb, yo, clinica (con set), plan(), pruebaCompleta(), esc, dialogo, avisar, mostrar }
export function crearSuscripcion(h) {
  const { esc, dialogo, avisar } = h;
  let medios = [], consulta = null, ultimo = { aviso: '', hasta: 0 };
  const enLinea = () => !!h.sb && !h.db?.demo && navigator.onLine && h.yo?.rol === 'admin';
  async function llamar(accion, datos = {}) {
    const { data, error } = await h.sb.functions.invoke('pagos', { body: { accion, ...datos } });
    if (error || !data?.ok) throw new Error(data?.error || (await error?.context?.json?.().catch(() => null))?.error || 'No se pudo conectar con los pagos. Intenta de nuevo.');
    return data;
  }
  async function revisar() {
    if (!enLinea()) return;
    consulta ||= llamar('estado').then(d => { medios = (d.medios || []).filter(m => MEDIOS[m]); }, () => { consulta = null; });
    await consulta;
  }
  const visible = () => MOSTRAR_PLANES || !!medios.length;

  // Resumen antes de pagar: qué se compra, cuánto se paga y en qué condiciones.
  function resumen(plan, meses) {
    const neto = totalPeriodo(plan, meses), total = Math.round(neto * 1.19), periodo = PERIODOS.find(x => x.meses === meses), c = h.clinica;
    const quedan = c.plan !== 'Prueba' && c.plan_hasta && diasPara(c.plan_hasta) > 0;
    dialogo(`<h2>Confirma tu suscripción</h2>
      <div class="tarjeta resumen-pago"><p><span>Plan ${esc(plan)} · ${periodo.corto}</span><span>${pesos(neto)}</span></p><p><span>IVA (19%)</span><span>${pesos(total - neto)}</span></p>
        <p class="total"><span>Total a pagar hoy</span><span>${pesos(total)}</span></p></div>
      <ul class="condiciones"><li>Es un pago único por ${meses === 1 ? 'un mes' : meses + ' meses'}. No se renueva ni se cobra solo.</li>
        ${quedan ? `<li>${c.plan === plan || h.pruebaCompleta() ? 'Los días que te quedan se suman al nuevo período.' : 'Los días que te quedan se convierten en días del nuevo plan, según el precio de cada uno.'}</li>` : ''}
        <li>Al vencer, la clínica vuelve a la versión limitada. Tus datos se conservan.</li>
        <li>Pagas en el sitio de ${medios.map(m => MEDIOS[m][0]).join(' o de ')}. SaVetia no ve ni guarda los datos de tu tarjeta.</li></ul>
      <form id="f-pago"><fieldset class="medios"><legend>¿Cómo quieres pagar?</legend>${medios.map((m, i) => `<label><input type="radio" name="medio" value="${m}" required${i ? '' : ' checked'}><span><b>${MEDIOS[m][0]}</b><span class="sutil">${MEDIOS[m][1]}</span></span></label>`).join('')}</fieldset>
      <label class="check"><input type="checkbox" name="acepta" required> <span>Acepto estas condiciones y los <a href="avisos.html#terminos" target="_blank" rel="noopener">Términos de uso</a>.</span></label>
      <p class="sutil" id="pago-error" role="alert"></p>
      <div class="acciones"><button type="button" class="btn sec" data-cerrar>Cancelar</button><button class="btn">Pagar ${pesos(total)}</button></div></form>`, d => {
      d.querySelector('#f-pago').onsubmit = async e => {
        e.preventDefault(); const b = d.querySelector('#f-pago .btn:not(.sec)'), txt = b.textContent, medio = new FormData(e.target).get('medio');
        b.disabled = true; b.textContent = `Abriendo ${MEDIOS[medio][0]}…`; d.querySelector('#pago-error').textContent = '';
        try {
          const r = await llamar('crear', { medio, plan, meses, total, condiciones: CONDICIONES_PAGO });
          if (medio !== 'webpay') { location.href = r.url; return; }
          const f = Object.assign(document.createElement('form'), { method: 'POST', action: r.url });   // Webpay recibe su token por formulario
          f.append(Object.assign(document.createElement('input'), { type: 'hidden', name: 'token_ws', value: r.token })); document.body.append(f); f.submit();
        }
        catch (err) { d.querySelector('#pago-error').textContent = err.message; b.disabled = false; b.textContent = txt; }
      };
    });
  }
  document.addEventListener('click', e => { const b = e.target.closest?.('[data-pagar]'); if (b) resumen(b.dataset.pagar, Number(b.dataset.meses)); });

  // Al volver se le pregunta directo a quien cobró, sin esperar su aviso.
  async function confirmar(resultado) {
    if (!enLinea()) return null;
    let r = null;
    for (let i = 0; i < (resultado === 'ok' ? 4 : 1); i++) {
      if (i) await new Promise(ok => setTimeout(ok, 2500));
      r = await llamar('revisar').catch(() => null);
      if (r?.estado === 'aprobado') { const { data } = await h.sb.from('clinicas').select('*').eq('id', h.clinica.id).single(); if (data) h.clinica = data; h.db.sincronizar?.(); break; }
    }
    return r;
  }
  const AVISO = { aprobado: ['ok', '¡Pago recibido, gracias!', 'Tu plan ya está activo.'],
    pendiente: ['aviso', 'Tu pago está en proceso.', 'Cuando se confirme, tu plan se activa solo. No necesitas pagar de nuevo.'],
    error: ['error', 'El pago no se completó.', 'Puedes intentarlo de nuevo con el mismo u otro medio de pago.'],
    dudoso: ['aviso', 'Todavía no podemos confirmar tu pago.', `No pagues de nuevo. Vuelve a abrir esta pantalla en unos minutos o escribe a ${VENTAS_CORREO}.`] };

  async function vista(el, r) {
    const resultado = r?.params?.get('pago');
    await revisar();
    if (!visible() && !resultado) { location.replace('#/agenda'); return; }
    // La sincronización vuelve a pintar la pantalla: el resultado del pago se mantiene un rato para que alcance a leerse.
    let aviso = Date.now() < ultimo.hasta ? ultimo.aviso : '';
    if (resultado) {
      el.innerHTML = '<p class="cargando">Confirmando tu pago…</p>';
      const c = await confirmar(resultado);
      const [tipo, titulo, texto] = AVISO[c?.estado === 'aprobado' && resultado !== 'error' ? 'aprobado' : resultado === 'error' ? 'error' : resultado === 'pendiente' ? 'pendiente' : 'dudoso'];
      aviso = `<div class="tarjeta plan-${tipo}" role="status"><b>${titulo}</b> ${texto}${tipo === 'ok' && c.detalle ? `<p class="sutil">${pesos(c.total)} · ${esc(comprobante(c.detalle))}</p>` : ''}</div>`;
      ultimo = { aviso, hasta: Date.now() + 120000 };
      history.replaceState(null, '', '#/planes');
    }
    const c = h.clinica, p = h.plan(), necesario = p === 'Prueba' ? 'Profesional' : null, demo = h.db.demo, completa = h.pruebaCompleta();
    const estado = completa ? `Estás en la prueba completa${c.plan_hasta && !demo ? ', hasta el ' + dia(c.plan_hasta) : ''}.`
      : p !== 'Prueba' ? `Tu plan es ${esc(p)}${c.plan_hasta && !demo ? ', vigente hasta el ' + dia(c.plan_hasta) : ''}.`
      : vencido(c) ? `Tu plan ${esc(c.plan)} venció el ${dia(c.plan_hasta)}: la clínica volvió a la versión limitada.` : 'Estás usando la prueba gratis.';
    el.innerHTML = `<div class="cabecera"><h1>Tu suscripción</h1></div>${aviso}
      <div class="tarjeta plan-aviso"><p><b>${estado}</b></p>
        <p class="sutil">${p === 'Prueba' ? 'Incluye ' + RESUMEN.Prueba.join(', ').toLowerCase() + '. ' : ''}Tus datos se mantienen al cambiar de plan.</p></div>
      ${visible() ? tarjetasPlanes(completa ? null : p, necesario, c, 12, !!medios.length) : ''}
      <div id="mis-pagos"></div>
      ${demo ? `<h2>Modo prueba</h2><label style="max-width:320px">Ver la app como si la clínica tuviera el plan<select id="plan-demo">${ORDEN.map(x => `<option${x === p ? ' selected' : ''}>${x}</option>`).join('')}</select></label>` : ''}`;
    activarPeriodos(el, completa ? null : p, necesario, c);
    el.querySelector('#plan-demo')?.addEventListener('change', e => { localStorage.setItem('savetia-plan-demo', e.target.value); h.mostrar(); });
    if (!enLinea()) return;
    const { data: pagos } = await h.sb.from('pagos').select('creado, plan, meses, total, estado, plan_hasta, prueba, detalle').neq('estado', 'pendiente').order('creado', { ascending: false }).limit(12).then(x => x, () => ({}));
    if (pagos?.length) el.querySelector('#mis-pagos').innerHTML = `<h2>Tus pagos</h2><div class="lista">${pagos.map(x => `<div class="item"><span class="crece"><b>Plan ${esc(x.plan)} · ${x.meses} ${x.meses === 1 ? 'mes' : 'meses'}</b>
      <span class="sutil">${new Date(x.creado).toLocaleDateString('es-CL')} · ${pesos(x.total)} IVA incl.${x.estado === 'aprobado' && x.plan_hasta ? ' · vigente hasta ' + dia(x.plan_hasta) : ''}${x.prueba ? ' · prueba, sin cobro real' : ''}${x.detalle ? '<br>' + esc(comprobante(x.detalle)) : ''}</span></span>
      <span class="chip ${x.estado === 'aprobado' ? 'confirmada' : 'cancelada'}">${({ aprobado: 'Pagado', rechazado: 'Rechazado', anulado: 'Devuelto' })[x.estado]}</span></div>`).join('')}</div>`;
  }

  // Aviso en la agenda del administrador, desde 7 días antes del vencimiento.
  async function avisoVencimiento(el) {
    const c = h.clinica;
    if (h.yo?.rol !== 'admin' || h.db.demo || !c?.plan_hasta || c.plan === 'Prueba' || diasPara(c.plan_hasta) > 7) return;
    await revisar();
    const caja = el.querySelector('#aviso-sol'); if (!visible() || !caja) return;
    const n = diasPara(c.plan_hasta), que = h.pruebaCompleta() ? 'Tu prueba' : 'Tu plan ' + esc(c.plan);
    caja.insertAdjacentHTML('beforebegin', `<a class="aviso-sol" href="#/planes"><b>${que} ${n < 0 ? 'venció el ' + dia(c.plan_hasta) : n === 0 ? 'vence hoy' : n === 1 ? 'vence mañana' : `vence en ${n} días`}</b> · toca para ${h.pruebaCompleta() ? 'elegir un plan' : 'renovar'}</a>`);
  }
  return { vista, revisar, visible, avisoVencimiento, get puede() { return !!medios.length; } };
}
