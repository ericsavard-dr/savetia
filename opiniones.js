// Prueba sin compromiso: cuestionario para quienes prueban SaVetia y lista de respuestas para el Panel del vendedor.
// En la nube se guarda con las funciones enviar_opinion, mi_opinion y ver_opiniones (supabase/prueba.sql).
const TAREAS = ['Paciente', 'Hora', 'Consulta', 'Vacuna', 'Receta', 'Sin conexión', 'Inventario', 'Caja', 'Hospital', 'Ninguna'];
// Preguntas del documento "Prueba de SaVetia con veterinarios independientes". Obligatorias: 1, 3 y 5.
export const PREGUNTAS = [
  { id: 'trabajo', t: '¿Cómo trabajas?', tipo: 'una', op: ['A domicilio', 'Clínica propia', 'En clínica de otra persona', 'Mixto'], req: true },
  { id: 'actual', t: '¿Con qué llevas hoy tus fichas y tu agenda?', tipo: 'varias', op: ['Papel', 'Excel o Google', 'WhatsApp', 'Otro software'], extra: '¿Cuál software?' },
  { id: 'tareas', t: '¿Qué tareas de la pauta pudiste terminar sin ayuda?', tipo: 'varias', op: TAREAS, req: true },
  { id: 'trabas', t: '¿Dónde te trabaste o dudaste? Cuenta qué esperabas que pasara.', tipo: 'texto' },
  { id: 'cambio', t: 'Si pudieras cambiar una sola cosa, ¿cuál sería?', tipo: 'texto', req: true },
  { id: 'falta', t: '¿Qué te falta para usarlo con pacientes reales?', tipo: 'texto' },
  { id: 'sobra', t: '¿Qué parte no usarías nunca?', tipo: 'texto' },
  { id: 'facilidad', t: '¿Qué tan fácil fue usarlo en el equipo que elegiste?', tipo: 'una', op: ['1 (muy difícil)', '2', '3', '4', '5 (muy fácil)'], extraOp: ['Celular', 'Tablet', 'Computador'], extra: 'Equipo' },
  { id: 'usaria', t: 'Si estuviera corregido lo que anotaste, ¿lo usarías en tu trabajo?', tipo: 'una', op: ['Sí', 'Tal vez', 'No'], extra: '¿Por qué?' },
  { id: 'llamada', t: '¿Podemos llamarte 15 minutos para entender mejor tus respuestas?', tipo: 'una', op: ['Sí', 'No'], extra: 'Tu teléfono o correo' }
];
export const textoRespuesta = (p, r) => { const v = r?.[p.id]; return [Array.isArray(v) ? v.join(', ') : v, r?.[p.id + '_extra']].filter(Boolean).join(' · '); };

const CLAVE = 'savetia-opinion:';
const DIA = 86400000;

