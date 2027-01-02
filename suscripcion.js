// Suscripción a SaVetia: la pantalla Planes, el resumen antes de pagar y los avisos de vencimiento.
// El pago ocurre en el sitio de Mercado Pago o por transferencia. Lo crea y lo confirma la función "pagos" (supabase/functions/pagos), que además decide quién ve los botones.
import { MOSTRAR_PLANES, VENTAS_CORREO, CONDICIONES_PAGO } from './config.js';
import { tarjetasPlanes, activarPeriodos, vencido, fijarDescuento, aPagar, PERIODOS, RESUMEN, ORDEN } from './planes.js';
import { pesos } from './gestion.js';

// Después de pagar se vuelve a la app con ?pago=…: se cambia por la pantalla Planes.
const vuelta = new URLSearchParams(location.search).get('pago');
if (['ok', 'pendiente', 'error'].includes(vuelta)) history.replaceState(null, '', location.pathname + '#/planes?pago=' + vuelta);

const dia = f => new Date(f + 'T12:00').toLocaleDateString('es-CL');
const cada = m => m === 1 ? 'cada mes' : `cada ${m} meses`;
const diasPara = f => Math.round((new Date(f + 'T12:00') - new Date(new Date().toLocaleDateString('sv-SE') + 'T12:00')) / 864e5);

const MEDIOS = { mercadopago: ['Mercado Pago', 'Tarjeta o saldo de tu cuenta'], transferencia: ['Transferencia', 'Tu plan se activa cuando confirmemos que llegó'] };
export const codigoTransferencia = id => 'SV-' + id.slice(0, 6).toUpperCase();   // va en el comentario de la transferencia y en el Panel del vendedor

