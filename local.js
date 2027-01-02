// Trabajo sin internet: cada equipo guarda una copia de los datos de su clínica (IndexedDB).
// Lo que se cambia sin señal queda en una cola y se sube al volver la conexión; luego se bajan los cambios del resto del equipo.
// Si dos personas cambian lo mismo sin conexión, queda el último cambio que llega. Las cuentas de Caja no: se juntan (cuentas.js).

import { juntar, subirCuenta, falla } from './cuentas.js';
import { llano } from './texto.js';

const TABLAS = ['clinicas', 'perfiles', 'invitaciones', 'tutores', 'pacientes', 'consultas', 'vacunas', 'citas', 'documentos', 'bloqueos',
  'productos', 'movimientos', 'cuentas', 'cierres_caja', 'hospitalizaciones', 'cirugias', 'examenes', 'presupuestos', 'peluqueria', 'solicitudes', 'campanas', 'proveedores', 'compras', 'turnos'];
const OPCIONALES = new Set(['bloqueos', 'productos', 'movimientos', 'cuentas', 'cierres_caja', 'hospitalizaciones', 'cirugias', 'examenes', 'presupuestos', 'peluqueria', 'solicitudes', 'campanas', 'proveedores', 'compras', 'turnos']);              // tablas agregadas después: si faltan en la base, se omiten
const SOLO_ACTUALIZAR = new Set(['clinicas', 'perfiles']);   // filas que solo se editan, nunca se crean desde la app
const uuid = () => crypto.randomUUID();
const copia = x => (x == null ? x : JSON.parse(JSON.stringify(x)));
const limpiarBusqueda = q => llano(String(q || '').replace(/[,()*%\\]/g, ' ').trim());
const contiene = (a, q) => llano(a).includes(q);
const LOTE = 200;   // filas de una importación que se suben juntas
// Sin señal, servidor caído o sesión por renovar: el cambio espera en la cola y se reintenta.
const PASAJEROS = new Set([401, 408, 429, 502, 503, 504]);
const esErrorDeRed = e => !navigator.onLine || PASAJEROS.has(e?.status) || /fetch|network|Failed|Load failed|timeout/i.test(String(e?.message || e));

function abrir(nombre) {
  return new Promise((ok, mal) => {
    const r = indexedDB.open(nombre, 6);
    r.onupgradeneeded = () => {
      const d = r.result;
      TABLAS.forEach(t => { if (!d.objectStoreNames.contains(t)) d.createObjectStore(t, { keyPath: 'id' }); });
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
      if (!d.objectStoreNames.contains('cola')) d.createObjectStore('cola', { keyPath: 'n', autoIncrement: true });
    };
    r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
  });
}
const prom = req => new Promise((ok, mal) => { req.onsuccess = () => ok(req.result); req.onerror = () => mal(req.error); });

