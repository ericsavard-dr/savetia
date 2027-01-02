// Reserva de hora exacta desde el portal del tutor. En la nube mandan las funciones de supabase/reservas.sql; aquí va lo que se ve y las mismas reglas para el modo prueba.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dos = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
const minutos = h => { const [a, b] = String(h).split(':').map(Number); return a * 60 + b; };
export const SERVICIOS_DIRECTOS = ['Consulta', 'Control', 'Vacuna'];
export const ANTICIPACION = 12, DIAS = 30, CAMBIOS = 12;   // valores de partida, iguales a los de la base
const NO_ATIENDE = new Set(['Libre', 'Vacaciones', 'Licencia', 'Capacitación']);

// Horas libres: [[profesional, inicio ISO, 'AAAA-MM-DD', 'HH:MM'], …]
export function calcularHoras({ clinica, perfiles, citas, bloqueos = [], turnos = [] }, ahora = new Date()) {
  const r = clinica.reservas || {}, m = clinica.minutos_cita || 30, minimo = ahora.getTime() + (r.anticipacion ?? ANTICIPACION) * 36e5, out = new Map();
  const vets = new Map(); perfiles.forEach(p => { if (p.activo && p.agenda_nombre && !vets.has(p.agenda_nombre) && !(r.excluir || []).includes(p.agenda_nombre)) vets.set(p.agenda_nombre, p); });
  for (let n = 0; n <= Math.min(r.dias ?? DIAS, 60); n++) {
    const d = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + n), dia = iso(d);
    for (const [vet, p] of vets) {
      if (turnos.some(t => t.perfil_id === p.id && t.fecha === dia && NO_ATIENDE.has(t.tipo))) continue;
      const cierres = bloqueos.filter(b => (!b.veterinario || b.veterinario === vet) && b.desde <= dia && b.hasta >= dia);
      for (const [a, z] of p.horario?.[d.getDay()] || []) for (let k = minutos(a); k + m <= minutos(z); k += m) {
        const hora = `${dos(Math.floor(k / 60))}:${dos(k % 60)}`, ini = new Date(`${dia}T${hora}`).getTime(), fin = ini + m * 6e4;
        if (ini < minimo || cierres.some(b => !b.hora_inicio || (k < minutos(b.hora_fin) && k + m > minutos(b.hora_inicio)))) continue;
        if (citas.some(c => { const x = new Date(c.inicio).getTime(); return c.veterinario === vet && c.estado !== 'cancelada' && x < fin && x + (c.duracion_min || m) * 6e4 > ini; })) continue;
        out.set(vet + ini, [vet, new Date(ini).toISOString(), dia, hora]);
      }
    }
  }
  return [...out.values()].sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));
}

// Dos citas del mismo profesional a la misma hora, cuando al menos una la reservó un tutor (por ejemplo, se agendó sin internet).
export const topa = (c, citas) => c.estado !== 'cancelada' && citas.some(x => x.id !== c.id && x.veterinario === c.veterinario && x.estado !== 'cancelada' && (x.origen === 'web' || c.origen === 'web')
  && new Date(x.inicio).getTime() < new Date(c.inicio).getTime() + c.duracion_min * 6e4 && new Date(x.inicio).getTime() + x.duracion_min * 6e4 > new Date(c.inicio).getTime());

// Qué puede hacer el tutor con una hora reservada en línea. Mismas reglas que mis_horas en la base.
export function permisos(c, clinica, ahora = new Date()) {
  const plazo = Math.min(clinica.reservas?.cambios ?? CAMBIOS, 168), anular = new Date(c.inicio).getTime() - plazo * 36e5 >= ahora.getTime();
  return { plazo, anular, cambiar: anular && c.duracion_min === clinica.minutos_cita };
}

const nombreDia = d => { const t = new Date(d + 'T12:00').toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }); return t[0].toUpperCase() + t.slice(1); };