// h: { db, sb, yo, clinica (con set), plan(), pruebaCompleta(), esc, dialogo, avisar, mostrar }
export function crearSuscripcion(h) {
  const { esc, dialogo, avisar } = h;
  let medios = [], datosTransferencia = '', consulta = null, ultimo = { aviso: '', hasta: 0 };
  const enLinea = () => !!h.sb && !h.db?.demo && navigator.onLine && h.yo?.rol === 'admin';
  async function llamar(accion, datos = {}) {
    const { data, error } = await h.sb.functions.invoke('pagos', { body: { accion, ...datos } });
    if (error || !data?.ok) throw new Error(data?.error || (await error?.context?.json?.().catch(() => null))?.error || 'No se pudo conectar con los pagos. Intenta de nuevo.');
    return data;
  }
  async function revisar() {
    if (!enLinea()) return;
    consulta ||= llamar('estado').then(d => { medios = (d.medios || []).filter(m => MEDIOS[m]); datosTransferencia = d.transferencia || ''; fijarDescuento(d.descuento); }, () => { consulta = null; });
    await consulta;
  }
  // Renovación automática vigente, detenida por falta de pago o por terminar de cancelar. Si falta aplicar supabase/pagos.sql, no hay.
  async function renovacion() {
    if (!enLinea()) return null;
    const { data } = await h.sb.rpc('mi_renovacion').then(x => x, () => ({}));
    return data?.[0] || null;
  }
  const visible = () => MOSTRAR_PLANES || !!medios.length;

  // Resumen antes de pagar: qué se compra, cuánto se paga y en qué condiciones.
  async function resumen(plan, meses) {
    const actual = await renovacion();
    const { lista, descuento, neto, total, siempre, cobros } = aPagar(plan, meses), periodo = PERIODOS.find(x => x.meses === meses), c = h.clinica;
    const quedan = c.plan !== 'Prueba' && c.plan_hasta && diasPara(c.plan_hasta) > 0;
    dialogo(`<h2>Confirma tu suscripción</h2>
      <div class="tarjeta resumen-pago"><p><span>Plan ${esc(plan)} · ${periodo.corto}</span><span>${pesos(lista)}</span></p>${descuento ? `<p class="ahorro"><span>Tu 10% por opinar${meses > 3 ? ' (primeros meses)' : ''}</span><span>-${pesos(descuento)}</span></p>` : ''}
        <p class="total"><span>Total a pagar hoy</span><span>${pesos(total)}</span></p><p class="sutil"><span>IVA incluido (19%)</span><span>${pesos(total - neto)}</span></p></div>
      <form id="f-pago"><fieldset class="medios"><legend>¿Cómo quieres pagar?</legend>${medios.map(m => `<label><input type="radio" name="medio" value="${m}" required><span><b>${MEDIOS[m][0]}</b><span class="sutil">${MEDIOS[m][1]}</span></span></label>`).join('')}</fieldset>
      <ul class="condiciones">
        <li data-si="transferencia">Pagas ${meses === 1 ? 'un mes' : meses + ' meses'}. En el paso siguiente ves los datos de la cuenta y un código para el comentario. Tu plan se activa cuando confirmemos que llegó, no de inmediato.</li>
        ${actual?.estado === 'activa' ? '<li>Este pago reemplaza tu renovación automática actual, que dejará de cobrarse.</li>' : ''}
        ${quedan ? `<li>${c.plan === plan || h.pruebaCompleta() ? 'Los días que te quedan se suman al nuevo período.' : 'Los días que te quedan se convierten en días del nuevo plan, según el precio de cada uno.'}</li>` : ''}
        <li>Si el plan vence sin renovarse, la clínica vuelve a la versión limitada. Tus datos se conservan.</li>
        <li data-si="mercadopago">Pagas en el sitio de Mercado Pago. SaVetia no ve ni guarda los datos de tu tarjeta.</li></ul>
      <p class="letra-chica" data-si="mercadopago">Se renueva automáticamente: ${cobros > 1 ? `los primeros ${cobros} cobros, desde hoy, son de ${pesos(total)}. Después Mercado Pago cobrará` : `hoy pagas ${pesos(total)} y Mercado Pago cobrará`} ${pesos(siempre)} ${cada(meses)} hasta que canceles. Cancelas cuando quieras en Tu suscripción, sin costo, y tu plan sigue hasta la fecha pagada.</p>
      <label class="check" data-si="mercadopago transferencia"><input type="checkbox" name="acepta" required> <span>Acepto estas condiciones<span data-si="mercadopago">, la renovación automática</span> y los <a href="avisos.html#terminos" target="_blank" rel="noopener">Términos de uso</a>.</span></label>
      <p class="sutil" id="pago-error" role="alert"></p>
      <div class="acciones"><button type="button" class="btn sec" data-cerrar>Cancelar</button><button class="btn"></button></div></form>`, d => {
      const f = d.querySelector('#f-pago');
      const ajustar = () => { const medio = f.medio.value;
        d.querySelectorAll('[data-si]').forEach(x => { x.hidden = !x.dataset.si.split(' ').includes(medio); });
        f.querySelector('.btn:not(.sec)').textContent = medio === 'transferencia' ? 'Ver datos para transferir' : !medio ? 'Continuar' : `Pagar ${pesos(total)}`;
        f.acepta.checked = false; };   // lo aceptado depende de la opción
      f.querySelectorAll('[name=medio]').forEach(x => x.onchange = ajustar); ajustar();
      f.onsubmit = async e => {
        e.preventDefault(); const b = d.querySelector('#f-pago .btn:not(.sec)'), txt = b.textContent, medio = new FormData(e.target).get('medio');
        b.disabled = true; b.textContent = medio === 'transferencia' ? 'Preparando…' : 'Abriendo Mercado Pago…'; d.querySelector('#pago-error').textContent = '';
        try {
          const r = await llamar('crear', { medio, plan, meses, total, condiciones: CONDICIONES_PAGO });
          if (r.url) { location.href = r.url; return; }
          d.close(); ultimo.hasta = 0; if (location.hash === '#/planes') h.mostrar(); else location.hash = '#/planes';
        }
        catch (err) { d.querySelector('#pago-error').textContent = err.message; b.disabled = false; b.textContent = txt; }
      };
    });
  }
  document.addEventListener('click', e => { const b = e.target.closest?.('[data-pagar]'); if (b) resumen(b.dataset.pagar, Number(b.dataset.meses)); });

  // Al volver se le pregunta directo a quien cobró, sin esperar su aviso.
  async function confirmar(resultado) {
    if (!enLinea()) return null;
    preguntado = Date.now();
    let r = null;
    for (let i = 0; i < (resultado === 'ok' ? 4 : 1); i++) {
      if (i) await new Promise(ok => setTimeout(ok, 2500));
      r = await llamar('revisar').catch(() => null);
      if (r?.estado === 'aprobado' || r?.estado === 'rechazado') { const { data } = await h.sb.from('clinicas').select('*').eq('id', h.clinica.id).single(); if (data) h.clinica = data; h.db.sincronizar?.(); consulta = null; break; }
    }
    return r;
  }
  const AVISO = { aprobado: ['ok', '¡Pago recibido, gracias!', 'Tu plan ya está activo.'],
    pendiente: ['aviso', 'Tu pago está en proceso.', 'Cuando se confirme, tu plan se activa solo. No necesitas pagar de nuevo.'],
    error: ['error', 'El pago no se completó.', 'Puedes intentarlo de nuevo con el mismo u otro medio de pago.'],
    en_proceso: ['aviso', 'Tu suscripción quedó autorizada.', 'Mercado Pago está haciendo el primer cobro y puede tardar. Tu plan se activa solo cuando se apruebe. No pagues de nuevo.'],
    dudoso: ['aviso', 'Todavía no podemos confirmar tu pago.', `No pagues de nuevo. Vuelve a abrir esta pantalla en unos minutos o escribe a ${VENTAS_CORREO}.`] };

  let preguntado = 0;   // cada 5 minutos como máximo: la sincronización vuelve a pintar la pantalla
  const porCobrar = s => s && Date.now() - preguntado > 300000 && (!s.proximo || s.estado !== 'activa' || !s.pagada || (h.clinica.plan_hasta && diasPara(h.clinica.plan_hasta) <= 3));
  function tarjetaRenovacion(s) {
    const boton = '<button type="button" class="btn sec chico" id="cancelar-renovacion">Cancelar renovación</button>', monto = s.quedan_desc ? `${pesos(s.total_desc)} con tu 10% ${s.quedan_desc > 1 ? `en los próximos ${s.quedan_desc} cobros` : 'en el próximo cobro'} y después ${pesos(s.total)} ${cada(s.meses)}` : `${pesos(s.total)} ${cada(s.meses)}`;
    const [titulo, texto, b] = s.estado === 'cancelando' ? ['Estamos terminando de cancelar tu renovación.', 'Mercado Pago aún no responde. Lo seguiremos intentando. También puedes cancelarla en tu cuenta de Mercado Pago.', '']
      : s.estado === 'fallida' ? ['No pudimos renovar tu plan.', 'Mercado Pago no logró cobrar y detuvo la renovación. Elige tu plan y paga de nuevo.', boton]
      : s.rechazado ? ['El último cobro fue rechazado.', `Mercado Pago puede intentarlo de nuevo. Revisa tu tarjeta en tu cuenta de Mercado Pago, o paga de otra forma aquí. Monto: ${monto}.`, boton]
      : !s.pagada ? ['Renovación automática autorizada.', `Mercado Pago está haciendo el primer cobro. Monto: ${monto}.`, boton]
      : ['Renovación automática activa.', `Mercado Pago cobrará ${monto}, por el plan ${esc(s.plan)}.${s.proximo ? ` Próximo cobro: ${dia(s.proximo)}.` : ''}`, boton];
    return `<div class="tarjeta" id="renovacion"><p style="margin-top:0"><b>${titulo}</b> ${texto}</p>${b}</div>`;
  }
  const tarjetaTransferencia = t => `<div class="tarjeta" id="transferencia"><p style="margin-top:0"><b>Transferencia por confirmar: ${pesos(t.total)}</b></p>
      <p>Plan ${esc(t.plan)} por ${t.meses === 1 ? 'un mes' : t.meses + ' meses'}. Transfiere el monto exacto y escribe <b>${codigoTransferencia(t.id)}</b> en el comentario.</p>
      <p style="white-space:pre-line">${esc(datosTransferencia || 'Pide los datos de la cuenta a ' + VENTAS_CORREO)}</p>
      <p class="sutil">Tu plan se activa cuando confirmemos que llegó. No necesitas mandar el comprobante.</p>
      <button type="button" class="btn sec chico" id="anular-transferencia">No voy a transferir</button></div>`;

  async function vista(el, r) {
    const resultado = r?.params?.get('pago');
    await revisar();
    let renueva = await renovacion();
    // Cerca del vencimiento se pregunta directo a Mercado Pago, por si su aviso no llegó.
    if (!resultado && porCobrar(renueva)) { await confirmar('una'); renueva = await renovacion(); }
    if (!visible() && !resultado && !renueva) { location.replace('#/agenda'); return; }
    // La sincronización vuelve a pintar la pantalla: el resultado del pago se mantiene un rato para que alcance a leerse.
    let aviso = Date.now() < ultimo.hasta ? ultimo.aviso : '';
    if (resultado) {
      el.innerHTML = '<p class="cargando">Confirmando tu pago…</p>';
      const c = await confirmar(resultado); renueva = await renovacion(); await revisar();
      const [tipo, titulo, texto] = AVISO[resultado === 'error' || c?.estado === 'rechazado' ? 'error' : c?.estado === 'aprobado' || c?.estado === 'en_proceso' ? c.estado : resultado === 'pendiente' ? 'pendiente' : 'dudoso'];
      aviso = `<div class="tarjeta plan-${tipo}" role="status"><b>${titulo}</b> ${texto}${tipo === 'ok' ? `<p class="sutil">${pesos(c.total)} · Mercado Pago, pago ${esc(c.pago)}</p>` : ''}</div>`;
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
      ${renueva ? tarjetaRenovacion(renueva) : ''}
      <div id="por-transferir"></div>
      ${visible() ? tarjetasPlanes(completa ? null : p, necesario, c, 12, !!medios.length) : ''}
      <div id="mis-pagos"></div>
      ${demo ? `<h2>Modo prueba</h2><label style="max-width:320px">Ver la app como si la clínica tuviera el plan<select id="plan-demo">${ORDEN.map(x => `<option${x === p ? ' selected' : ''}>${x}</option>`).join('')}</select></label>` : ''}`;
    activarPeriodos(el, completa ? null : p, necesario, c);
    el.querySelector('#cancelar-renovacion')?.addEventListener('click', () => cancelar(p !== 'Prueba' && c.plan_hasta));
    el.querySelector('#plan-demo')?.addEventListener('change', e => { localStorage.setItem('savetia-plan-demo', e.target.value); h.mostrar(); });
    if (!enLinea()) return;
    const { data: todos } = await h.sb.from('pagos').select('id, creado, plan, meses, total, estado, plan_hasta, prueba, medio, mp_pago').or('estado.neq.pendiente,medio.eq.transferencia').order('creado', { ascending: false }).limit(12).then(x => x, () => ({}));
    const porTransferir = todos?.find(x => x.estado === 'pendiente'), pagos = todos?.filter(x => x.estado !== 'pendiente');
    if (porTransferir) { const caja = el.querySelector('#por-transferir'); caja.innerHTML = tarjetaTransferencia(porTransferir);
      caja.querySelector('#anular-transferencia').onclick = async e => { e.target.disabled = true;
        try { await llamar('anular'); h.mostrar(); } catch (err) { e.target.disabled = false; avisar(err.message, true); } }; }
    if (pagos?.length) el.querySelector('#mis-pagos').innerHTML = `<h2>Tus pagos</h2><div class="lista">${pagos.map(x => `<div class="item"><span class="crece"><b>Plan ${esc(x.plan)} · ${x.meses} ${x.meses === 1 ? 'mes' : 'meses'}</b>
      <span class="sutil">${new Date(x.creado).toLocaleDateString('es-CL')} · ${pesos(x.total)} IVA incl.${x.estado === 'aprobado' && x.plan_hasta ? ' · vigente hasta ' + dia(x.plan_hasta) : ''}${x.prueba ? ' · prueba, sin cobro real' : ''}<br>${x.medio === 'transferencia' ? 'Transferencia ' + codigoTransferencia(x.id) : `Mercado Pago${x.mp_pago ? ' · pago ' + esc(x.mp_pago) : ''}`}</span></span>
      <span class="chip ${x.estado === 'aprobado' ? 'confirmada' : 'cancelada'}">${({ aprobado: 'Pagado', rechazado: 'Rechazado', anulado: 'Devuelto' })[x.estado]}</span></div>`).join('')}</div>`;
  }

  function cancelar(hasta) {
    dialogo(`<h2>¿Cancelar la renovación automática?</h2><p>No se hará ningún otro cobro. ${hasta ? `Tu plan sigue activo hasta el ${dia(hasta)}. ` : ''}Tus datos se conservan.</p>
      <div class="acciones"><button type="button" class="btn sec" data-cerrar>Volver</button><button type="button" class="btn" id="si-cancelar">Cancelar renovación</button></div>`, d => {
      d.querySelector('#si-cancelar').onclick = async e => {
        e.target.disabled = true;
        try { const r = await llamar('cancelar'); ultimo.hasta = 0; d.close(); if (r.lista) avisar('Renovación cancelada'); h.mostrar(); }
        catch (err) { e.target.disabled = false; avisar(err.message, true); }
      };
    });
  }

  // Aviso en la agenda del administrador, desde 7 días antes del vencimiento.
  async function avisoVencimiento(el) {
    const c = h.clinica;
    if (h.yo?.rol !== 'admin' || h.db.demo || !c?.plan_hasta || c.plan === 'Prueba' || diasPara(c.plan_hasta) > 7) return;
    await revisar();
    let renueva = await renovacion();
    if (porCobrar(renueva)) { await confirmar('una'); renueva = await renovacion(); if (diasPara(h.clinica.plan_hasta) > 7) return; }
    const caja = el.querySelector('#aviso-sol'); if ((!visible() && !renueva) || !caja) return;
    const n = diasPara(h.clinica.plan_hasta), que = h.pruebaCompleta() ? 'Tu prueba' : 'Tu plan ' + esc(c.plan);
    if (renueva?.estado === 'activa' && !renueva.rechazado && n >= 0) { caja.insertAdjacentHTML('beforebegin', `<a class="aviso-sol" href="#/planes"><b>${que} se renueva solo, por ${pesos(renueva.quedan_desc ? renueva.total_desc : renueva.total)}${renueva.proximo ? ', el ' + dia(renueva.proximo) : ''}</b> · toca para ver o cancelar</a>`); return; }
    caja.insertAdjacentHTML('beforebegin', `<a class="aviso-sol" href="#/planes"><b>${que} ${n < 0 ? 'venció el ' + dia(c.plan_hasta) : n === 0 ? 'vence hoy' : n === 1 ? 'vence mañana' : `vence en ${n} días`}</b> · toca para ${h.pruebaCompleta() ? 'elegir un plan' : 'renovar'}</a>`);
  }
  return { vista, revisar, olvidar: () => { consulta = null; }, visible, avisoVencimiento, get puede() { return !!medios.length; } };
}
