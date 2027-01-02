// Planes de SaVetia: qué incluye cada uno. La prueba gratis es incompleta y muestra qué se gana al pasar a un plan pagado.
// El plan de cada clínica lo cambia el vendedor en su panel (columna clinicas.plan y clinicas.plan_hasta).
import { VENTAS_WHATSAPP, VENTAS_CORREO, MOSTRAR_PLANES, ETIQUETA_PROFESIONAL } from './config.js';

export const ORDEN = ['Prueba', 'Básico', 'Profesional', 'Clínica plus'];
export const PRECIO = { 'Prueba': 0, 'Básico': 17990, 'Profesional': 25990, 'Clínica plus': 29990 }; // CLP al mes con IVA incluido, pago mensual
// Suscripción por período: mientras más largo, menor el precio por mes. Valores con IVA incluido, precio por mes.
export const PERIODOS = [
  { meses: 1, nombre: 'Mensual', corto: '1 mes' },
  { meses: 3, nombre: '3 meses', corto: '3 meses' },
  { meses: 6, nombre: '6 meses', corto: '6 meses' },
  { meses: 12, nombre: 'Anual', corto: '12 meses' }
];
// Profesional tiene el mayor descuento a propósito: primero en anual y después en semestral.
// Precio de lanzamiento.
export const PRECIO_MES = {
  'Básico': { 1: 17990, 3: 17790, 6: 17490, 12: 16490 },
  'Profesional': { 1: 25990, 3: 25490, 6: 22990, 12: 21990 },
  'Clínica plus': { 1: 29990, 3: 29990, 6: 29990, 12: 28990 }
};
export const precioMes = (plan, meses = 1) => PRECIO_MES[plan]?.[meses] ?? PRECIO[plan] ?? 0;
export const totalPeriodo = (plan, meses) => precioMes(plan, meses) * meses;
// El precio se guarda con IVA y el neto sale del total: al revés, con netos redondeados, no siempre se llega al precio publicado.
export const netoDe = total => Math.round(total / 1.19);
// 10% menos en los primeros 3 meses para la clínica que probó la app y dejó su opinión. Lo decide el servidor (función "pagos"), sin códigos.
let mesesDescuento = 0;
export const fijarDescuento = n => { mesesDescuento = Number(n) || 0; };
export function aPagar(plan, meses) {   // igual que precioDe en supabase/functions/pagos
  const lista = totalPeriodo(plan, meses), descuento = Math.round(precioMes(plan, meses) * Math.min(mesesDescuento, meses) / 10), total = lista - descuento;
  return { lista, descuento, neto: netoDe(total), total, siempre: lista, cobros: !descuento ? 0 : meses === 1 ? mesesDescuento : 1 };
}
export const ahorro = (plan, meses) => Math.round((1 - precioMes(plan, meses) / precioMes(plan, 1)) * 100);

