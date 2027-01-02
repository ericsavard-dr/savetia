// Pagos y boletas: qué documento tributario corresponde a cada pago, cuáles faltan por emitir y cómo cobrar a distancia.
// La app NO emite documentos ante el SII: la clínica los emite en el SII o en su proveedor y aquí registra el folio.
// En el modo prueba se pueden emitir boletas simuladas, para probar cómo sería (cobro.js).
// Los documentos se guardan dentro de cada pago de la cuenta (pagos[].docs). La configuración va en clinicas.cobros (supabase/cobros.sql).
import { pesos } from './gestion.js';
import { totalItem } from './cuentas.js';
import { claveEmision, pdfBoleta } from './cobro.js';

const REGIMENES = {
  empresa: 'Empresa o persona con giro comercial (servicios con IVA)',
  sociedad: 'Sociedad de profesionales (servicios exentos de IVA)',
  independiente: 'Profesional independiente (boleta de honorarios)'
};
export const TIPOS_DOC = { boleta: 'Boleta electrónica', boleta_exenta: 'Boleta exenta electrónica', factura: 'Factura electrónica', factura_exenta: 'Factura exenta electrónica', honorarios: 'Boleta de honorarios' };
const ENLACE_SII = {
  boleta: 'https://www.sii.cl/servicios_online/1039-1183.html',
  factura: 'https://www.sii.cl/servicios_online/1039-como_fact_elect-1182.html',
  honorarios: 'https://www.sii.cl/'
};
const enlaceSII = tipo => ENLACE_SII[tipo.split('_')[0]];

export function rutValido(rut) {
  const r = String(rut || '').replace(/[.\-\s]/g, '').toUpperCase();
  if (!/^\d{7,8}[\dK]$/.test(r)) return false;
  let s = 0, m = 2;
  for (let i = r.length - 2; i >= 0; i--) { s += Number(r[i]) * m; m = m === 7 ? 2 : m + 1; }
  const dv = 11 - (s % 11);
  return r.at(-1) === (dv === 11 ? '0' : dv === 10 ? 'K' : String(dv));
}

// El voucher de la máquina vale como boleta solo si la clínica lo tiene así, y nunca reemplaza una boleta de honorarios.
const cubiertoPorVoucher = (p, cfg) => cfg.tarjeta === 'voucher' && cfg.regimen !== 'independiente' && ['Débito', 'Crédito'].includes(p.medio);
export const documentado = (p, cfg = {}) => !!p.docs?.length || cubiertoPorVoucher(p, cfg);

// Reparte el monto entre servicios y productos: fuera del régimen de empresa llevan documentos distintos.
export function partes(cuenta, monto, cfg, productos) {
  if (cfg.regimen === 'empresa') return [{ que: 'Servicios y productos', tipo: 'boleta', monto }];
  const deServicio = i => { const p = productos.find(x => x.id === i.producto_id); return p ? p.tipo === 'Servicio' : !i.mov_id; };
  const valor = i => (Number(i.cantidad) || 0) * (Number(i.precio) || 0) * (1 - (Number(i.descuento) || 0) / 100);
  const total = (cuenta.items || []).reduce((s, i) => s + valor(i), 0);
  const serv = (cuenta.items || []).filter(deServicio).reduce((s, i) => s + valor(i), 0);
  const montoServ = total ? Math.round(monto * serv / total) : monto;
  return [{ que: 'Servicios', tipo: cfg.regimen === 'sociedad' ? 'boleta_exenta' : 'honorarios', monto: montoServ },
    { que: 'Productos', tipo: 'boleta', monto: monto - montoServ }].filter(x => x.monto > 0);
}

