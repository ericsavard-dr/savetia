// Importar tutores y pacientes desde una planilla (Excel o CSV). La planilla se lee en el equipo; solo se guarda lo que la persona confirma.
// Regla de oro: ante la duda no se adivina. Lo que no se entiende queda en blanco y se avisa con su número de fila.
import { llano } from './texto.js';
import { leerPlanilla } from './planilla.js';

export const MAXIMO = 5000;
// Campo → cómo se muestra y cómo suelen llamar a esa columna. El orden de los nombres es la preferencia.
export const CAMPOS = {
  nombre: ['Nombre de la mascota', ['mascota', 'nombremascota', 'nombredelamascota', 'nombredemascota', 'paciente', 'nombrepaciente', 'nombredelpaciente', 'nombreanimal', 'animal']],
  tutor: ['Nombre del tutor', ['tutor', 'nombretutor', 'nombredeltutor', 'tutora', 'tutoroa', 'propietario', 'nombrepropietario', 'nombredelpropietario', 'dueno', 'duenoa', 'nombredueno', 'nombredeldueno', 'cliente', 'nombrecliente', 'nombredelcliente', 'responsable']],
  apellido: ['Apellido del tutor', ['apellidotutor', 'apellidodeltutor', 'apellidostutor', 'apellidopropietario', 'apellidocliente', 'apellidodueno', 'apellidos', 'apellido']],
  rut: ['RUT del tutor', ['rut', 'ruttutor', 'rutdeltutor', 'rutcliente', 'rutpropietario', 'rutdueno', 'run']],
  telefono: ['Teléfono', ['celular', 'whatsapp', 'telefonowhatsapp', 'movil', 'telefonomovil', 'telefonocelular', 'telefono', 'telefonotutor', 'telefonodeltutor', 'telefonocliente', 'telefono1', 'fono', 'contacto']],
  correo: ['Correo', ['correo', 'email', 'mail', 'correoelectronico', 'correotutor', 'correodeltutor', 'emailtutor', 'emailcliente', 'correocliente']],
  direccion: ['Dirección', ['direccion', 'domicilio', 'direcciontutor', 'direcciondeltutor', 'direccioncliente']],
  especie: ['Especie', ['especie', 'tipodemascota', 'tipomascota', 'tipodeanimal', 'tipo']],
  raza: ['Raza', ['raza']],
  sexo: ['Sexo', ['sexo', 'genero']],
  nacimiento: ['Fecha de nacimiento', ['nacimiento', 'fechanacimiento', 'fechadenacimiento', 'fnacimiento', 'fechanac', 'fecnac']],
  color: ['Color', ['color', 'pelaje', 'colorpelaje', 'manto']],
  chip: ['Microchip', ['microchip', 'chip', 'nchip', 'numerochip', 'numerodechip', 'nmicrochip', 'numeromicrochip', 'numerodemicrochip']],
  esterilizado: ['Esterilizado', ['esterilizado', 'esterilizada', 'esterilizadoa', 'castrado', 'castrada', 'castradoa']],
  alergias: ['Alergias', ['alergias', 'alergia']],
  fallecido: ['Fallecido', ['fallecido', 'fallecida', 'fallecidoa', 'muerto', 'fechafallecimiento', 'fechadefallecimiento', 'deceso']],
  notas: ['Notas', ['notas', 'nota', 'observaciones', 'observacion', 'comentarios', 'comentario']]
};
const clave = s => llano(s).replace(/[^a-z0-9]/g, '');

// Qué columna corresponde a cada campo: { nombre: 0, tutor: 3, … }
export function reconocer(titulos) {
  const t = titulos.map(clave), mapa = {}, usadas = new Set();
  const tomar = (campo, i) => { if (i >= 0 && !usadas.has(i) && mapa[campo] == null) { mapa[campo] = i; usadas.add(i); } };
  for (const [campo, [, nombres]] of Object.entries(CAMPOS)) for (const n of nombres) tomar(campo, t.indexOf(n));
  // «Nombre» a secas es la mascota, salvo que la mascota ya tenga su columna.
  for (const n of ['nombre', 'nombres', 'nombrecompleto']) tomar(mapa.nombre == null ? 'nombre' : 'tutor', t.indexOf(n));
  return mapa;
}
// La fila de títulos puede no ser la primera (logo, nombre de la clínica…).
export function buscarTitulos(filas) {
  let mejor = 0, max = 0;
  filas.slice(0, 15).forEach((f, i) => { const n = Object.keys(reconocer(f.celdas)).length; if (n > max) { max = n; mejor = i; } });
  return mejor;
}

