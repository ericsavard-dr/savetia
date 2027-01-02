// Cuentas de Caja cuando dos personas trabajan en la misma a la vez.
// Una cuenta guarda sus ítems y pagos en una sola fila. Para que un equipo no borre lo que anotó otro, no se sube
// la fila completa: se compara con la versión que la persona tenía a la vista (base) y se aplica solo lo que ella cambió.

export const totalItem = i => Math.round((Number(i.cantidad) || 0) * (Number(i.precio) || 0) * (1 - (Number(i.descuento) || 0) / 100));
export const totalItems = items => (items || []).reduce((s, i) => s + totalItem(i), 0);

// La base de datos puede devolver las propiedades en otro orden, así que se comparan ordenadas.
const orden = x => Array.isArray(x) ? x.map(orden) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, orden(x[k])])) : x ?? null;
export const igual = (a, b) => JSON.stringify(orden(a)) === JSON.stringify(orden(b));
const porId = l => new Map((l || []).map(x => [x.id, x]));

// Total, pagado y estado salen siempre de los ítems y pagos.
export function recalcular(c) {
  c.total = totalItems(c.items);
  c.pagado = (c.pagos || []).reduce((s, p) => s + (Number(p.monto) || 0), 0);
  if (c.estado !== 'anulada') c.estado = c.total > 0 && c.pagado >= c.total ? 'cerrada' : 'abierta';
  return c;
}

// Junta una lista (ítems o pagos). `mia` es undefined si la persona no tocó esa lista.
function juntarLista(actual, base, mia) {
  const S = porId(actual), B = porId(base), M = mia ? porId(mia) : B;
  const res = [], choques = [];
  for (const [id, s] of S) {
    const b = B.get(id), m = M.get(id);
    if (b && !m) continue;                                   // la quitó esta persona
    if (!m || igual(m, b)) { res.push(s); continue; }        // no la tocó
    const x = { ...s };
    let choca = false;
    for (const k of Object.keys(m)) {
      if (igual(m[k], b?.[k]) || igual(m[k], s[k])) continue;
      if (igual(s[k], b?.[k])) x[k] = m[k]; else choca = true;  // si ambas cambiaron lo mismo, queda lo primero que se guardó
    }
    if (choca) choques.push(m);
    res.push(x);
  }
  const mias = [];
  for (const [id, m] of M) if (!S.has(id)) {
    if (!B.has(id)) { res.push(m); mias.push(id); }          // agregada por esta persona
    else if (!igual(m, B.get(id))) choques.push(m);          // la cambió, pero otra persona ya la había quitado
  }
  return { lista: res, choques, mias: new Set(mias),
    nuevas: [...S.values()].filter(x => !B.has(x.id) && !M.has(x.id)),
    quitadas: [...B.values()].filter(x => !S.has(x.id) && M.has(x.id)) };
}

// Aplica sobre `actual` lo que cambió entre `base` y `fila`. Devuelve la cuenta junta y, si otra persona la cambió, el detalle.
export function juntar(actual, fila, base) {
  base = base || {};
  const c = { ...actual };
  for (const k of Object.keys(fila)) {
    if (['id', 'items', 'pagos', 'total', 'pagado', 'estado', 'creado', 'actualizado'].includes(k)) continue;
    if (k in base ? !igual(fila[k], base[k]) : actual[k] == null) c[k] = fila[k];
  }
  const it = juntarLista(actual.items, base.items, fila.items), pg = juntarLista(actual.pagos, base.pagos, fila.pagos);
  const yoAnulo = fila.estado === 'anulada' && base.estado !== 'anulada';
  const otroAnulo = actual.estado === 'anulada' && base.estado !== 'anulada' && !yoAnulo;
  if (yoAnulo) c.estado = 'anulada';
  c.items = it.lista;
  // Un pago que quedó en una cuenta anulada por otra persona se marca, para que alguien lo resuelva en Caja.
  const nuevos = new Set(pg.nuevas.map(p => p.id));
  c.pagos = pg.lista.map(p => !('revisar' in p) && ((yoAnulo && nuevos.has(p.id)) || (actual.estado === 'anulada' && pg.mias.has(p.id))) ? { ...p, revisar: true } : p);
  recalcular(c);
  const hay = it.nuevas.length || it.quitadas.length || pg.nuevas.length || pg.quitadas.length || pg.choques.length || otroAnulo;
  return { cuenta: c, cruce: hay ? { cuenta_id: c.id, items: it.nuevas, itemsQuitados: it.quitadas, pagos: pg.nuevas, pagosQuitados: pg.quitadas,
    choques: pg.choques, anulada: otroAnulo, yoAnulo, misPagosEnAnulada: otroAnulo && pg.mias.size > 0, deMas: c.estado !== 'anulada' && c.pagado > c.total && (pg.nuevas.length || it.quitadas.length) ? c.pagado - c.total : 0 } : null };
}

// El error de Supabase no trae el código de la respuesta: se agrega para saber si conviene reintentar.
export const falla = ({ error, status }) => Object.assign(error, { status });

// Sube un cambio de una cuenta. Si otra persona guarda justo entre leer y escribir, se vuelve a juntar con lo nuevo.
export async function subirCuenta(sb, { id, op, fila, base }) {
  const { actualizado, ...mia } = fila;
  for (let i = 0; i < 6; i++) {
    const leida = await sb.from('cuentas').select('*').eq('id', id).maybeSingle(), nube = leida.data;
    if (leida.error) throw falla(leida);
    if (!nube) {
      if (op !== 'crear') throw new Error('Esta cuenta ya no está en la nube');
      const r = await sb.from('cuentas').insert(mia).select().maybeSingle();
      if (r.error?.code === '23505') continue;
      if (r.error) throw falla(r);
      return { fila: r.data, cruce: null };
    }
    const { cuenta, cruce } = juntar(nube, mia, base);
    const cambios = Object.fromEntries(Object.entries(cuenta).filter(([k, v]) => !['id', 'creado', 'actualizado'].includes(k) && !igual(v, nube[k])));
    if (!Object.keys(cambios).length) return { fila: nube, cruce };
    let q = sb.from('cuentas').update(cambios).eq('id', id);
    if (nube.actualizado) q = q.eq('actualizado', nube.actualizado);
    const r = await q.select().maybeSingle();
    if (r.error) throw falla(r);
    if (r.data) return { fila: r.data, cruce };
  }
  throw new Error('No se pudo guardar la cuenta. Reintenta en un momento');
}