// Anular pide confirmar. h: { dialogo, avisar, anular }
export function dialogoAnular(p, c, h) {
  const d0 = new Date(c.inicio);
  h.dialogo(`<h2>¿Anular la hora de ${esc(p.nombre)}?</h2>
    <p><b>${esc(nombreDia(iso(d0)))}, ${dos(d0.getHours())}:${dos(d0.getMinutes())}</b><br>${esc(c.veterinario)}</p>
    <p class="sutil">La clínica verá que la anulaste y otra persona podrá tomarla.</p>
    <div class="acciones"><button type="button" class="btn sec" data-cerrar>Mantener</button><button type="button" class="btn peligro" id="an-si">Sí, anular</button></div>`, d => {
    const b = d.querySelector('#an-si');
    b.onclick = async () => {
      b.disabled = true;
      try { await h.anular(); d.close(); h.avisar('Hora anulada'); }
      catch (err) { b.disabled = false; h.avisar(deRed(err) ? 'No se pudo confirmar. Revisa tu conexión y mira tus próximas citas.' : err.message, true); }
    };
  });
}
const deRed = e => /fetch|network|load failed/i.test(e.message);

// El tutor elige profesional, día y hora. Con h.antes, mueve esa hora en vez de reservar otra. h: { dialogo, avisar, cargar, reservar, pedir, antes }
export function dialogoReservar(p, datos, h) {
  const verbo = h.antes ? 'Cambiar hora' : 'Reservar', a0 = h.antes && new Date(h.antes.inicio);
  h.dialogo(`<h2>${h.antes ? 'Cambiar la hora de' : 'Reservar hora para'} ${esc(p.nombre)}</h2><form class="grid" id="f-reserva">
    ${h.antes ? `<p class="ancho" style="margin:0">Hora actual: <b>${esc(nombreDia(iso(a0)).toLowerCase())}, ${dos(a0.getHours())}:${dos(a0.getMinutes())}</b> con ${esc(h.antes.veterinario)}. La conservas hasta confirmar la nueva.</p>` : ''}
    <label${h.antes ? ' hidden' : ''}>¿Qué necesitas?<select name="servicio">${SERVICIOS_DIRECTOS.map(s => `<option>${s}</option>`).join('')}</select></label>
    <label>Profesional<select name="vet"></select></label>
    <label class="ancho">Día<select name="dia"></select></label>
    <fieldset class="ancho horas-reserva"><legend>Hora</legend><div id="r-horas"></div></fieldset>
    <label class="ancho"${h.antes ? ' hidden' : ''}>Cuéntanos el motivo (opcional)<textarea name="motivo" maxlength="500" placeholder="Ej: le toca la vacuna, cojea de la pata trasera…"></textarea></label>
    <p class="ancho sutil" style="margin:0">Si es una urgencia, no reserves aquí: llama a la clínica.</p>
    ${h.antes ? '' : '<button type="button" class="btn sec ancho" id="r-pedir">Otro servicio u otra hora: pedir a la clínica</button>'}
    <div class="acciones"><button type="button" class="btn sec" data-cerrar>Cancelar</button><button class="btn" id="r-ok">${verbo}</button></div></form>`, d => {
    const f = d.querySelector('#f-reserva'), caja = d.querySelector('#r-horas'), ok = d.querySelector('#r-ok');
    const opcion = (v, t, a) => `<option value="${esc(v)}"${v === a ? ' selected' : ''}>${esc(t)}</option>`;
    const deVet = () => datos.horas.filter(x => !f.vet.value || x[0] === f.vet.value);
    const pintarHoras = () => {
      const horas = [...new Map(deVet().filter(x => x[2] === f.dia.value).reverse().map(x => [x[1], x])).values()].reverse();
      caja.innerHTML = horas.map(x => `<label><input type="radio" name="hora" required value="${esc(x[1])}" data-vet="${esc(x[0])}"><span>${esc(x[3])}</span></label>`).join('')
        || '<p class="sutil">No quedan horas libres en línea. Escribe a la clínica.</p>';
      ok.disabled = !horas.length;
    };
    const pintarDias = () => {
      const antes = f.dia.value, n = new Map(); deVet().forEach(x => n.has(x[2]) ? n.get(x[2]).add(x[3]) : n.set(x[2], new Set([x[3]])));
      f.dia.innerHTML = [...n].map(([k, s]) => opcion(k, `${nombreDia(k)} · ${s.size} ${s.size > 1 ? 'horas' : 'hora'}`, antes)).join('') || '<option value="">Sin horas</option>';
      pintarHoras();
    };
    const pintar = () => { const antes = f.vet.value, v = [...new Set(datos.horas.map(x => x[0]))].sort((a, b) => a.localeCompare(b, 'es'));
      f.vet.innerHTML = (v.length > 1 ? opcion('', 'Cualquiera', antes) : '') + v.map(x => opcion(x, x, antes)).join(''); pintarDias(); };
    f.vet.onchange = pintarDias; f.dia.onchange = pintarHoras;
    if (!h.antes) d.querySelector('#r-pedir').onclick = () => { d.close(); h.pedir(); };
    f.onsubmit = async e => {
      e.preventDefault(); const r = f.querySelector('[name=hora]:checked'); if (!r || ok.disabled) return;
      const x = datos.horas.find(y => y[1] === r.value && y[0] === r.dataset.vet);
      ok.disabled = true; ok.textContent = h.antes ? 'Cambiando…' : 'Reservando…';
      try { await h.reservar({ paciente_id: p.id, veterinario: x[0], inicio: x[1], servicio: f.servicio.value, motivo: f.motivo.value.trim() || null });
        d.close(); return h.avisar(`${h.antes ? 'Hora cambiada' : 'Hora reservada'}: ${nombreDia(x[2]).toLowerCase()} a las ${x[3]} con ${x[0]}.`); }
      catch (err) {
        h.avisar(deRed(err) ? 'No se pudo confirmar. Revisa tu conexión y mira en «Próximas citas» antes de intentar de nuevo.' : err.message, true);
        ok.textContent = verbo; ok.disabled = false;
        if (/disponible/.test(err.message)) { try { datos = await h.cargar(); pintar(); } catch { /* queda la lista anterior */ } }
      }
    };
    pintar();
  });
}