// ---------- Cada dato ----------
const ESPECIE = { Perro: 'perro perra perrito perrita can canino canina canis', Gato: 'gato gata gatito gatita felino felina', Conejo: 'conejo coneja', Ave: 'ave pajaro loro lora catita cata canario gallina cacatua ninfa agapornis',
  Roedor: 'roedor hamster cuy cuye cobayo cobaya raton rata chinchilla jerbo degu', Reptil: 'reptil tortuga iguana lagarto serpiente gecko', 'Hurón': 'huron hurona', 'Fauna silvestre': 'silvestre faunasilvestre', Otro: 'otro otra otros' };
const especieDe = s => Object.keys(ESPECIE).find(e => ESPECIE[e].split(' ').includes(clave(s)));
const NO = new Set(['no', 'n', 'false', 'falso', '0', 'ninguna', 'ninguno', 'sin', 'na', 'noaplica', 'negativo', 'entero', 'entera']);
const SI = new Set(['si', 's', 'x', 'true', 'verdadero', '1', 'esterilizado', 'esterilizada', 'castrado', 'castrada']);
const nada = s => /^[\s\-–—./_]*$/.test(s) || NO.has(clave(s));   // vacío, un guion o «no». Un «?» no es un no
const sinAlergias = s => nada(s) || /^(sin|no|ninguna?)(alergias?|tiene|presenta|conocidas?|registra(das?)?|refiere)+$/.test(clave(s));
const CIENTIFICO = /^\d([.,]\d+)?e\+?\d+$/i;   // 9,85E+14: el CSV ya perdió los números

export function fechaDe(s, desde1904, hoy = new Date()) {
  s = String(s).trim(); let a, m, d, r;
  if (/^\d{4,5}(\.\d+)?$/.test(s) && Number(s) > 2100) { const f = new Date(Date.UTC(1899, 11, 30) + (Math.floor(Number(s)) + (desde1904 ? 1462 : 0)) * 864e5); [a, m, d] = [f.getUTCFullYear(), f.getUTCMonth() + 1, f.getUTCDate()]; }
  else if ((r = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/))) [a, m, d] = r.slice(1).map(Number);
  else if ((r = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?: .*)?$/))) { [d, m, a] = r.slice(1).map(Number); if (a < 100) a += a + 2000 > hoy.getFullYear() ? 1900 : 2000; }   // en Chile va primero el día
  else return null;
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d || a < 1950 || f > hoy) return null;
  return f.toISOString().slice(0, 10);
}
// RUT en una sola forma, o '' si no es válido. Los de relleno (11.111.111-1) no sirven para reconocer a alguien.
export function rutDe(s) {
  const r = String(s || '').replace(/[^\dkK]/g, '').toUpperCase(), n = r.slice(0, -1);
  if (!/^\d{6,8}$/.test(n) || /^(\d)\1+$/.test(n)) return '';
  let suma = 0, por = 2; for (const c of [...n].reverse()) { suma += c * por; por = por === 7 ? 2 : por + 1; }
  const dv = 11 - suma % 11; return r.slice(-1) === (dv === 11 ? '0' : dv === 10 ? 'K' : String(dv)) ? r : '';
}
const telefonoDe = s => { const n = String(s || '').replace(/\D/g, '').slice(-8); return n.length === 8 && !/^(\d)\1+$/.test(n) ? n : ''; };
const nombreDe = s => llano(s).replace(/\s+/g, ' ').trim();
const chipDe = s => { const c = clave(s); return c.length >= 9 && !/^(\d)\1+$/.test(c) ? c : ''; };
const llaves = t => { const n = nombreDe(t.nombre), r = rutDe(t.rut), f = telefonoDe(t.telefono), c = llano(t.correo).trim(); return [r && 'r' + r, f && 'f' + f + n, c && 'c' + c + n].filter(Boolean); };