export function crearCobros(h) {
  const { esc, dialogo, avisar, intentar, datosForm, fechaISO, fechaCorta, opciones, numeroWA } = h;
  const db = () => h.db, clinica = () => h.clinica || {};
  const config = () => clinica().cobros || {};
  // La nube acepta la configuración solo si la base ya tiene la columna "cobros".
  const puedeConfigurar = () => db().demo || 'cobros' in clinica();
  const desde = () => config().desde || fechaISO(new Date(Date.now() - 30 * 86400000));
  const pendientesDe = c => c.estado === 'anulada' ? [] : (c.pagos || []).filter(p => fechaISO(new Date(p.fecha)) >= desde() && !documentado(p, config()));
  const suma = ps => ps.reduce((s, p) => s + (Number(p.monto) || 0), 0);
  const pacienteDe = c => c.paciente_id ? db().paciente(c.paciente_id).catch(() => null) : null;
  const nombreDe = (c, p) => p ? `${p.nombre}${p.tutor ? ' · ' + p.tutor.nombre : ''}` : c.cliente || 'Venta sin ficha';

  // ---------- Emisión (hoy solo simulada, en el modo prueba) ----------
  // La boleta de honorarios y las facturas siguen a mano: son otro trámite o piden más datos del cliente.
  const puedeEmitir = () => !!db().emitirBoleta && ['empresa', 'sociedad'].includes(config().regimen);
  const porEmitir = c => puedeEmitir() ? suma(pendientesDe(c)) : 0;
  const automatica = () => puedeEmitir() && config().emision === 'auto';
  const simuladas = c => [...new Map((c.pagos || []).flatMap(p => p.docs || []).filter(d => d.simulada).map(d => [d.tipo + d.folio, d])).values()];
  // Emite lo pendiente de una cuenta y devuelve sus pagos. Si no hay señal o falla, quedan en cola y siguen en "Por emitir".
  const emitiendo = new Set();
  async function emitir(cuenta, callado = false) {
    if (emitiendo.has(cuenta.id)) return null;
    emitiendo.add(cuenta.id);
    try {
      const actual = (await db().filas('cuentas')).find(x => x.id === cuenta.id) || cuenta, ps = pendientesDe(actual);
      if (!ps.length || !puedeEmitir()) return actual.pagos;
      const ids = new Set(ps.map(p => p.id)), productos = await db().filas('productos');
      const guardar = async cambio => { const pagos = actual.pagos.map(p => ids.has(p.id) ? cambio(p) : p); await db().guardarFila('cuentas', { id: actual.id, pagos }, actual); return pagos; };
      let docs, error = navigator.onLine ? '' : 'Sin internet';
      if (!error) try { docs = await db().emitirBoleta({ clave: claveEmision(actual, ps), docs: partes(actual, suma(ps), config(), productos).map(({ tipo, monto }) => ({ tipo, monto })) }); } catch (e) { error = e.message; }
      if (error) {
        const pagos = ps.every(p => p.en_cola) ? actual.pagos : await guardar(p => ({ ...p, en_cola: true }));
        if (!callado) avisar(`${error}. El pago quedó guardado y la boleta, en Por emitir`, true);
        return pagos;
      }
      const pagos = await guardar(({ en_cola, ...p }) => ({ ...p, docs }));
      if (!callado) avisar(`Boleta simulada N° ${docs.map(d => d.folio).join(' y ')}. No se envió al SII`);
      return pagos;
    } finally { emitiendo.delete(cuenta.id); }
  }
  // Al volver la señal se emite lo que quedó en cola.
  async function emitirCola() {
    if (!h.clinica || !db()?.emitirBoleta || !navigator.onLine) return;
    let n = 0;
    for (const c of await db().filas('cuentas')) if (pendientesDe(c).some(p => p.en_cola) && (await emitir(c, true))?.every(p => !p.en_cola)) n++;
    if (n) avisar(n === 1 ? 'Se emitió una boleta simulada que estaba en espera' : `Se emitieron ${n} boletas simuladas que estaban en espera`);
  }
  window.addEventListener('online', () => emitirCola().catch(() => {}));
  function verBoleta(c, doc, pac) {
    // Con pagos por partes o dos documentos, el detalle de la cuenta no suma lo mismo que la boleta: se resume en una línea.
    const exacto = doc.monto === c.total, items = exacto ? c.items.map(i => ({ nombre: `${i.cantidad === 1 ? '' : i.cantidad + ' × '}${i.nombre}`, total: totalItem(i) })) : [{ nombre: doc.tipo === 'boleta_exenta' ? 'Servicios veterinarios' : 'Atención veterinaria y productos', total: doc.monto }];
    return pdfBoleta({ doc, clinica: clinica(), cliente: pac?.tutor?.nombre || c.cliente || 'Venta mostrador', items, nombre: TIPOS_DOC[doc.tipo], pesos }).catch(e => avisar('No se pudo generar: ' + e.message, true));
  }

  async function vistaBoletas(el, r) {
    const [cuentas, productos] = await Promise.all([db().filas('cuentas'), db().filas('productos')]);
    const cfg = config(), admin = h.yo?.rol === 'admin';
    const pend = cuentas.map(c => ({ c, ps: pendientesDe(c) })).filter(x => x.ps.length).sort((a, b) => String(b.ps[0].fecha).localeCompare(String(a.ps[0].fecha)));
    const emitidos = new Map();
    cuentas.forEach(c => (c.pagos || []).forEach(p => (p.docs || []).forEach(d => emitidos.set(d.tipo + ':' + d.folio, { ...d, c }))));
    const lista = [...emitidos.values()].sort((a, b) => b.fecha.localeCompare(a.fecha));
    let pestana = ['pendientes', 'emitidas', 'cobro', 'ley'].includes(r.params.get('t')) ? r.params.get('t') : cfg.regimen ? 'pendientes' : 'cobro';
    el.innerHTML = `<div class="cabecera"><h1>Pagos y boletas</h1></div>
      ${puedeEmitir() ? '<div class="tarjeta plan-aviso"><b>Boletas simuladas.</b> Estás en el modo prueba: puedes emitir boletas de ejemplo, que no tienen validez ni llegan al SII.</div>' : ''}
      <p class="sutil">SaVetia no envía documentos al SII. Emite cada boleta o factura en el SII o con tu proveedor, y anota aquí su folio para saber qué falta.</p>
      <div class="pestanas">${[['pendientes', `Por emitir (${pend.length})`], ['emitidas', `Emitidas (${lista.length})`], ['cobro', 'Cómo cobro'], ['ley', 'Qué debo emitir']].map(([k, t]) => `<button data-t="${k}">${t}</button>`).join('')}</div><div id="pest"></div>`;
    const pest = el.querySelector('#pest');
    const pintar = async k => {
      pestana = k;
      el.querySelectorAll('.pestanas button').forEach(b => b.classList.toggle('activo', b.dataset.t === k));
      history.replaceState(null, '', '#/boletas?t=' + k);
      if (k === 'pendientes') {
        if (!cfg.regimen) { pest.innerHTML = '<p class="vacio">Primero indica cómo emites tus documentos en <b>Cómo cobro</b>.</p>'; return; }
        const filas = await Promise.all(pend.slice(0, 100).map(async ({ c, ps }) => `<button class="item" data-c="${c.id}" style="text-align:left;cursor:pointer"><span class="crece"><b>${esc(nombreDe(c, await pacienteDe(c)))}</b>
          <span class="sutil">${ps.some(p => p.en_cola) ? '<b>En espera</b> · ' : ''}${esc(fechaCorta(ps[0].fecha))} · ${esc([...new Set(ps.map(p => p.medio))].join(', '))} · ${esc(partes(c, suma(ps), cfg, productos).map(x => TIPOS_DOC[x.tipo]).join(' + '))}</span></span><b>${pesos(suma(ps))}</b></button>`));
        if (pestana !== k) return;
        pest.innerHTML = `<p class="sutil">Pagos sin documento desde el ${esc(fechaCorta(desde()))}.${cfg.tarjeta === 'voucher' && cfg.regimen !== 'independiente' ? ' Los pagos con tarjeta no aparecen, porque tu voucher vale como boleta.' : ''}</p>
          ${puedeEmitir() && pend.length ? `<p><button type="button" class="btn" id="emitir-todo">Emitir ${pend.length === 1 ? 'la boleta simulada' : `las ${pend.length} boletas simuladas`}</button></p>` : ''}
          <div class="lista">${filas.join('') || '<p class="vacio">No falta ningún documento.</p>'}</div>`;
        pest.querySelector('#emitir-todo')?.addEventListener('click', async e => {
          e.target.disabled = true; let listas = 0;
          for (const { c } of pend) if (!pendientesDe({ ...c, pagos: await emitir(c, true).catch(() => null) || c.pagos }).length) listas++;
          avisar(listas === pend.length ? `${listas} ${listas === 1 ? 'boleta simulada emitida' : 'cuentas con boleta simulada'}` : `Emitidas ${listas} de ${pend.length}. El resto sigue en Por emitir`, listas < pend.length); h.mostrar();
        });
        pest.querySelectorAll('[data-c]').forEach(b => b.onclick = () => dialogoDocumentos(cuentas.find(c => c.id === b.dataset.c), productos));
      } else if (k === 'emitidas') {
        pest.innerHTML = `<div class="lista">${lista.map(d => `<div class="item"><span class="crece"><b>${TIPOS_DOC[d.tipo] || ''} N° ${esc(d.folio)}</b>${d.simulada ? ' <span class="chip vencida">Simulada</span>' : ''}
          <span class="sutil">${esc(fechaCorta(d.fecha))}${d.razon_social ? ' · ' + esc(d.razon_social) + ' · ' + esc(d.rut) : ''}${d.c.estado === 'anulada' ? ' · cuenta anulada: revisa la nota de crédito' : ''}</span></span><b>${pesos(d.monto)}</b></div>`).join('') || '<p class="vacio">Aún no registras documentos.</p>'}</div>`;
      } else if (k === 'ley') pest.innerHTML = guia();
      else formulario(pest, admin);
    };
    el.querySelectorAll('.pestanas button').forEach(b => b.onclick = () => pintar(b.dataset.t));
    await pintar(pestana);
  }

  const guia = () => `<div class="instrucciones">
    <details open><summary>Según cómo trabajas</summary><ol>
      <li><b>Empresa:</b> los servicios veterinarios llevan IVA desde 2023. Boleta electrónica, o factura si te la piden.</li>
      <li><b>Sociedad de profesionales</b> que cumple los requisitos: sus servicios están exentos de IVA. La venta de productos se documenta aparte.</li>
      <li><b>Independiente:</b> boleta de honorarios por tus servicios. Para vender productos necesitas además un giro comercial.</li></ol>
      <p class="sutil"><a href="https://www.sii.cl/preguntas_frecuentes/impuestos_mensuales/001_130_3765.htm" target="_blank" rel="noopener">Ver la respuesta del SII</a>. Confirma tu caso con tu contador.</p></details>
    <details><summary>Según cómo te pagan</summary><ol>
      <li><b>Efectivo o transferencia:</b> siempre emites la boleta.</li>
      <li><b>Tarjeta:</b> el comprobante de la máquina puede valer como boleta. En ese caso no emitas otra por la misma venta. Pregunta a quien te da la máquina cómo está configurada.</li>
      <li>En ventas presenciales debes entregar copia impresa o digital al cliente.</li></ol>
      <p class="sutil"><a href="https://www.sii.cl/noticias/2021/050121noti01er.htm" target="_blank" rel="noopener">Voucher como boleta</a> · <a href="https://www.sii.cl/preguntas_frecuentes/bol_electr_vtas_serv/001_380_8790.htm" target="_blank" rel="noopener">Entrega de la copia</a></p></details>
    <details><summary>Dónde emitir sin costo</summary><ol>
      <li><a href="${ENLACE_SII.boleta}" target="_blank" rel="noopener">Boleta electrónica del SII</a></li>
      <li><a href="${ENLACE_SII.factura}" target="_blank" rel="noopener">Factura electrónica del SII</a></li>
      <li>Boleta de honorarios: entra a <a href="${ENLACE_SII.honorarios}" target="_blank" rel="noopener">sii.cl</a> con tu clave.</li></ol></details></div>`;

  function formulario(pest, admin) {
    const c = config(), no = admin && puedeConfigurar() ? '' : ' disabled';
    const campo = (n, t, extra = '') => `<label>${t}<input name="${n}" value="${esc(c[n])}"${extra}${no}></label>`;
    pest.innerHTML = `${admin && !puedeConfigurar() ? '<div class="tarjeta plan-aviso">Esta sección todavía no está activada en tu cuenta. Escribe a soporte de SaVetia.</div>' : ''}
      <form class="grid tarjeta" id="f-cob"><h2 class="ancho" style="margin:0">Tus documentos</h2>
      <label class="ancho">¿Cómo emites?<select name="regimen" required${no}><option value="">Elige una opción</option>${Object.entries(REGIMENES).map(([k, t]) => `<option value="${k}"${k === c.regimen ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="ancho">Cuando pagan con tarjeta<select name="tarjeta"${no}><option value="boleta">Emito una boleta aparte</option><option value="voucher"${c.tarjeta === 'voucher' ? ' selected' : ''}>El voucher de mi máquina vale como boleta</option></select></label>
      ${db().emitirBoleta ? `<label class="ancho">Emisión de boletas (simulada)<select name="emision"${no}><option value="">Con un botón, cuando yo decida</option><option value="auto"${c.emision === 'auto' ? ' selected' : ''}>Sola, al quedar pagada la cuenta</option></select></label>` : ''}
      <h2 class="ancho" style="margin:8px 0 0">Para que te paguen a distancia</h2>
      <p class="ancho sutil" style="margin:0">El dinero llega directo a tu cuenta. SaVetia no lo recibe ni cobra comisión.</p>
      ${campo('titular', 'Titular de la cuenta')}${campo('rut_titular', 'RUT del titular')}${campo('banco', 'Banco')}
      <label>Tipo de cuenta<select name="tipo_cuenta"${no}><option></option>${opciones(['Cuenta corriente', 'Cuenta vista', 'Cuenta de ahorro'], c.tipo_cuenta)}</select></label>
      ${campo('numero_cuenta', 'Número de cuenta', ' inputmode="numeric"')}${campo('correo_pago', 'Correo para el comprobante', ' type="email"')}
      <label class="ancho">Tu link de pago (Mercado Pago u otro, opcional)<input name="link_pago" type="url" placeholder="https://" value="${esc(c.link_pago)}"${no}></label>
      ${no ? `<p class="ancho sutil">${admin ? '' : 'Solo el administrador puede cambiar estos datos.'}</p>` : '<div class="acciones"><button class="btn">Guardar</button></div>'}</form>`;
    const f = pest.querySelector('#f-cob');
    f.onsubmit = async e => {
      e.preventDefault(); const v = datosForm(f);
      if (v.rut_titular && !rutValido(v.rut_titular)) return avisar('Revisa el RUT del titular', true);
      if (v.link_pago && !/^https:\/\//i.test(v.link_pago)) return avisar('El link de pago debe partir con https://', true);
      await intentar(() => db().guardarClinica({ id: clinica().id, cobros: { ...c, ...v, desde: c.desde || fechaISO(new Date()) } }), 'Guardado');
      h.refrescar();
    };
  }

  // Registra los folios ya emitidos para los pagos pendientes de una cuenta.
  async function dialogoDocumentos(c, productos, alGuardar) {
    const cfg = config();
    if (!cfg.regimen) { location.hash = '#/boletas?t=cobro'; return; }
    productos = productos || await db().filas('productos');
    const ps = pendientesDe(c), monto = suma(ps);
    if (!ps.length) return avisar('Esta cuenta no tiene pagos sin documento');
    const pac = await pacienteDe(c), filas = partes(c, monto, cfg, productos), hoy = fechaISO(new Date());
    dialogo(`<h2>Boleta o factura</h2><p class="sutil">${esc(nombreDe(c, pac))} · pagado ${pesos(monto)}. Emítela primero en el SII o con tu proveedor y después anota el folio.</p>
      <form id="f-doc">${filas.map((x, i) => `<div class="tarjeta"><b>${x.que}</b><div class="grid-2">
        <label>Documento<select name="tipo${i}">${Object.entries(TIPOS_DOC).map(([k, t]) => `<option value="${k}"${k === x.tipo ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Monto total<input name="monto${i}" type="number" min="1" step="1" value="${x.monto}" required></label>
        <label>Folio<input name="folio${i}" inputmode="numeric" pattern="[0-9]+" title="Solo números" required></label>
        <label>Fecha<input name="fecha${i}" type="date" max="${hoy}" value="${hoy}" required></label>
        <label data-fac="${i}" hidden>RUT del cliente<input name="rut${i}" value="${esc(pac?.tutor?.rut)}"></label>
        <label data-fac="${i}" hidden>Razón social<input name="razon${i}" value="${esc(pac?.tutor?.nombre)}"></label></div>
        <p style="margin:8px 0 0"><a data-sii="${i}" href="${enlaceSII(x.tipo)}" target="_blank" rel="noopener">Ir a emitir en el SII</a></p></div>`).join('')}
      <div class="acciones"><button type="button" class="btn sec" data-cerrar>Cancelar</button><button class="btn">Ya la emití, guardar folio</button></div></form>`, d => {
      const f = d.querySelector('#f-doc');
      const ajustar = () => filas.forEach((_, i) => {
        const tipo = f['tipo' + i].value;
        d.querySelectorAll(`[data-fac="${i}"]`).forEach(x => x.hidden = !tipo.startsWith('factura'));
        d.querySelector(`[data-sii="${i}"]`).href = enlaceSII(tipo);
      });
      f.addEventListener('change', ajustar); ajustar();
      f.onsubmit = async e => {
        e.preventDefault(); const v = datosForm(f);
        const docs = filas.map((_, i) => ({ tipo: v['tipo' + i], folio: String(Number(v['folio' + i])), fecha: v['fecha' + i], monto: v['monto' + i],
          ...(v['tipo' + i].startsWith('factura') ? { rut: v['rut' + i], razon_social: v['razon' + i] } : {}) }));
        if (docs.some(x => x.tipo.startsWith('factura') && (!rutValido(x.rut) || !x.razon_social))) return avisar('La factura necesita un RUT válido y la razón social', true);
        if (docs.reduce((s, x) => s + x.monto, 0) !== monto) return avisar(`Los documentos deben sumar ${pesos(monto)}`, true);
        const cuentas = await db().filas('cuentas'), claves = docs.map(x => x.tipo + ':' + x.folio);
        const usados = new Set(cuentas.flatMap(x => (x.pagos || []).flatMap(p => (p.docs || []).map(y => y.tipo + ':' + y.folio))));
        if (new Set(claves).size < claves.length || claves.some(x => usados.has(x))) return avisar('Ese folio ya está registrado', true);
        // Se parte de la cuenta guardada, por si alguien agregó un pago mientras tanto.
        const actual = cuentas.find(x => x.id === c.id) || c, ids = new Set(ps.map(p => p.id));
        const pagos = actual.pagos.map(p => ids.has(p.id) ? { ...p, docs } : p);
        await intentar(() => db().guardarFila('cuentas', { id: c.id, pagos }, actual), 'Folio registrado');
        d.close(); if (alGuardar) alGuardar(pagos); else h.mostrar();
      };
    });
  }

  // Mensaje de WhatsApp con el saldo y los datos de pago de la clínica.
  function pedirPago(saldo, pac) {
    const c = config(), transferencia = c.numero_cuenta && c.banco;
    if (!transferencia && !c.link_pago) { avisar('Primero agrega tu cuenta bancaria o tu link de pago', true); location.hash = '#/boletas?t=cobro'; return; }
    const texto = [`Hola ${pac?.tutor?.nombre || ''}, te escribimos de ${clinica().nombre}. El saldo${pac ? ' de la atención de ' + pac.nombre : ''} es ${pesos(saldo)}.`,
      transferencia ? `Transferencia:\n${[c.titular, c.rut_titular, c.banco, c.tipo_cuenta, 'N° ' + c.numero_cuenta, c.correo_pago].filter(Boolean).join('\n')}` : '',
      c.link_pago ? `Pago en línea: ${c.link_pago}` : '', 'Cuando pagues, envíanos el comprobante. ¡Gracias!'].filter(Boolean).join('\n\n');
    window.open(`https://wa.me/${numeroWA(pac?.tutor?.telefono)}?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
  }
  const resumenDocs = c => [...new Set((c.pagos || []).flatMap(p => (p.docs || []).map(d => `${TIPOS_DOC[d.tipo]} N° ${d.folio}${d.simulada ? ' (simulada)' : ''}`)))];
  return { vistaBoletas, dialogoDocumentos, pedirPago, resumenDocs, porEmitir, automatica, emitir, simuladas, verBoleta };
}