export async function crearLocal(sb, usuarioId, { generarPDFBase64, permitido } = {}) {
  const idb = await abrir('app-vet-' + usuarioId);
  const tx = (stores, modo = 'readonly') => idb.transaction(stores, modo);
  const todos = t => prom(tx(t).objectStore(t).getAll());
  const uno = (t, id) => prom(tx(t).objectStore(t).get(id));
  const poner = (t, filas) => new Promise((ok, mal) => {
    const x = tx(t, 'readwrite'); filas.forEach(f => x.objectStore(t).put(f)); x.oncomplete = ok; x.onerror = () => mal(x.error);
  });
  // El dato y su lugar en la cola se guardan juntos: si la app se cierra justo ahí, quedan los dos o ninguno.
  const ponerYEncolar = (t, fila, op) => new Promise((ok, mal) => {
    const x = tx([t, 'cola'], 'readwrite');
    if (fila) x.objectStore(t).put(fila); else x.objectStore(t).delete(op.id);
    x.objectStore('cola').add(op); x.oncomplete = ok; x.onerror = x.onabort = () => mal(x.error);
  });
  const quitar = (t, id) => prom(tx(t, 'readwrite').objectStore(t).delete(id));
  const meta = { get: k => prom(tx('meta').objectStore('meta').get(k)), set: (k, v) => prom(tx('meta', 'readwrite').objectStore('meta').put(v, k)) };
  const cola = { todas: () => todos('cola'), agregar: op => prom(tx('cola', 'readwrite').objectStore('cola').add(op)), quitar: n => prom(tx('cola', 'readwrite').objectStore('cola').delete(n)) };

  const oyentes = new Set();
  let sincronizando = null, ultimo = await meta.get('ultima_sync'), errores = (await meta.get('errores')) || [];
  const avisarEstado = async () => { const e = await estado(); oyentes.forEach(f => f(e)); };
  async function estado() { return { enLinea: navigator.onLine, pendientes: (await cola.todas()).length, ultima: ultimo, sincronizando: !!sincronizando, errores }; }

  // Fila tal como va a la base: sin datos unidos que agrega la app.
  const sinUniones = f => { const { tutor, paciente, ...resto } = f; return resto; };

  async function guardar(tabla, fila) {
    fila = copia(fila);
    const previa = fila.id ? await uno(tabla, fila.id) : null;
    const nueva = previa ? { ...previa, ...fila } : { id: fila.id || uuid(), creado: new Date().toISOString(), ...fila };
    nueva.actualizado = new Date().toISOString();
    await ponerYEncolar(tabla, sinUniones(nueva), { op: previa ? 'actualizar' : 'crear', tabla, id: nueva.id, fila: previa ? sinUniones(fila) : sinUniones(nueva) });
    pronto();
    return copia(nueva);
  }

  // Cuentas de Caja: `base` es la versión que la persona tenía a la vista. Se guarda solo lo que cambió, para no borrar lo de otra persona.
  async function guardarCuenta(fila, base) {
    fila = sinUniones(copia(fila)); base = base ? copia(base) : null;
    const previa = fila.id ? await uno('cuentas', fila.id) : null;
    let nueva = { creado: new Date().toISOString(), ...fila, id: fila.id || uuid() };
    if (previa) { const r = juntar(previa, fila, base); nueva = r.cuenta; await anotarCruce(r.cruce); }
    nueva.actualizado = new Date().toISOString();
    await ponerYEncolar('cuentas', nueva, { op: previa ? 'actualizar' : 'crear', tabla: 'cuentas', id: nueva.id, fila: previa ? fila : nueva, base });
    pronto();
    return copia(nueva);
  }
  // Guarda lo que otra persona cambió en la misma cuenta, para avisarlo una sola vez. El aviso sigue ahí hasta que se lee.
  async function anotarCruce(x) {
    if (!x) return;
    const vistos = new Set((await meta.get('cruces_vistos')) || []);
    const nuevo = (l, k) => l.filter(y => !vistos.has(k + y.id));
    x = { ...x, en: new Date().toISOString(), items: nuevo(x.items, 'i'), itemsQuitados: nuevo(x.itemsQuitados, 'iq'), pagos: nuevo(x.pagos, 'p').filter(p => p.por !== usuarioId || x.deMas),
      pagosQuitados: nuevo(x.pagosQuitados, 'pq'), choques: nuevo(x.choques, 'c'), anulada: x.anulada && !vistos.has('a' + x.cuenta_id) };
    if (!x.items.length && !x.itemsQuitados.length && !x.pagos.length && !x.pagosQuitados.length && !x.choques.length && !x.anulada) return;
    for (const [l, k] of [[x.items, 'i'], [x.itemsQuitados, 'iq'], [x.pagos, 'p'], [x.pagosQuitados, 'pq'], [x.choques, 'c']]) l.forEach(y => vistos.add(k + y.id));
    if (x.anulada) vistos.add('a' + x.cuenta_id);
    await meta.set('cruces_vistos', [...vistos].slice(-1000));
    await meta.set('cruces', [...((await meta.get('cruces')) || []), x]);
    oyentes.forEach(f => f({ cruce: true }));
  }

  // ---------- Sincronización ----------
  // Una importación puede traer cientos de fichas: las seguidas de la misma tabla se suben juntas. Devuelve las que quedaron arriba.
  async function subirLote(ops) {
    const { tabla } = ops[0];
    const r = await sb.from(tabla).upsert(ops.map(o => { const { actualizado, ...fila } = o.fila; return fila; })).select();
    if (r.error) { const e = falla(r); if (esErrorDeRed(e)) throw e; console.warn('Lote rechazado, se sube de a una:', e.message || e); return []; }
    const arriba = new Map((r.data || []).map(f => [f.id, f])), listas = ops.filter(o => arriba.has(o.id)), ns = new Set(listas.map(o => o.n)), luego = new Map();
    for (const o of await cola.todas()) if (o.tabla === tabla && !ns.has(o.n)) luego.set(o.id, [...(luego.get(o.id) || []), o]);
    await poner(tabla, listas.filter(o => !luego.get(o.id)?.some(x => x.op === 'borrar')).map(o => Object.assign({}, arriba.get(o.id), ...(luego.get(o.id) || []).map(x => x.fila))));
    await new Promise((ok, mal) => { const x = tx('cola', 'readwrite'); ns.forEach(n => x.objectStore('cola').delete(n)); x.oncomplete = ok; x.onerror = () => mal(x.error); });
    return listas;
  }
  async function subir() {
    const ops = await cola.todas(), hechas = new Set(), probadas = new Set();
    for (const [i, op] of ops.entries()) {
      if (hechas.has(op.n)) continue;
      if (op.lote && op.op === 'crear' && !probadas.has(op.n)) {
        const juntas = []; for (let k = i; k < ops.length && juntas.length < LOTE && ops[k].lote === op.lote && ops[k].tabla === op.tabla && ops[k].op === 'crear'; k++) juntas.push(ops[k]);
        juntas.forEach(o => probadas.add(o.n));              // si el lote se rechaza, cada fila se intenta sola para saber cuál falla
        (await subirLote(juntas)).forEach(o => hechas.add(o.n));
        avisarEstado();
        if (hechas.has(op.n)) continue;
      }
      try {
        if (op.op === 'borrar') {
          const r = await sb.from(op.tabla).delete().eq('id', op.id); if (r.error) throw falla(r);
        } else if (op.op === 'enviar') {
          const doc = await uno('documentos', op.id);
          if (!doc) { await cola.quitar(op.n); continue; }
          if (doc.folio == null) continue;                  // espera a que el documento tenga folio en la nube
          const pdf_base64 = await generarPDFBase64(doc);
          const { data, error } = await sb.functions.invoke('correo', { body: { accion: 'documento', documento_id: op.id, pdf_base64, extra: op.extra } });
          if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch (e) { /* sin JSON */ } throw new Error(m); }
          if (!data?.ok) throw new Error(data?.error || 'No se pudo enviar');
          await poner('documentos', [{ ...doc, enviado_a: data.para, enviado_en: new Date().toISOString() }]);
        } else if (op.tabla === 'cuentas') {
          const { fila, cruce } = await subirCuenta(sb, op);
          await anotarCruce(cruce);
          if (fila && !(await cola.todas()).some(o => o.n !== op.n && o.tabla === 'cuentas' && o.id === op.id)) await poner('cuentas', [fila]);   // si queda otro cambio en la cola, no se pisa
        } else {
          const fila = { ...op.fila }; delete fila.actualizado;
          if (op.tabla === 'documentos' && op.op === 'crear') { delete fila.folio; }
          let q;
          if (op.op === 'actualizar' || SOLO_ACTUALIZAR.has(op.tabla)) { const { id, ...resto } = fila; q = sb.from(op.tabla).update(resto).eq('id', op.id); }
          else if (op.tabla === 'documentos') q = sb.from(op.tabla).insert(fila);
          else q = sb.from(op.tabla).upsert(fila);
          let r = await q.select().maybeSingle();
          // La receta ya había llegado, pero la respuesta se perdió con la señal: no es un rechazo.
          if (r.error?.code === '23505' && op.tabla === 'documentos' && op.op === 'crear') {
            const ya = await sb.from('documentos').select('*').eq('id', op.id).maybeSingle();
            if (ya.error) throw falla(ya);
            if (ya.data) r = ya;
          }
          if (r.error) throw falla(r);
          // La base responde "sin error" aunque no haya cambiado ninguna fila.
          if (!r.data) throw new Error('Ya no está en la nube o no tienes permiso para cambiarlo');
          // Si hay cambios más nuevos de la misma fila esperando en la cola, se mantienen a la vista.
          const luego = (await cola.todas()).filter(o => o.n !== op.n && o.tabla === op.tabla && o.id === op.id && o.op !== 'enviar');
          if (!luego.some(o => o.op === 'borrar')) await poner(op.tabla, [Object.assign({}, r.data, ...luego.map(o => o.fila))]);
        }
        await cola.quitar(op.n);
      } catch (e) {
        if (esErrorDeRed(e)) throw e;                        // sin señal: se reintenta más tarde, en orden
        console.error('Cambio rechazado', op, e);
        errores = [...errores, { en: new Date().toISOString(), tabla: op.tabla, mensaje: e.message || String(e), op }];   // se guarda el cambio para poder reintentarlo
        await meta.set('errores', errores);
        await cola.quitar(op.n);                             // la base lo rechazó (permisos o datos inválidos): sale de la cola y queda en la lista de rechazados
      }
    }
  }

  async function bajar() {
    let recibidos = 0;
    const marcas = (await meta.get('marcas')) || {};
    const enEspera = async () => new Set([...await cola.todas(), ...errores.map(x => x.op).filter(Boolean)].map(o => o.tabla + ':' + o.id));   // lo rechazado tampoco se pisa
    for (const t of TABLAS) {
      let tras = null;                                        // última fila de la página anterior
      for (;;) {
        let q = sb.from(t).select('*').order('actualizado').order('id').limit(500);
        // Muchas filas pueden tener la misma fecha (una importación, un cambio masivo): se sigue desde la última, no solo desde su fecha.
        if (tras) q = q.or(`actualizado.gt."${tras.actualizado}",and(actualizado.eq."${tras.actualizado}",id.gt."${tras.id}")`);
        else if (marcas[t]) q = q.gt('actualizado', marcas[t]);
        const { data, error } = await q;
        // Una tabla nueva que la base aún no tiene (falta volver a correr esquema.sql) no detiene la sincronización del resto.
        if (error && OPCIONALES.has(t) && /does not exist|not find|42P01|PGRST205|no table/i.test(`${error.code} ${error.message}`)) break;
        if (error) throw error;
        if (!data.length) break;
        const pendientes = await enEspera();                  // se mira recién ahora, por si se guardó algo mientras bajaba
        await poner(t, data.filter(f => !pendientes.has(t + ':' + f.id))); recibidos += data.length;
        tras = data[data.length - 1]; marcas[t] = tras.actualizado;
        if (data.length < 500) break;
      }
    }
    let qb = sb.from('borrados').select('*').order('id').limit(1000);
    if (marcas.borrados) qb = qb.gt('id', marcas.borrados);
    const { data: borr, error } = await qb; if (error) throw error;
    for (const b of borr || []) { if (TABLAS.includes(b.tabla)) await quitar(b.tabla, b.fila_id); marcas.borrados = b.id; recibidos++; }
    await meta.set('marcas', marcas);
    return recibidos;
  }

  let cerrado = false;
  function sincronizar() {
    if (cerrado) return Promise.resolve(false);
    if (sincronizando) return sincronizando;
    if (!navigator.onLine) { avisarEstado(); return Promise.resolve(false); }
    sincronizando = (async () => {
      avisarEstado();
      let nuevos = 0;
      try {
        // Si la clínica caducó no se sube ni se baja nada: lo pendiente queda guardado en este equipo.
        if (permitido && !(await permitido())) { oyentes.forEach(f => f({ caducada: true })); return false; }
        // Sin una sesión vigente la base no ve ninguna fila: se espera a que se renueve.
        if (!(await sb.auth.getSession()).data.session) throw new Error('sesión por renovar');
        await subir(); nuevos = await bajar(); ultimo = new Date().toISOString(); await meta.set('ultima_sync', ultimo); return true; }
      catch (e) { console.warn('Sincronización pendiente:', e.message || e); return false; }
      finally { sincronizando = null; if (!cerrado) await avisarEstado(); if (nuevos && !cerrado) oyentes.forEach(f => f({ cambio: true })); }
    })();
    return sincronizando;
  }
  let temporizador;
  function pronto() { clearTimeout(temporizador); temporizador = setTimeout(sincronizar, 800); avisarEstado(); }
  const oyente = new AbortController(), hasta = { signal: oyente.signal };
  window.addEventListener('online', () => sincronizar(), hasta);
  window.addEventListener('offline', () => avisarEstado(), hasta);
  const reloj = setInterval(sincronizar, 60000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && sincronizar(), hasta);

  const conTutor = async p => ({ ...p, tutor: p.tutor_id ? (await uno('tutores', p.tutor_id)) || null : null });
  const entre = (x, a, b) => x >= a && x < b;

  return {
    demo: false, local: true,
    tieneDatos: async () => !!(await meta.get('marcas')),
    // Vuelve a bajar todo, aunque ya haya una copia: se usa cuando la cuenta cambia de clínica.
    async bajarTodo() { if (sincronizando) await sincronizando; await meta.set('marcas', null); return sincronizar(); },
    async pendientes() { return (await cola.todas()).length + errores.filter(x => x.op).length; },
    cerrar() { cerrado = true; clearInterval(reloj); clearTimeout(temporizador); oyente.abort(); oyentes.clear(); idb.close(); },
    sincronizar, estado, alCambiar: f => { oyentes.add(f); return () => oyentes.delete(f); },
    // Vuelve a poner en la cola los cambios que la base rechazó, en el mismo orden.
    async reintentarErrores() {
      const lista = errores; errores = [];
      for (const { op } of lista) if (op) { const { n, ...resto } = op; await cola.agregar(resto); }
      await meta.set('errores', errores);
      if (sincronizando) await sincronizando;
      return sincronizar();
    },
    // Descarta los rechazados: lo creado se quita de este equipo y lo editado vuelve a la versión de la nube.
    async descartarErrores() {
      const lista = errores, enCola = new Set((await cola.todas()).map(o => o.tabla + ':' + o.id));
      const nube = [];
      for (const { op } of lista) if (op && op.op !== 'crear' && op.op !== 'enviar') {
        const { data, error } = await sb.from(op.tabla).select('*').eq('id', op.id).limit(1);
        if (error) throw error;
        nube.push([op, data?.[0]]);
      }
      for (const { op } of lista) if (op?.op === 'crear' && !enCola.has(op.tabla + ':' + op.id)) await quitar(op.tabla, op.id);
      for (const [op, fila] of nube) if (fila && !enCola.has(op.tabla + ':' + op.id)) await poner(op.tabla, [fila]);
      errores = errores.filter(x => !lista.includes(x)); await meta.set('errores', errores); await avisarEstado();
    },
    async clinica() {
      const yo = await uno('perfiles', usuarioId);
      return copia((await todos('clinicas')).find(c => c.id === yo?.clinica_id) || (await todos('clinicas'))[0]);
    },
    guardarClinica: c => guardar('clinicas', c),
    async citas(desde, hasta) {
      const a = desde.toISOString(), b = hasta.toISOString();
      return (await todos('citas')).filter(c => entre(new Date(c.inicio).toISOString(), a, b)).sort((x, y) => new Date(x.inicio) - new Date(y.inicio));
    },
    async citasDePaciente(pid) { return (await todos('citas')).filter(c => c.paciente_id === pid).sort((x, y) => new Date(y.inicio) - new Date(x.inicio)); },
    guardarCita: c => guardar('citas', c),
    async bloqueos() { return (await todos('bloqueos')).sort((a, b) => a.desde.localeCompare(b.desde)); },
    guardarBloqueo: b => guardar('bloqueos', b),
    async buscarPacientes(q) {
      q = limpiarBusqueda(q);
      const tutores = new Map((await todos('tutores')).map(t => [t.id, t]));
      return (await todos('pacientes')).map(p => ({ ...p, tutor: tutores.get(p.tutor_id) || null }))
        .filter(p => !q || contiene(p.nombre, q) || (p.tutor && ['nombre', 'telefono', 'rut', 'correo'].some(k => contiene(p.tutor[k], q))))
        .sort((a, b) => (b.creado || '').localeCompare(a.creado || '')).slice(0, 100);
    },
    async buscarTutores(q) {
      q = limpiarBusqueda(q); if (!q) return [];
      return (await todos('tutores')).filter(t => ['nombre', 'telefono', 'rut'].some(k => contiene(t[k], q))).slice(0, 10);
    },
    async paciente(id) { const p = await uno('pacientes', id); if (!p) throw new Error('Paciente no encontrado'); return conTutor(p); },
    async pacientesDeTutor(tid) { return (await todos('pacientes')).filter(p => p.tutor_id === tid).sort((a, b) => a.nombre.localeCompare(b.nombre)); },
    guardarPaciente: p => guardar('pacientes', p),
    guardarTutor: t => guardar('tutores', t),
    async consultas(pid) { return (await todos('consultas')).filter(c => c.paciente_id === pid).sort((a, b) => new Date(b.fecha) - new Date(a.fecha)); },
    guardarConsulta: c => guardar('consultas', c),
    async vacunas(pid) { return (await todos('vacunas')).filter(v => v.paciente_id === pid).sort((a, b) => b.fecha.localeCompare(a.fecha)); },
    guardarVacuna: v => guardar('vacunas', v),
    async vacunasPorVencer(desde, hasta) {
      const ps = new Map((await todos('pacientes')).map(p => [p.id, p])), ts = new Map((await todos('tutores')).map(t => [t.id, t]));
      return (await todos('vacunas')).filter(v => v.proxima && v.proxima >= desde && v.proxima <= hasta)
        .map(v => { const p = ps.get(v.paciente_id); return { ...v, paciente: p ? { ...p, tutor: ts.get(p.tutor_id) || null } : null }; })
        .sort((a, b) => a.proxima.localeCompare(b.proxima));
    },
    async perfiles() { return (await todos('perfiles')).sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '')); },
    guardarPerfil: p => guardar('perfiles', p),
    async invitaciones() { return todos('invitaciones'); },
    async invitar(correo, rol) {
      if ((await todos('invitaciones')).some(i => i.correo === correo.toLowerCase())) throw new Error('Ese correo ya está invitado');
      const c = await this.clinica();
      return guardar('invitaciones', { correo: correo.toLowerCase(), rol, clinica_id: c.id });
    },
    async documentos(pid) { return (await todos('documentos')).filter(d => d.paciente_id === pid).sort((a, b) => new Date(b.fecha) - new Date(a.fecha)); },
    async crearDocumento(d) { return guardar('documentos', { ...d, folio: null, fecha: new Date().toISOString(), anulado: false }); },
    async anularDocumento(id, motivo) { return guardar('documentos', { id, anulado: true, anulado_motivo: motivo }); },
    async enviarDocumento(id, pdf, extra) {
      await cola.agregar({ op: 'enviar', tabla: 'documentos', id, extra });
      const doc = await uno('documentos', id);
      const para = [doc?.contenido?.tutor?.correo, ...(extra || [])].filter(Boolean);
      if (navigator.onLine) await sincronizar();
      const enviado = (await cola.todas()).every(o => !(o.op === 'enviar' && o.id === id));
      return { ok: true, para, enCola: !enviado };
    },
    // Elimina un paciente con sus registros (supabase/eliminar-ficha.sql). Se hace en la nube, todo o nada, y luego en este equipo.
    async eliminarFicha(pid, conTutor) {
      if (!navigator.onLine) throw new Error('necesitas internet para eliminar un paciente');
      await sincronizar();
      const p = await uno('pacientes', pid), dep = f => f.paciente_id === pid || (conTutor && p?.tutor_id && f.tutor_id === p.tutor_id);
      const esperando = [...await cola.todas(), ...errores.map(x => x.op).filter(Boolean)];
      if (esperando.some(o => o.id === pid || (conTutor && o.id === p?.tutor_id) || (o.fila && dep(o.fila)))) throw new Error('hay cambios de este paciente sin subir. Inténtalo cuando la app diga «Al día»');
      const { error } = await sb.rpc('eliminar_ficha', { p_paciente: pid, p_con_tutor: !!conTutor });
      if (error) throw new Error(error.code === 'PGRST202' ? 'esta opción todavía no está activada en el servidor' : error.message);
      for (const t of TABLAS) {
        const filas = (await todos(t)).filter(dep);
        if (t === 'cuentas') await poner(t, filas.map(c => ({ ...c, paciente_id: null, tutor_id: null, cliente: 'Ficha eliminada' })));
        else if (t === 'movimientos') await poner(t, filas.map(m => ({ ...m, paciente_id: null })));
        else if (t !== 'pacientes') for (const f of filas) await quitar(t, f.id);
      }
      await quitar('pacientes', pid); if (conTutor && p?.tutor_id) await quitar('tutores', p.tutor_id);
      pronto();
    },
    // Importación desde una planilla (importar.js). Todo entra junto, o nada: fichas, cola y el registro para deshacer.
    async importar(tutores, pacientes) {
      const en = new Date().toISOString(), lote = uuid();
      await new Promise((ok, mal) => {
        const x = tx(['tutores', 'pacientes', 'cola', 'meta'], 'readwrite');
        for (const [tabla, filas] of [['tutores', tutores], ['pacientes', pacientes]]) for (const f of filas) {
          const fila = { ...copia(f), creado: en, actualizado: en };
          x.objectStore(tabla).put(fila); x.objectStore('cola').add({ op: 'crear', tabla, id: fila.id, fila, lote });
        }
        x.objectStore('meta').put({ en, tutores: tutores.map(t => t.id), pacientes: pacientes.map(p => p.id) }, 'importacion');
        x.oncomplete = ok; x.onerror = x.onabort = () => mal(x.error);
      });
      pronto();
    },
    ultimaImportacion: async () => (await meta.get('importacion')) || null,
    // Quita lo importado que nadie ha usado. Lo que no alcanzó a subir se quita de la cola; lo demás se elimina en la nube.
    async deshacerImportacion() {
      const u = await meta.get('importacion'); if (!u) throw new Error('no hay una importación que deshacer');
      if (sincronizando) await sincronizando;
      if (navigator.onLine && !(await sincronizar())) throw new Error('no hay conexión con la nube. Inténtalo cuando la app diga «Al día»');
      const mios = new Set(u.pacientes), suyos = new Set(u.tutores), enUso = new Set();
      for (const t of TABLAS) if (t !== 'pacientes' && t !== 'tutores') for (const f of await todos(t)) { enUso.add(f.paciente_id); enUso.add(f.tutor_id); }
      const ps = await todos('pacientes'), presentes = ps.filter(p => mios.has(p.id)), conUso = p => enUso.has(p.id) || (suyos.has(p.tutor_id) && enUso.has(p.tutor_id));
      const fuera = presentes.filter(p => !conUso(p)), idsFuera = new Set(fuera.map(p => p.id)), quedan = new Set(ps.filter(p => !idsFuera.has(p.id)).map(p => p.tutor_id));
      const tutoresFuera = new Set(u.tutores.filter(t => !quedan.has(t) && !enUso.has(t)));
      // Lo que la nube nunca recibió: sigue en la cola o fue rechazado.
      const sinSubir = new Set([...(await cola.todas()), ...errores.map(x => x.op).filter(Boolean)].filter(o => o.op === 'crear').map(o => o.id));
      const arriba = fuera.filter(p => !sinSubir.has(p.id));
      if (arriba.length && !navigator.onLine) throw new Error('necesitas internet, porque las fichas ya se subieron');
      const limpiar = async (pids, tids) => {
        const ids = new Set([...pids, ...tids]), ops = (await cola.todas()).filter(o => ids.has(o.id));
        await new Promise((ok, mal) => {
          const x = tx(['tutores', 'pacientes', 'cola'], 'readwrite');
          pids.forEach(id => x.objectStore('pacientes').delete(id)); tids.forEach(id => x.objectStore('tutores').delete(id)); ops.forEach(o => x.objectStore('cola').delete(o.n));
          x.oncomplete = ok; x.onerror = x.onabort = () => mal(x.error);
        });
        if (errores.some(x => x.op && ids.has(x.op.id))) { errores = errores.filter(x => !(x.op && ids.has(x.op.id))); await meta.set('errores', errores); }
      };
      // Las mascotas de un mismo tutor van en orden y el tutor sale con la última; los tutores, de a 6 a la vez.
      const grupos = new Map(); arriba.forEach(p => grupos.set(p.tutor_id, [...(grupos.get(p.tutor_id) || []), p.id]));
      const turnos = [...grupos]; let fallo = null;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (turnos.length && !fallo) {
          const [tid, pids] = turnos.shift();
          for (const [i, id] of pids.entries()) {
            const conTutor = i === pids.length - 1 && tutoresFuera.has(tid) && !sinSubir.has(tid);
            const { error } = await sb.rpc('eliminar_ficha', { p_paciente: id, p_con_tutor: conTutor }).then(r => r, e => ({ error: e }));
            if (error && !/ya no existe/.test(error.message)) { fallo ||= new Error(error.code === 'PGRST202' ? 'esta opción todavía no está activada en el servidor' : error.message); return; }
            await limpiar([id], conTutor ? [tid] : []);
          }
        }
      }));
      if (fallo) { await avisarEstado(); throw fallo; }        // lo que falta sigue anotado: se puede volver a intentar
      await limpiar(fuera.filter(p => sinSubir.has(p.id)).map(p => p.id), [...tutoresFuera].filter(t => sinSubir.has(t)));
      await quitar('meta', 'importacion'); pronto();
      return { quitados: fuera.length, conservados: presentes.length - fuera.length };
    },
    async borrar(tabla, id) { await ponerYEncolar(tabla, null, { op: 'borrar', tabla, id }); pronto(); },
    async filas(tabla) { return todos(tabla); },
    guardarFila: (tabla, fila, base) => tabla === 'cuentas' ? guardarCuenta(fila, base) : guardar(tabla, fila),
    // Avisos de cuentas que también cambió otra persona.
    cruces: async () => (await meta.get('cruces')) || [],
    async quitarCruces(vistos) { const ids = new Set(vistos.map(x => x.en + x.cuenta_id)); await meta.set('cruces', ((await meta.get('cruces')) || []).filter(x => !ids.has(x.en + x.cuenta_id))); },
    // La auditoría se lee directo de la nube (necesita internet; solo el administrador la ve).
    async auditoria(desde) {
      const { data, error } = await sb.from('auditoria').select('*').gte('en', desde).order('en', { ascending: false }).limit(2000);
      if (error) throw new Error(navigator.onLine ? error.message : 'Necesitas internet para ver la auditoría');
      return data;
    }
  };
}