// Revisa toda la planilla contra lo que ya hay en la app. No guarda nada.
export function analizar(filas, mapa, { pacientes = [], tutores = [], cupo = Infinity, desde1904 = false, hoy } = {}) {
  const res = { listos: [], repetidos: [], errores: [], avisos: [], fuera: 0 };
  const indice = new Map(), porNombre = new Map(), nuevos = new Map(), chips = new Map();
  const agrupar = (m, k, v) => m.has(k) ? m.get(k).push(v) : m.set(k, [v]);
  const anotar = t => llaves(t).forEach(k => indice.has(k) || indice.set(k, t));
  tutores.forEach(t => { anotar(t); agrupar(porNombre, nombreDe(t.nombre), t); });
  const mascotas = new Map();
  pacientes.forEach(p => { agrupar(mascotas, p.tutor_id, p); if (chipDe(p.chip)) chips.set(chipDe(p.chip), p); });
  const igual = (p, q) => nombreDe(p.nombre) === nombreDe(q.nombre) && (p.especie === q.especie || p.especie === 'Otro' || q.especie === 'Otro');

  const leidas = filas.map(({ n, celdas }) => {
    const v = k => mapa[k] == null ? '' : (celdas[mapa[k]] || '').trim(), dudas = [];
    if (!Object.keys(mapa).some(v)) return null;
    const quien = [v('nombre'), [v('tutor'), v('apellido')].filter(Boolean).join(' ')], [nombre, tutor] = quien;
    const fila = { n, quien: quien.filter(Boolean).join(' · ') || 'sin nombres', dudas };
    if (!nombre || !tutor) return { ...fila, error: !nombre ? 'Falta el nombre de la mascota' : 'Falta el nombre del tutor' };
    const vacio = (k, texto) => { dudas.push(texto); return null; };
    const entero = k => CIENTIFICO.test(v(k)) ? vacio(k, `${CAMPOS[k][0]} «${v(k)}»: la planilla perdió los números, quedará en blanco`) : v(k) || null;
    let especie = especieDe(v('especie')), notas = v('notas');
    if (!especie) { if (mapa.especie != null) dudas.push(v('especie') ? `Especie «${v('especie')}»: quedará como Otro` : 'Sin especie: quedará como Otro'); if (v('especie')) notas = [notas, 'Especie en la planilla: ' + v('especie')].filter(Boolean).join('\n'); especie = 'Otro'; }
    const sx = clave(v('sexo')), sexo = /^(m|macho|machos|masculino|machocastrado|machoesterilizado|machoentero)$/.test(sx) ? 'Macho' : /^(h|f|hembra|hembras|femenino|hembraesterilizada|hembracastrada|hembraentera)$/.test(sx) ? 'Hembra'
      : !nada(v('sexo')) ? vacio('sexo', `Sexo «${v('sexo')}»: quedará en blanco`) : null;
    const es = clave(v('esterilizado')), esterilizado = SI.has(es) || (nada(v('esterilizado')) && !es && /(castrad|esterilizad)/.test(sx));
    if (!SI.has(es) && !nada(v('esterilizado'))) dudas.push(`Esterilizado «${v('esterilizado')}»: quedará sin marcar`);
    const nacimiento = v('nacimiento') ? fechaDe(v('nacimiento'), desde1904, hoy) || vacio('nacimiento', `Nacimiento «${v('nacimiento')}»: no se entiende, quedará en blanco`) : null;
    const fa = clave(v('fallecido')), fallecido = SI.has(fa) || /\d{4}|fallec|muert/.test(fa);
    if (!fallecido && !nada(v('fallecido')) && !/^viv[oa]$/.test(fa)) dudas.push(`Fallecido «${v('fallecido')}»: quedará como viva, revísalo`);
    const correo = v('correo') ? (/^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/.test(v('correo')) ? v('correo').toLowerCase() : vacio('correo', `Correo «${v('correo')}»: no es válido, quedará en blanco`)) : null;
    if (v('rut') && !rutDe(v('rut'))) dudas.push(`RUT «${v('rut')}»: el dígito verificador no calza, revísalo`);
    return { ...fila,
      tutor: { nombre: tutor, rut: v('rut') || null, telefono: entero('telefono'), correo, direccion: v('direccion') || null },
      paciente: { nombre, especie, raza: v('raza') || null, sexo, nacimiento, color: v('color') || null, chip: entero('chip'), esterilizado,
        alergias: sinAlergias(v('alergias')) ? null : v('alergias'), notas: notas || null, fallecido } };
  }).filter(Boolean);

  // Primero las filas que traen RUT, teléfono o correo: con ellas se reconoce a cada tutor.
  const conDatos = f => f.tutor && llaves(f.tutor).length > 0;
  for (const f of [...leidas.filter(f => f.error || conDatos(f)), ...leidas.filter(f => !f.error && !conDatos(f))]) {
    if (f.error) { res.errores.push({ n: f.n, quien: f.quien, texto: f.error }); continue; }
    const t = f.tutor, ks = llaves(t), rut = rutDe(t.rut), tocayos = porNombre.get(nombreDe(t.nombre)) || [];
    let de = ks.map(k => indice.get(k)).find(x => x && !(rut && rutDe(x.rut) && rutDe(x.rut) !== rut));
    if (de && nombreDe(de.nombre) !== nombreDe(t.nombre)) f.dudas.push(`El RUT es de ${de.nombre}: la ficha quedará con ese tutor`);
    let suyas = de ? mascotas.get(de.id) || [] : [];
    if (!de) {
      const conIgual = tocayos.filter(x => (mascotas.get(x.id) || []).some(p => igual(p, f.paciente)));
      if (!ks.length && conIgual.length) suyas = mascotas.get(conIgual[0].id);
      else if (!ks.length && tocayos.length === 1 && nuevos.has(tocayos[0].id)) { de = tocayos[0]; suyas = mascotas.get(de.id) || []; f.dudas.push('Sin RUT, teléfono ni correo: se juntará con el tutor del mismo nombre de esta planilla'); }
      else if (tocayos.length) f.dudas.push(conIgual.length ? 'Ya hay una mascota y un tutor con estos nombres, pero con otros datos de contacto: revisa que no sea la misma' : 'Ya hay un tutor con ese nombre, pero no calzan sus datos: se creará otro');
    }
    const otro = chips.get(chipDe(f.paciente.chip));
    if (suyas.some(p => igual(p, f.paciente)) || otro) { res.repetidos.push({ n: f.n, quien: f.quien, texto: otro ? `El microchip ya es de ${otro.nombre}` : 'Ya está con ese tutor' }); continue; }
    if (!de) { de = { id: crypto.randomUUID(), ...t, acepta_ofertas: false }; nuevos.set(de.id, de); agrupar(porNombre, nombreDe(de.nombre), de); }
    else if (nuevos.has(de.id)) for (const k in t) de[k] ??= t[k];   // la segunda mascota puede traer el correo que faltaba
    anotar(de);
    const p = { id: crypto.randomUUID(), tutor_id: de.id, ...f.paciente };
    agrupar(mascotas, de.id, p); if (chipDe(p.chip)) chips.set(chipDe(p.chip), p);
    res.listos.push({ n: f.n, quien: f.quien, paciente: p, tutor: de, dudas: f.dudas });
  }
  for (const k of ['listos', 'repetidos', 'errores']) res[k].sort((a, b) => a.n - b.n);
  res.fuera = Math.max(0, res.listos.length - cupo); if (res.fuera) res.listos.length = cupo;
  for (const l of res.listos) for (const texto of l.dudas) res.avisos.push({ n: l.n, quien: l.quien, texto });
  const usados = new Set(res.listos.map(l => l.tutor.id));
  res.pacientes = res.listos.map(l => l.paciente); res.tutores = [...nuevos.values()].filter(t => usados.has(t.id));
  return res;
}

