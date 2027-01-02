// Trabajo sin señal y sincronización (local.js) contra una nube falsa: nada de lo que escribe la clínica se puede perder en silencio.
import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { copiaModulos } from './modulos.js';

const red = { onLine: true };
Object.defineProperty(globalThis, 'navigator', { value: red, configurable: true });
globalThis.window = new EventTarget();
globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
console.error = console.warn = () => {};
const { crearLocal } = await import(copiaModulos() + '/local.js');

const YO = 'u1';
let n = 0;
// Imita lo que local.js usa de Supabase. `antes(op)` puede responder en lugar de la nube.
function nube() {
  const t = {}, s = { t, sesion: true, antes: null, paginas: 0 };
  const tabla = x => (t[x] ??= new Map());
  const marca = () => new Date(Date.UTC(2027, 0, 1) + ++n * 1000).toISOString();
  s.poner = (x, f) => tabla(x).set(f.id, { actualizado: marca(), ...f });
  s.sb = {
    auth: { getSession: async () => ({ data: { session: s.sesion ? { user: { id: YO } } : null } }) },
    functions: { invoke: async () => ({ data: { ok: true, para: ['a@b.cl'] } }) },
    from(x) {
      const q = { op: 'leer', filtros: [], orden: [], x };
      const correr = async () => {
        const r = s.antes?.(q); if (r) return r;
        const filas = [...tabla(x).values()].filter(f => q.filtros.every(g => g(f)));
        if (q.op === 'leer') {
          s.paginas++;
          filas.sort((a, b) => { for (const k of q.orden) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1; return 0; });
          return { data: filas.slice(0, q.tope ?? 1000), error: null, status: 200 };
        }
        if (!s.sesion) return { data: [], error: null, status: 200 };   // sin sesión, RLS no muestra ninguna fila
        if (q.op === 'borrar') { filas.forEach(f => tabla(x).delete(f.id)); return { data: filas, error: null, status: 200 }; }
        if (q.op === 'actualizar') return { data: filas.map(f => { const y = { ...f, ...q.fila, actualizado: marca() }; tabla(x).set(y.id, y); return y; }), error: null, status: 200 };
        if (q.op === 'insert' && tabla(x).has(q.fila.id)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' }, status: 409 };
        const y = { ...q.fila, actualizado: marca() }; if (x === 'documentos') y.folio = tabla(x).size + 1;
        tabla(x).set(y.id, y); return { data: [y], error: null, status: 201 };
      };
      const api = {
        select: () => api, order: k => (q.orden.push(k), api), limit: k => (q.tope = k, api),
        eq: (k, v) => (q.filtros.push(f => f[k] === v), api), gt: (k, v) => (q.filtros.push(f => f[k] > v), api),
        or: e => { const m = e.match(/^actualizado\.gt\."(.+)",and\(actualizado\.eq\."\1",id\.gt\."(.+)"\)$/); assert.ok(m, 'filtro: ' + e);
          q.filtros.push(f => f.actualizado > m[1] || (f.actualizado === m[1] && f.id > m[2])); return api; },
        insert: f => (q.op = 'insert', q.fila = f, api), upsert: f => (q.op = 'upsert', q.fila = f, api),
        update: f => (q.op = 'actualizar', q.fila = f, api), delete: () => (q.op = 'borrar', api),
        maybeSingle: async () => { const r = await correr(); return { ...r, data: r.data?.[0] ?? null }; },
        then: (a, b) => correr().then(a, b)
      };
      return api;
    }
  };
  s.poner('perfiles', { id: YO, clinica_id: 'c1', nombre: 'Ana' }); s.poner('clinicas', { id: 'c1', nombre: 'Los Andes' });
  return s;
}
async function equipo(t, s) {
  red.onLine = true;
  const db = await crearLocal(s.sb, YO + '-' + ++n, { generarPDFBase64: async () => 'x' });
  t.after(() => db.cerrar());
  assert.equal(await db.sincronizar(), true);
  return db;
}
const sinSenal = async f => { red.onLine = false; try { return await f(); } finally { red.onLine = true; } };

test('lo escrito sin señal se sube al volver', async t => {
  const s = nube(), db = await equipo(t, s);
  const p = await sinSenal(() => db.guardarPaciente({ nombre: 'Luna' }));
  assert.equal(await db.pendientes(), 1);
  await db.sincronizar();
  assert.equal(s.t.pacientes.get(p.id).nombre, 'Luna');
  assert.equal(await db.pendientes(), 0);
});

test('con la sesión vencida los cambios esperan, no se pierden', async t => {
  const s = nube(); s.poner('pacientes', { id: 'p1', nombre: 'Luna' });
  const db = await equipo(t, s);
  await sinSenal(() => db.guardarPaciente({ id: 'p1', nombre: 'Lunita' }));
  s.sesion = false; await db.sincronizar();
  assert.equal(await db.pendientes(), 1);
  s.sesion = true; await db.sincronizar();
  assert.equal(s.t.pacientes.get('p1').nombre, 'Lunita');
});

test('editar algo que ya no está en la nube se avisa', async t => {
  const s = nube(); s.poner('pacientes', { id: 'p1', nombre: 'Luna' });
  const db = await equipo(t, s);
  s.t.pacientes.delete('p1');
  await sinSenal(() => db.guardarPaciente({ id: 'p1', nombre: 'Lunita' }));
  await db.sincronizar();
  assert.equal((await db.estado()).errores.length, 1);
});

test('si el servidor está caído se reintenta, no se rechaza', async t => {
  const s = nube(), db = await equipo(t, s);
  await sinSenal(() => db.guardarPaciente({ nombre: 'Luna' }));
  s.antes = q => q.op === 'upsert' ? { data: null, error: { message: 'Service Unavailable' }, status: 503 } : null;
  await db.sincronizar();
  const e = await db.estado();
  assert.deepEqual([e.pendientes, e.errores.length], [1, 0]);
  s.antes = null; await db.sincronizar();
  assert.equal(s.t.pacientes.size, 1);
});

test('una receta que sí llegó, pero cuya respuesta se perdió, no queda como rechazada', async t => {
  const s = nube(), db = await equipo(t, s);
  const d = await sinSenal(() => db.crearDocumento({ paciente_id: 'p1', tipo: 'receta' }));
  let cortar = true;
  s.antes = q => { if (q.op === 'insert' && cortar) { cortar = false; s.poner('documentos', { ...q.fila, folio: 7 }); return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }; } };
  await db.sincronizar(); await db.sincronizar();
  const e = await db.estado();
  assert.deepEqual([e.pendientes, e.errores.length], [0, 0]);
  assert.equal((await db.documentos('p1')).find(x => x.id === d.id).folio, 7);
});