// Módulo del menú → plan mínimo que lo incluye.
export const MODULO = {
  agenda: 'Prueba', pacientes: 'Prueba', paciente: 'Prueba', recordatorios: 'Prueba', equipo: 'Prueba', clinica: 'Prueba',
  caja: 'Básico', boletas: 'Básico', inventario: 'Básico', panel: 'Básico',
  hospital: 'Profesional', peluqueria: 'Profesional', clientes: 'Profesional',
  compras: 'Clínica plus', turnos: 'Clínica plus', auditoria: 'Clínica plus'
};
// Límites de cada plan (Infinity = sin límite).
export const LIMITES = {
  'Prueba': { pacientes: 15, usuarios: 1 },
  'Básico': { pacientes: Infinity, usuarios: 2 },
  'Profesional': { pacientes: Infinity, usuarios: 10 },
  'Clínica plus': { pacientes: Infinity, usuarios: Infinity }
};
// Prueba completa: todas las funciones por un tiempo, con estos topes. La activa el vendedor en su panel.
// En la base la clínica queda en Clínica plus con la misma fecha de término que en la tabla pruebas (supabase/prueba.sql).
// Recepción no cuenta en el tope de veterinarios.
export const PRUEBA_COMPLETA = { nombre: 'Prueba completa', dias: 30, pacientes: 20, veterinarios: 2 };
// Clínicas piloto: la misma prueba con más pacientes. Se elige en el Panel del vendedor (supabase/piloto.sql).
export const PRUEBA_PILOTO = { ...PRUEBA_COMPLETA, nombre: 'Prueba piloto', pacientes: 150 };
export const enPruebaCompleta = (clinica, hasta) => !!hasta && clinica?.plan === 'Clínica plus' && clinica.plan_hasta === hasta && !vencido(clinica);
export const RESUMEN = {
  'Prueba': ['Agenda, fichas y recordatorios', 'Hasta 15 pacientes', '1 usuario'],
  'Básico': ['Todo lo de la prueba, sin límite de pacientes', 'Caja, control de boletas e inventario', 'Panel con números de la clínica', 'Hasta 2 usuarios'],
  'Profesional': ['Todo lo del Básico', 'Hospitalización y cirugías', 'Peluquería', 'Clientes: presupuestos, campañas y puntos', 'Hasta 10 usuarios'],
  'Clínica plus': ['Todo lo del Profesional', 'Compras y proveedores', 'Turnos del equipo', 'Auditoría de cambios', 'Usuarios sin límite']
};
export const NOMBRE_MODULO = { caja: 'Caja', boletas: 'Pagos y boletas', inventario: 'Inventario', panel: 'Panel', hospital: 'Hospital', peluqueria: 'Peluquería', clientes: 'Clientes', compras: 'Compras', turnos: 'Turnos', auditoria: 'Auditoría' };

// Plan vigente de la clínica. Un plan vencido vuelve a la prueba. El modo de demostración muestra todo.
export function planDe(clinica, demo = false) {
  if (demo) { let v = null; try { v = localStorage.getItem('savetia-plan-demo'); } catch { /* */ } return ORDEN.includes(v) ? v : 'Clínica plus'; }
  const p = ORDEN.includes(clinica?.plan) ? clinica.plan : 'Prueba';
  if (p !== 'Prueba' && clinica?.plan_hasta && new Date(clinica.plan_hasta + 'T23:59:59') < new Date()) return 'Prueba';
  return p;
}
export const incluye = (plan, modulo) => ORDEN.indexOf(plan) >= ORDEN.indexOf(MODULO[modulo] || 'Prueba');
export const limite = (plan, que) => LIMITES[plan]?.[que] ?? Infinity;
export const vencido = clinica => !!(clinica?.plan && clinica.plan !== 'Prueba' && clinica.plan_hasta && new Date(clinica.plan_hasta + 'T23:59:59') < new Date());

const num = n => Number(n).toLocaleString('es-CL');
const escapar = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// WhatsApp de SaVetia con un mensaje ya escrito, o '' si no hay número en config.js.
export const botonWhatsApp = texto => VENTAS_WHATSAPP ? `<a class="btn wa" href="https://wa.me/${String(VENTAS_WHATSAPP).replace(/\D/g, '')}?text=${encodeURIComponent(texto)}" target="_blank" rel="noopener">WhatsApp</a>` : '';

// Enlace para pedir un plan: WhatsApp o correo de ventas (config.js).
export function enlacePedir(plan, clinica, meses = 1) {
  const per = PERIODOS.find(x => x.meses === meses) || PERIODOS[0];
  const texto = `Hola, soy de ${clinica?.nombre || 'una clínica'} y quiero contratar el plan ${plan} de SaVetia, pago ${({ 1: 'mensual', 3: 'trimestral', 6: 'semestral', 12: 'anual' })[per.meses]} ($${num(totalPeriodo(plan, meses))} IVA incluido).`;
  if (VENTAS_WHATSAPP) return 'https://wa.me/' + String(VENTAS_WHATSAPP).replace(/\D/g, '') + '?text=' + encodeURIComponent(texto);
  if (VENTAS_CORREO) return 'mailto:' + VENTAS_CORREO + '?subject=' + encodeURIComponent('Plan ' + plan + ' de SaVetia') + '&body=' + encodeURIComponent(texto + '\n\nMi nombre y teléfono: ');
  return '';
}