// ---------- Pantalla ----------
const cuantos = (n, uno, varios) => `${n.toLocaleString('es-CL')} ${n === 1 ? uno : varios}`;
const EJEMPLO = '\ufeffMascota;Especie;Raza;Sexo;Fecha de nacimiento;Color;Microchip;Esterilizado;Alergias;Notas;Tutor;RUT;Teléfono;Correo;Dirección\r\nLuna;Perro;Mestiza;Hembra;15-03-2021;Café;;Sí;;;Camila Ejemplo;;+56 9 1234 5678;camila@example.com;Los Andes\r\n';

// h: { db, esc, dialogo, avisar, tope, textoTope, alTerminar }
export function abrirImportador(h) {
  const { esc } = h;
  const lista = (titulo, filas, abierto) => filas.length ? `<details${abierto ? ' open' : ''}><summary><b>${titulo}</b></summary><ul class="imp-lista">${filas.slice(0, 100).map(f => `<li>Fila ${f.n}, ${esc(f.quien)}: ${esc(f.texto)}</li>`).join('')}${filas.length > 100 ? `<li>y ${filas.length - 100} más</li>` : ''}</ul></details>` : '';
  h.dialogo('<div id="imp"></div>', d => {
    const caja = d.querySelector('#imp');
    let hojas, hoja, titulos, mapa, res, ocupado = false, turno = 0;
    d.addEventListener('cancel', e => { if (ocupado) e.preventDefault(); });
    const pintar = html => { caja.innerHTML = html; caja.querySelectorAll('[data-cerrar]').forEach(b => b.onclick = () => d.close()); d.querySelector('.contenido').scrollTop = 0; };

    async function inicio(error) {
      const ultima = await h.db.ultimaImportacion();
      pintar(`<h2>Importar pacientes desde Excel</h2>
        <p>Trae los tutores y sus mascotas desde tu planilla, con una mascota por fila. No se guarda nada hasta que lo confirmes.</p>
        ${error ? `<p class="aviso-sol" role="alert">${esc(error)}</p>` : ''}
        <div class="fila"><label class="btn" style="flex-direction:row">Elegir planilla<input type="file" id="imp-archivo" accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="imp-oculto"></label>
          <button type="button" class="btn sec" id="imp-ejemplo">Descargar ejemplo</button></div>
        <p class="sutil">Excel (.xlsx) o CSV, hasta ${MAXIMO.toLocaleString('es-CL')} filas. Trae los datos de la ficha y del tutor; las vacunas y el historial todavía no. El archivo se lee en este equipo y no se envía.</p>
        ${ultima ? `<div class="tarjeta"><b>Última importación en este equipo</b><p class="sutil" style="margin:4px 0 8px">${esc(new Date(ultima.en).toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short' }))} · ${cuantos(ultima.pacientes.length, 'paciente', 'pacientes')}</p><button type="button" class="btn chico sec" id="imp-deshacer">Deshacer importación</button></div>` : ''}
        <div class="acciones"><button type="button" class="btn sec" data-cerrar>Cerrar</button></div>`);
      caja.querySelector('#imp-ejemplo').onclick = () => {
        const url = URL.createObjectURL(new Blob([EJEMPLO], { type: 'text/csv' })), a = document.createElement('a');
        a.href = url; a.download = 'ejemplo-pacientes.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      };
      caja.querySelector('#imp-archivo').onchange = e => e.target.files[0] && leer(e.target.files[0]);
      caja.querySelector('#imp-deshacer')?.addEventListener('click', () => deshacer(ultima));
    }
    async function leer(archivo) {
      pintar('<h2>Leyendo la planilla…</h2><p class="sutil" role="status">Puede tardar unos segundos.</p>');
      try {
        if (archivo.size > 10e6) throw new Error('El archivo pesa más de 10 MB. Divídelo en dos planillas.');
        hojas = (await leerPlanilla(new Uint8Array(await archivo.arrayBuffer()))).filter(x => x.filas.length > 1);
        if (!hojas.length) throw new Error('La planilla está vacía o solo tiene títulos.');
        // Parte por la hoja que más se parece a una lista de pacientes.
        const puntos = x => Object.keys(reconocer(x.filas[buscarTitulos(x.filas)].celdas)).length;
        if (navigator.onLine) await h.db.sincronizar?.();   // para no repetir lo que otra persona ya creó
        elegirHoja(hojas.reduce((a, b) => puntos(b) > puntos(a) ? b : a));
        await revisar();
      } catch (e) { console.error(e); await inicio(e.message || 'No se pudo leer el archivo.'); }
    }
    function elegirHoja(x) { hoja = x; titulos = buscarTitulos(x.filas); mapa = reconocer(x.filas[titulos].celdas); }

    async function revisar(foco) {
      const mio = ++turno, cab = hoja.filas[titulos].celdas, datos = hoja.filas.slice(titulos + 1);
      const [pacientes, tutores] = await Promise.all([h.db.filas('pacientes'), h.db.filas('tutores')]);
      if (mio !== turno) return;
      const cupo = Math.max(0, h.tope - pacientes.length), ancho = Math.max(...hoja.filas.map(f => f.celdas.length));
      const falta = mapa.nombre == null || mapa.tutor == null, muchas = datos.length > MAXIMO;
      res = falta || muchas ? null : analizar(datos, mapa, { pacientes, tutores, cupo, desde1904: hoja.desde1904 });
      const columnas = [...Array(ancho).keys()].filter(i => cab[i] || datos.some(f => f.celdas[i])), sobran = columnas.filter(i => !Object.values(mapa).includes(i));
      const nombreCol = i => cab[i] || `Columna ${i + 1}`;
      const n = res?.listos.length || 0;
      pintar(`<h2>Revisa antes de guardar</h2>
        ${hojas.length > 1 ? `<label>Hoja<select id="imp-hoja">${hojas.map((x, i) => `<option value="${i}"${x === hoja ? ' selected' : ''}>${esc(x.nombre)}</option>`).join('')}</select></label>` : ''}
        ${muchas ? `<p class="aviso-sol">Tiene ${cuantos(datos.length, 'fila', 'filas')}. El máximo por vez es ${MAXIMO.toLocaleString('es-CL')}: divídela en varias planillas.</p>`
          : falta ? '<p class="aviso-sol">Elige qué columna tiene el nombre de la mascota y cuál el nombre del tutor.</p>'
          : `<div class="imp-resumen" role="status"><span><b>${n.toLocaleString('es-CL')}</b> ${n === 1 ? 'lista' : 'listas'} para importar</span><span><b>${res.repetidos.length.toLocaleString('es-CL')}</b> ${res.repetidos.length === 1 ? 'repetida' : 'repetidas'}</span><span><b>${res.errores.length.toLocaleString('es-CL')}</b> con datos faltantes</span></div>
            ${res.fuera ? `<p class="aviso-sol">${esc(h.textoTope)} ${cuantos(res.fuera, 'mascota quedará', 'mascotas quedarán')} fuera.</p>` : ''}
            ${n && mapa.especie == null ? '<p class="aviso-sol">No hay columna de especie: todas quedarán como «Otro». Si la tienes, elígela en Columnas.</p>' : ''}
            ${n ? `<h3>Así quedarán</h3><div class="lista">${res.listos.slice(0, 3).map(({ paciente: p, tutor: t }) => `<div class="item"><span class="crece"><b>${esc(p.nombre)} <span class="sutil">· ${esc([p.especie, p.raza, p.sexo].filter(Boolean).join(' · '))}</span></b>
              <span class="sutil">${esc(['Tutor: ' + t.nombre, t.telefono, t.correo].filter(Boolean).join(' · '))}</span>${p.nacimiento ? `<span class="sutil">Nació el ${esc(p.nacimiento.split('-').reverse().join('-'))}</span>` : ''}${p.alergias ? `<span><span class="chip cancelada">Alergias</span> ${esc(p.alergias)}</span>` : ''}</span></div>`).join('')}</div>` : ''}
            ${lista(`Para revisar (${res.avisos.length})`, res.avisos)}${lista(`Repetidas, no se importarán (${res.repetidos.length})`, res.repetidos)}${lista(`Con datos faltantes, no se importarán (${res.errores.length})`, res.errores, !n)}`}
        <details id="imp-cols"${falta || foco ? ' open' : ''}><summary><b>Columnas</b> <span class="sutil">· títulos en la fila ${hoja.filas[titulos].n}</span></summary>
          <p class="sutil">${sobran.length ? `No se importarán: ${esc(sobran.map(nombreCol).join(', '))}.` : 'Se usarán todas las columnas.'}</p>
          <div class="grid-2">${Object.entries(CAMPOS).map(([k, [nombre]]) => `<label>${nombre}${k === 'nombre' || k === 'tutor' ? ' (obligatorio)' : ''}<select data-campo="${k}"><option value="">No importar</option>${columnas.map(i => `<option value="${i}"${mapa[k] === i ? ' selected' : ''}>${esc(nombreCol(i))}</option>`).join('')}</select></label>`).join('')}</div></details>
        <p class="sutil">Los tutores quedan sin permiso para recibir ofertas: cada uno debe aceptarlo.</p>
        <div class="acciones"><button type="button" class="btn sec" id="imp-otra">Elegir otra</button><button type="button" class="btn" id="imp-guardar"${n ? '' : ' disabled'}>Importar ${cuantos(n, 'paciente', 'pacientes')}</button></div>`);
      caja.querySelector('#imp-hoja')?.addEventListener('change', e => { elegirHoja(hojas[e.target.value]); revisar(); });
      caja.querySelectorAll('[data-campo]').forEach(s => s.onchange = () => {
        const k = s.dataset.campo, i = s.value === '' ? null : Number(s.value);
        if (i != null) for (const o in mapa) if (mapa[o] === i) delete mapa[o];   // una columna sirve para un solo dato
        if (i == null) delete mapa[k]; else mapa[k] = i;
        revisar(k);
      });
      if (foco) caja.querySelector(`[data-campo="${foco}"]`).focus();
      caja.querySelector('#imp-otra').onclick = () => inicio();
      caja.querySelector('#imp-guardar').onclick = guardar;
    }
    async function guardar() {
      if (ocupado) return; ocupado = true; caja.querySelector('#imp-guardar').disabled = true;
      try {
        await h.db.importar(res.tutores, res.pacientes); ocupado = false;
        pintar(`<h2>${res.pacientes.length === 1 ? 'Se importó 1 paciente' : `Se importaron ${res.pacientes.length.toLocaleString('es-CL')} pacientes`}</h2><p>Con ${cuantos(res.tutores.length, 'tutor nuevo', 'tutores nuevos')}. Ya puedes buscarlos en Pacientes${h.db.demo ? '' : '. Se suben a la nube en segundo plano: no cierres la app hasta que diga «Al día»'}.</p>
          <p class="sutil">Si algo no quedó bien, puedes deshacerlo desde esta misma ventana. Las fichas que ya tengan atenciones se conservan.</p><div class="acciones"><button type="button" class="btn" data-cerrar>Ver pacientes</button></div>`);
        d.addEventListener('close', () => h.alTerminar(), { once: true });
      } catch (e) { console.error(e); ocupado = false; h.avisar('No se pudo importar: ' + (e.message || e), true); await revisar(); }
    }
    function deshacer(u) {
      pintar(`<h2>¿Deshacer la importación?</h2><p>Se eliminarán de la clínica los ${cuantos(u.pacientes.length, 'paciente importado', 'pacientes importados')} y sus tutores, con los cambios que hayas hecho en esas fichas.</p>
        <p>Se conservan las fichas que ya tengan citas, consultas, vacunas, cobros u otros registros.</p><div class="acciones"><button type="button" class="btn sec" id="imp-volver">Volver</button><button type="button" class="btn peligro" id="imp-si">Deshacer importación</button></div>`);
      caja.querySelector('#imp-volver').onclick = () => inicio();
      caja.querySelector('#imp-si').onclick = async e => {
        if (ocupado) return; ocupado = true; e.target.disabled = true; e.target.textContent = 'Deshaciendo…';
        try { const r = await h.db.deshacerImportacion(); h.avisar(`Se eliminaron ${cuantos(r.quitados, 'paciente', 'pacientes')}${r.conservados ? ` y se conservaron ${r.conservados} con registros` : ''}`); ocupado = false; d.close(); h.alTerminar(); }
        catch (x) { console.error(x); ocupado = false; await inicio('No se pudo deshacer: ' + (x.message || x)); }
      };
    }
    inicio();
  });
}
