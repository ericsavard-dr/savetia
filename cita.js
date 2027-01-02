// Página del recordatorio: confirmar o anular una cita con el enlace del correo, sin cuenta (supabase/recordatorio-enlace.sql).
// Abrir el enlace no cambia nada: algunos correos abren los enlaces solos para revisarlos. Siempre hay que tocar un botón.
import { createClient } from './vendor/supabase.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
const r = document.getElementById('r');
const ESTADOS = { agendada: 'Por confirmar', confirmada: 'Confirmada', cancelada: 'Anulada', atendida: 'Atendida', no_asistio: 'No asistió' };
const caja = (titulo, texto, extra = '') => { r.innerHTML = `<div class="tarjeta"><h2 style="margin-top:0">${titulo}</h2><p>${texto}</p>${extra}</div>`; };
const llamar = async (f, p) => { const { data, error } = await sb.rpc(f, p); if (error) throw error; return data; };
const deRed = e => /fetch|network|load failed/i.test(e.message);
const digitos = t => { const n = String(t || '').replace(/\D/g, '').replace(/^0+/, ''); return n.length === 9 ? '56' + n : n.length === 8 ? '569' + n : n.length > 9 ? n : ''; };

let codigo = '', cita = null, paso = '';
function pintar(aviso = '', malo = false) {
  const c = cita, d = new Date(c.inicio), t = { timeZone: c.zona };
  const dia = d.toLocaleDateString('es-CL', { ...t, weekday: 'long', day: 'numeric', month: 'long' }), hora = d.toLocaleTimeString('es-CL', { ...t, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const wa = digitos(c.telefono), texto = encodeURIComponent(`Hola, escribo por la hora de ${c.mascota || 'mi mascota'} del ${dia} a las ${hora}.`);
  const contacto = c.telefono ? `<div class="fila">${wa ? `<a class="btn sec" href="https://wa.me/${wa}?text=${texto}" target="_blank" rel="noopener">WhatsApp</a>` : ''}<a class="btn sec" href="tel:${esc(c.telefono.replace(/[^\d+]/g, ''))}">Llamar</a></div>` : '';
  const boton = (id, tx, clase = '') => `<button type="button" class="btn ${clase}" id="${id}">${tx}</button>`;
  let abajo = '';
  if (!c.vigente) abajo = `<p>${c.estado === 'cancelada' ? 'Esta hora está anulada.' : 'Esta hora ya pasó.'} Para pedir otra, escribe a la clínica.</p>${contacto}`;
  else if (paso === 'anular' && c.anular) abajo = `<p><b>¿Anular esta hora?</b> Otra persona podrá tomarla.</p><div class="fila">${boton('volver', 'Mantener', 'sec')}${boton('si-anular', 'Sí, anular', 'peligro')}</div>`;
  else if (paso === 'cambiar' && c.cambiar) abajo = `<p>Para elegir otra hora, entra al portal con <b>el mismo correo donde recibiste el recordatorio</b> y toca <b>Cambiar</b>. Si no tienes cuenta, créala gratis como tutor.</p><div class="fila">${boton('volver', 'Volver', 'sec')}<a class="btn" href="index.html">Ir al portal</a></div>`;
  else {
    const botones = [c.estado === 'agendada' ? boton('confirmar', 'Confirmar que voy') : '', c.cambiar ? boton('cambiar', 'Cambiar', 'sec') : '', c.anular ? boton('anular', 'Anular', 'sec') : ''].join('');
    abajo = `${botones ? `<div class="fila">${botones}</div>` : ''}${c.anular ? '' : `<p class="sutil" style="margin:14px 0 8px">¿No puedes venir o necesitas otra hora? Avísale a la clínica.</p>${contacto}`}`;
  }
  r.innerHTML = `<div class="tarjeta"><p class="sutil" style="margin:0">${esc(c.clinica)}</p>
    <h2 style="margin:4px 0 8px">${esc(c.mascota || 'Tu mascota')} <span class="chip ${esc(c.estado)}">${esc(ESTADOS[c.estado] || c.estado)}</span></h2>
    <p style="font-size:18px;margin:0 0 4px"><b>${esc(dia[0].toUpperCase() + dia.slice(1))}, ${esc(hora)}</b></p><p style="margin:0 0 14px">Con ${esc(c.veterinario)}</p>
    ${aviso ? `<p role="status" ${malo ? 'style="color:var(--mal)"' : ''}><b>${esc(aviso)}</b></p>` : ''}${abajo}</div>`;
  const al = (id, f) => { const b = document.getElementById(id); if (b) b.onclick = f; };
  const ir = p => () => { paso = p; pintar(); };
  al('volver', ir('')); al('cambiar', ir('cambiar')); al('anular', ir('anular'));
  const responder = (accion, listo) => async () => {
    r.querySelectorAll('button').forEach(b => { b.disabled = true; });
    try { cita = await llamar('responder_cita', { p_codigo: codigo, p_inicio: c.inicio, p_accion: accion }); paso = ''; pintar(listo); }
    catch (e) {
      if (!deRed(e)) cita = await llamar('ver_cita', { p_codigo: codigo }).catch(() => null) || cita;
      paso = ''; pintar(deRed(e) ? 'No se pudo guardar. Revisa tu conexión e intenta de nuevo.' : e.message, true);
    }
  };
  al('confirmar', responder('confirmar', '¡Gracias! Tu hora quedó confirmada.')); al('si-anular', responder('anular', 'Listo. La clínica verá que la anulaste.'));
}
async function abrir() {
  const p = new URLSearchParams(location.hash.slice(1)); codigo = p.get('c') || ''; paso = ['anular', 'cambiar'].includes(p.get('a')) ? p.get('a') : '';
  const perdido = () => caja('Enlace no disponible', 'Puede estar incompleto o ser de una hora que ya pasó. Ábrelo de nuevo desde el correo o escribe a tu clínica.');
  if (!/^[0-9a-f]{32}$/.test(codigo)) return perdido();
  try { cita = await llamar('ver_cita', { p_codigo: codigo }); if (!cita) return perdido(); pintar(); }
  catch (e) { caja('No se pudo abrir tu hora', deRed(e) ? 'Revisa tu conexión e intenta de nuevo.' : 'Intenta de nuevo en unos minutos.', '<button type="button" class="btn" id="otra">Reintentar</button>'); document.getElementById('otra').onclick = abrir; }
}
window.addEventListener('hashchange', abrir);
abrir();