const FUEGO = '<svg class="fuego" viewBox="0 0 24 24" aria-hidden="true"><path fill="#f4511e" d="M13 1c.6 4.2 6.5 6.6 6.5 13.2A7.6 7.6 0 0 1 12 22a7.6 7.6 0 0 1-7.5-7.8c0-3.2 1.7-5.3 3-6.9.2 1.900 1 3 2 3.500C9.300 7 10.500 3.500 13 1z"/><path fill="#ffca28" d="M12.300 11.500c.3 2.200 3 3.200 3 6A3.300 3.300 0 0 1 12 21a3.300 3.300 0 0 1-3.300-3.500c0-2.600 2.600-3.500 3.600-6z"/></svg>';
// Tarjetas de los planes pagados, con el que se necesita destacado y un selector de período.
export function tarjetasPlanes(actual, necesario, clinica, meses = 12, pagar = false) {
  const tarjeta = p => {
    const href = enlacePedir(p, clinica, meses);
    const es = p === actual, a = ahorro(p, meses);
    return `<div class="plan-tarjeta${p === necesario ? ' destacado' : ''}${es ? ' actual' : ''}">
      ${p === 'Profesional' && !es ? `<span class="chip popular">${FUEGO}${ETIQUETA_PROFESIONAL}</span>` : p === necesario ? '<span class="chip confirmada">Incluye lo que buscas</span>' : es ? '<span class="chip">Tu plan</span>' : ''}
      <h3>${p}</h3>
      <p class="plan-precio">$${num(precioMes(p, meses))} <span>al mes, IVA incluido</span></p>
      <p class="plan-total">${meses > 1 ? `${a ? `<s>$${num(precioMes(p, 1))}</s> <b class="ahorro">Ahorras ${a}%</b><br>` : ''}Pagas $${num(totalPeriodo(p, meses))} cada ${meses} meses, IVA incluido` : 'Pago mes a mes, sin permanencia'}</p>
      <ul>${RESUMEN[p].map(x => `<li>${escapar(x)}</li>`).join('')}</ul>
      ${pagar ? `<button type="button" class="btn${p === necesario || es ? '' : ' sec'}" data-pagar="${p}" data-meses="${meses}">${es ? 'Renovar' : 'Pagar'} $${num(aPagar(p, meses).total)} <span class="sutil-claro">IVA incl.</span></button>
        <p class="plan-mp">Eliges cómo pagar en el paso siguiente</p>` : es ? '' : href ? `<a class="btn${p === necesario ? '' : ' sec'}" href="${href}" target="_blank" rel="noopener">Quiero el plan ${p}</a>` : '<p class="sutil">Pídelo a quien te dio acceso a SaVetia.</p>'}
    </div>`;
  };
  // Siempre en este orden: activarPeriodos reemplaza el selector y las tarjetas al cambiar de período.
  return `<div class="lanzamiento"><b>PRECIO LANZAMIENTO</b>${mesesDescuento && pagar ? `<span>Gracias por tu opinión: tienes <b>10% de descuento en ${mesesDescuento === 3 ? 'los primeros 3 meses' : mesesDescuento === 2 ? 'los próximos 2 meses' : 'el próximo mes'}</b>. Se aplica solo al pagar.</span>` : !actual || actual === 'Prueba' ? '<span>Prueba SaVetia, deja tu opinión y paga <b>10% menos los primeros 3 meses</b>, en cualquier plan. <a href="#/opinion" data-cerrar>Dar mi opinión</a></span>' : ''}</div>
    <div class="periodos" role="group" aria-label="Período de pago">${PERIODOS.map(x => `<button type="button" class="${x.meses === meses ? 'activo' : ''}" data-meses="${x.meses}">${x.nombre}${x.meses > 1 ? `<small>hasta -${Math.max(...ORDEN.slice(1).map(p => ahorro(p, x.meses)))}%</small>` : ''}${x.meses === 12 ? '<small class="economico">Más económico</small>' : ''}</button>`).join('')}</div>
    <div class="planes" data-con-pago="${pagar ? 1 : ''}">${ORDEN.slice(1).map(tarjeta).join('')}</div>`;
}
// Activa el selector de período dentro de un contenedor ya pintado.
export function activarPeriodos(raiz, actual, necesario, clinica) {
  raiz.querySelectorAll('.periodos [data-meses]').forEach(b => b.onclick = () => {
    const caja = b.closest('.periodos').parentElement;
    const pagar = b.closest('.periodos').nextElementSibling?.dataset.conPago === '1';
    const nuevo = document.createElement('div'); nuevo.innerHTML = tarjetasPlanes(actual, necesario, clinica, Number(b.dataset.meses), pagar);
    b.closest('.periodos').nextElementSibling.replaceWith(nuevo.children[2]);
    b.closest('.periodos').replaceWith(nuevo.children[1]);
    activarPeriodos(caja, actual, necesario, clinica);
  });
}