test('más de 500 filas con la misma fecha bajan completas', async t => {
  const s = nube(), fecha = new Date(Date.UTC(2027, 0, 1)).toISOString();
  for (let i = 0; i < 1201; i++) s.poner('vacunas', { id: 'v' + String(i).padStart(5, '0'), actualizado: fecha });
  const db = await equipo(t, s);
  assert.equal((await db.filas('vacunas')).length, 1201);
});

test('un cambio más nuevo que espera en la cola no se pisa con la respuesta del anterior', async t => {
  const s = nube(); s.poner('pacientes', { id: 'p1', nombre: 'Luna', color: 'negro' });
  const db = await equipo(t, s);
  await sinSenal(async () => { await db.guardarPaciente({ id: 'p1', nombre: 'A' }); await db.guardarPaciente({ id: 'p1', nombre: 'B' }); });
  let k = 0; s.antes = q => q.op === 'actualizar' && ++k === 2 ? { data: null, error: { message: 'Failed to fetch' }, status: 0 } : null;
  await db.sincronizar();
  assert.equal((await db.paciente('p1')).nombre, 'B');
});

test('al cerrar, el equipo deja de sincronizar', async () => {
  const s = nube(), db = await crearLocal(s.sb, 'cerrar', {});
  await db.sincronizar(); db.cerrar();
  const antes = s.paginas; window.dispatchEvent(new Event('online')); await new Promise(r => setTimeout(r, 20));
  assert.equal(s.paginas, antes);
});