// h: { esc, avisar, usuario: () => id, enviar: async respuestas => void, anterior: async () => respuestas | null }
export function crearOpiniones(h) {
  const { esc, avisar } = h;
  const leer = () => { try { return JSON.parse(localStorage.getItem(CLAVE + h.usuario())) || {}; } catch { return {}; } };
  const anotar = x => { try { localStorage.setItem(CLAVE + h.usuario(), JSON.stringify({ ...leer(), ...x })); } catch { /* sin almacenamiento */ } };

  const campo = (p, i, r) => {
    const marcadas = [].concat(r[p.id] || []), tipo = p.tipo === 'una' ? 'radio' : 'checkbox';
    const extra = !p.extra ? '' : p.extraOp
      ? `<label>${p.extra}<select name="${p.id}_extra"><option></option>${p.extraOp.map(o => `<option${o === r[p.id + '_extra'] ? ' selected' : ''}>${o}</option>`).join('')}</select></label>`
      : `<label>${p.extra}<input name="${p.id}_extra" maxlength="300" value="${esc(r[p.id + '_extra'])}"></label>`;
    return `<fieldset class="tarjeta pregunta" data-p="${p.id}"><legend>${i + 1}. ${p.t}${p.req ? ' <span class="sutil">(obligatoria)</span>' : ''}</legend>
      ${p.tipo === 'texto' ? `<textarea name="${p.id}" maxlength="2000" aria-label="${esc(p.t)}">${esc(r[p.id])}</textarea>`
        : `<div class="opciones">${p.op.map(o => `<label class="check"><input type="${tipo}" name="${p.id}" value="${esc(o)}"${marcadas.includes(o) ? ' checked' : ''}> ${o}</label>`).join('')}</div>${extra}`}</fieldset>`;
  };
  const respuestas = f => {
    const d = new FormData(f), r = {};
    PREGUNTAS.forEach(p => {
      const v = p.tipo === 'varias' ? d.getAll(p.id) : String(d.get(p.id) || '').trim(); if (v.length) r[p.id] = v;
      const x = String(d.get(p.id + '_extra') || '').trim(); if (x) r[p.id + '_extra'] = x;
    });
    return r;
  };

  async function vista(el) {
    const m = leer();
    let previa = m.borrador || null;
    if (!previa) { el.innerHTML = '<p class="cargando">Cargando…</p>'; previa = await h.anterior().catch(() => null); }
    if (previa && !m.borrador) anotar({ enviada: true });
    el.innerHTML = `<div class="opinion"><h1>Dar mi opinión</h1>
      <p>Estás probando SaVetia <b>sin compromiso</b>. La prueba dura un tiempo limitado, y tu opinión, buena o mala, nos ayuda a decidir qué mejorar. Si pruebas la app y respondes, tu clínica tendrá un <b>10% de descuento en los primeros 3 meses</b> si más adelante decide suscribirse, en cualquier plan.</p>
      <p class="sutil">Tus respuestas las verá el equipo de SaVetia junto con tu nombre, tu correo y el nombre de tu clínica. No escribas datos de tutores ni de pacientes.</p>
      <form id="f-op" novalidate>${PREGUNTAS.map((p, i) => campo(p, i, previa || {})).join('')}
        <div class="acciones"><button class="btn">${leer().enviada ? 'Actualizar mi opinión' : 'Enviar mi opinión'}</button></div></form></div>`;
    const f = el.querySelector('#f-op');
    f.addEventListener('change', e => {   // "Ninguna" no se mezcla con las demás tareas
      if (e.target.name !== 'tareas' || !e.target.checked) return;
      f.querySelectorAll('[name=tareas]').forEach(x => { if ((e.target.value === 'Ninguna') !== (x.value === 'Ninguna')) x.checked = false; });
    });
    ['input', 'change'].forEach(t => f.addEventListener(t, () => anotar({ borrador: respuestas(f) })));
    f.onsubmit = async e => {
      e.preventDefault(); const r = respuestas(f);
      const falta = PREGUNTAS.find(p => p.req && !r[p.id]?.length);
      if (falta) { avisar('Falta responder una pregunta obligatoria', true); f.querySelector(`[data-p="${falta.id}"]`).scrollIntoView({ block: 'center' }); return; }
      if (!navigator.onLine) return avisar('Sin internet. Tus respuestas quedan guardadas aquí para enviarlas después.', true);
      const b = f.querySelector('.acciones .btn'); b.disabled = true;
      try { await h.enviar(r); } catch (err) { console.error(err); b.disabled = false; return avisar('No se pudo enviar. Tus respuestas siguen guardadas en este equipo.', true); }
      anotar({ borrador: null, enviada: true });
      el.innerHTML = `<div class="opinion"><h1>¡Gracias!</h1><div class="tarjeta plan-ok"><p>Recibimos tu opinión. Tu clínica queda con un <b>10% de descuento en los primeros 3 meses</b> de cualquier plan, por si más adelante decide suscribirse. Se aplica solo, sin códigos. No tienes que contratar nada.</p></div>
        <a class="btn" href="#/agenda">Volver a la agenda</a></div>`;
    };
  }

  // Aviso en la agenda: aparece a los 3 días de uso en el equipo, se puede postergar y no insiste más de 3 veces.
  function aviso(el) {
    const m = leer();
    if (!m.desde) { anotar({ desde: Date.now() }); return; }
    if (m.enviada || (m.veces || 0) >= 3 || Date.now() < (m.despues || m.desde + 3 * DIA)) return;
    el.insertAdjacentHTML('afterbegin', `<div class="tarjeta plan-aviso fila" id="aviso-opinion"><span class="crece"><b>¿Cómo te ha ido con SaVetia?</b><br><span class="sutil">Son 10 preguntas y solo 3 son obligatorias.</span></span>
      <a class="btn chico" href="#/opinion">Dar mi opinión</a><button class="btn chico sec" id="op-tarde">Más tarde</button></div>`);
    el.querySelector('#op-tarde').onclick = () => { anotar({ despues: Date.now() + 3 * DIA, veces: (m.veces || 0) + 1 }); el.querySelector('#aviso-opinion').remove(); };
  }
  return { vista, aviso, enviada: () => !!leer().enviada };
}

// Lista de opiniones para el Panel del vendedor. filas: [{ creado, clinica, nombre, correo, respuestas }]
export function htmlOpiniones(filas, esc) {
  const con = (id, v) => filas.filter(x => x.respuestas?.[id] === v).length;
  return `<div class="cabecera" style="margin-top:18px"><h2 style="margin:0">Opiniones de la prueba (${filas.length})</h2>${filas.length ? '<button class="btn chico sec" id="op-csv">Descargar planilla</button>' : ''}</div>
    ${filas.length ? `<p class="sutil">¿Lo usarían? Sí: ${con('usaria', 'Sí')} · Tal vez: ${con('usaria', 'Tal vez')} · No: ${con('usaria', 'No')}. Las clínicas que responden tienen 10% de descuento en sus primeros 3 meses. Se aplica solo al pagar.</p>` : '<p class="vacio">Aún no hay respuestas.</p>'}
    <div class="instrucciones">${filas.map(x => `<details><summary>${esc(x.clinica || 'Sin clínica')} · ${esc(x.nombre || x.correo || '')} · ${esc(new Date(x.creado).toLocaleDateString('es-CL'))}</summary>
      <p class="sutil">${esc(x.correo || '')}</p>${PREGUNTAS.map(p => [p, textoRespuesta(p, x.respuestas)]).filter(([, r]) => r).map(([p, r]) => `<p><span class="sutil">${p.t}</span><br>${esc(r)}</p>`).join('')}</details>`).join('')}</div>`;
}
export function descargarOpiniones(filas) {
  // Un texto que parte con = + - @ se ejecutaría como fórmula al abrir la planilla.
  const c = v => { const s = String(v ?? ''); return '"' + (/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"'; };
  const csv = '\ufeff' + [['Fecha', 'Clínica', 'Nombre', 'Correo', ...PREGUNTAS.map(p => p.t)], ...filas.map(x => [new Date(x.creado).toLocaleString('es-CL'), x.clinica, x.nombre, x.correo, ...PREGUNTAS.map(p => textoRespuesta(p, x.respuestas))])].map(f => f.map(c).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
  a.href = url; a.download = 'opiniones-savetia.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