// Pantalla de un módulo que no está en el plan.
export function pantallaBloqueada(modulo, actual, clinica, nombre = NOMBRE_MODULO[modulo], pagar = false) {
  const necesario = MODULO[modulo];
  if (!MOSTRAR_PLANES) return `<div class="cabecera"><h1>${nombre || 'Módulo'}</h1></div>
    <div class="tarjeta plan-aviso"><p><b>🔒 ${nombre || 'Esto'} ${vencido(clinica) ? `no ${/s$| y /.test(nombre || '') ? 'están disponibles' : 'está disponible'}: tu prueba terminó` : `se ${/s$| y /.test(nombre || '') ? 'abren' : 'abre'} al activar tu prueba completa`}.</b></p>
    <p class="sutil">${vencido(clinica) ? 'Tus datos se mantienen. Cuéntanos cómo te fue y escríbenos si quieres seguir.' : `Es sin compromiso, con todas las funciones por ${PRUEBA_COMPLETA.dias} días. Escríbenos para activarla.`}</p>
    <div class="fila"><a class="btn" href="mailto:${escapar(VENTAS_CORREO)}?subject=${encodeURIComponent((vencido(clinica) ? 'Seguir usando SaVetia: ' : 'Activar mi prueba: ') + (clinica?.nombre || ''))}">${vencido(clinica) ? 'Escribir a SaVetia' : 'Pedir la activación'}</a>
      ${botonWhatsApp(`Hola, soy de ${clinica?.nombre || 'una clínica'} y quiero ${vencido(clinica) ? 'seguir usando' : 'activar mi prueba de'} SaVetia.`)}
      <a class="btn sec" href="#/opinion" data-cerrar>Dar mi opinión</a></div></div>`;
  return `<div class="cabecera"><h1>${nombre || 'Módulo'}</h1></div>
    <div class="tarjeta plan-aviso"><p><b>🔒 ${nombre || 'Esto'} ${/s$| y /.test(nombre || '') ? 'vienen' : 'viene'} en el plan ${necesario}.</b></p>
    <p class="sutil">${vencido(clinica) ? `Tu plan ${escapar(clinica.plan)} venció; mientras tanto la clínica funciona como prueba gratis. ` : actual === 'Prueba' ? 'Estás usando la prueba gratis de SaVetia. ' : `Tu plan actual es ${actual}. `}Tus datos quedan guardados: al cambiar de plan se activa al tiro, sin reinstalar nada.</p></div>
    ${tarjetasPlanes(actual, necesario, clinica, 1, pagar)}`;
}

// Diálogo cuando se llega a un límite (pacientes o usuarios).
export function textoLimite(que, plan, completa = false, tope = PRUEBA_COMPLETA.pacientes) {
  if (completa) return que === 'pacientes' ? `La prueba completa permite hasta ${tope} pacientes. Las fichas que ya creaste se mantienen.` : `La prueba completa permite hasta ${PRUEBA_COMPLETA.veterinarios} veterinarios, contando administradores e invitaciones pendientes. Recepción no cuenta.`;
  const n = limite(plan, que);
  if (!MOSTRAR_PLANES) return que === 'pacientes' ? `Esta prueba permite hasta ${n} pacientes. Las fichas que ya creaste se mantienen.` : `Esta prueba permite hasta ${n} usuario${n === 1 ? '' : 's'}.`;
  return que === 'pacientes'
    ? `La prueba gratis permite hasta ${n} pacientes. Para registrar más, pasa a un plan pagado: tus fichas se mantienen.`
    : `Tu plan ${plan} permite hasta ${n} usuario${n === 1 ? '' : 's'}. Para sumar más personas al equipo, cambia de plan.`;
}