// Ajustes de la clínica (solo administrador).
export function tarjetaReservas(clinica, vets, conHorario) {
  const r = clinica.reservas || {}, op = (l, a) => l.map(([v, t]) => `<option value="${v}"${v === a ? ' selected' : ''}>${t}</option>`).join('');
  return `<form class="grid tarjeta" id="f-reservas"><h2 class="ancho" style="margin:0">Reservas en línea</h2>
    <p class="ancho sutil" style="margin:0">El tutor elige una hora libre desde su portal y queda en tu agenda al instante. Solo para consultas, controles y vacunas. Lo demás te llega como solicitud.</p>
    <label class="check ancho"><input type="checkbox" name="activa"${r.activa ? ' checked' : ''}> Recibir reservas en línea</label>
    <label>Anticipación mínima<select name="anticipacion">${op([[2, '2 horas'], [12, '12 horas'], [24, '1 día'], [48, '2 días']], r.anticipacion ?? ANTICIPACION)}</select></label>
    <label>Hasta cuándo se ofrece<select name="dias">${op([[7, '1 semana'], [14, '2 semanas'], [30, '1 mes'], [60, '2 meses']], r.dias ?? DIAS)}</select></label>
    <label>El tutor puede anular o cambiar hasta<select name="cambios">${op([[2, '2 horas antes'], [12, '12 horas antes'], [24, '1 día antes'], [48, '2 días antes']], r.cambios ?? CAMBIOS)}</select></label>
    ${vets.length ? `<fieldset class="ancho"><legend>Quiénes reciben reservas</legend>${vets.map((v, i) => `<label class="check"><input type="checkbox" name="vet${i}"${(r.excluir || []).includes(v) ? '' : ' checked'}> ${esc(v)}${conHorario(v) ? '' : ' <span class="sutil">· sin horario en Equipo</span>'}</label>`).join('')}</fieldset>` : '<p class="ancho aviso-sol">Aún no hay profesionales con agenda. Asigna su horario en Equipo.</p>'}
    <p class="ancho sutil" style="margin:0">Se ofrecen las horas del horario de cada profesional (Equipo), sin las ocupadas, los cierres de agenda ni los días libres o vacaciones de Turnos.</p>
    <div class="acciones"><button class="btn">Guardar reservas</button></div></form>`;
}
export const leerReservas = (f, vets) => ({ activa: f.activa.checked, anticipacion: Number(f.anticipacion.value), dias: Number(f.dias.value), cambios: Number(f.cambios.value), excluir: vets.filter((_, i) => !f['vet' + i].checked) });
