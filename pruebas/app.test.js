// Cosas que deben calzar entre archivos distintos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { APP, copiaModulos } from './modulos.js';
const leer = f => readFileSync(APP + f, 'utf8');

test('la app instalada guarda todos los módulos que necesita para abrir sin señal', () => {
  const lista = new Set([...leer('sw.js').match(/ARCHIVOS = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]));
  for (const f of lista) assert.ok(f === './' || existsSync(APP + f), 'no existe ' + f);
  for (const f of readdirSync(APP).filter(f => f.endsWith('.js') && f !== 'sw.js'))
    for (const m of leer(f).matchAll(/(?:from|import\()\s*'\.\/([^']+)'/g)) assert.ok(lista.has(m[1]), `${f} usa ${m[1]} y no está en sw.js`);
});

test('los precios de planes.js y de la función pagos son iguales', async () => {
  const { PRECIO, PRECIO_MES } = await import(copiaModulos() + '/planes.js');
  const servidor = new Function('return {' + leer('supabase/functions/pagos/index.ts').match(/PRECIO_MES[^=]*= \{([\s\S]*?)\n\};/)[1] + '}')();
  assert.deepEqual(servidor, PRECIO_MES);
  for (const p in PRECIO_MES) assert.equal(PRECIO_MES[p][1], PRECIO[p]);
});

test('los planes cobran el precio publicado con IVA incluido, igual en la app y en la función pagos', async () => {
  const { PRECIO_MES, aPagar, fijarDescuento } = await import(copiaModulos() + '/planes.js');
  assert.deepEqual(Object.values(PRECIO_MES).map(x => x[1]), [17000, 25000, 31600]);
  const ts = leer('supabase/functions/pagos/index.ts'), cuerpo = ts.match(/function precioDe\([^)]*\) \{([\s\S]*?)\n\}/)[1];
  const neto = ts.match(/const netoDe = \(total: number\) => (.*);/)[1];
  const servidor = new Function('precio', 'meses', 'conDescuento', `const netoDe = total => ${neto};${cuerpo}`);
  try {
    for (const quedan of [0, 1, 2, 3]) {
      fijarDescuento(quedan);
      for (const plan in PRECIO_MES) for (const meses of [1, 3, 6, 12]) {
        const precio = PRECIO_MES[plan][meses], a = aPagar(plan, meses), s = servidor(precio, meses, quedan);
        assert.deepEqual([a.neto, a.total, a.siempre, a.cobros], [s.neto, s.total, s.siempre, s.cobros]);
        assert.equal(a.siempre, precio * meses);
        assert.equal(a.total, precio * meses - precio * Math.min(quedan, meses) / 10);
        assert.ok(Math.abs((a.total - a.neto) - a.neto * 0.19) < 1, 'el IVA no corresponde al 19% del neto');
      }
    }
  } finally { fijarDescuento(0); }
});

test('Caja: dos personas en la misma cuenta no se borran lo anotado', async () => {
  const { juntar } = await import(copiaModulos() + '/cuentas.js');
  const item = (id, precio) => ({ id, cantidad: 1, precio }), base = { id: 'c', items: [item('a', 1000)], pagos: [], estado: 'abierta' };
  const nube = { ...base, items: [item('a', 1000), item('b', 500)] };
  const { cuenta, cruce } = juntar(nube, { ...base, pagos: [{ id: 'p', monto: 1000 }] }, base);
  assert.deepEqual([cuenta.items.length, cuenta.pagos.length, cuenta.total, cuenta.pagado, cuenta.estado], [2, 1, 1500, 1000, 'abierta']);
  assert.equal(cruce.items[0].id, 'b');
});
