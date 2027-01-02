// Cobro en Caja y boletas simuladas: plata exacta, sin emitir dos veces y sin confundir una simulación con una boleta real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP, copiaModulos } from './modulos.js';
globalThis.window ??= new EventTarget();
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const d = copiaModulos();
const { redondear, enCaja, billetes, armarPago, emisorSimulado, neto, claveEmision } = await import(d + '/cobro.js');
const { crearCobros } = await import(d + '/cobros.js');

test('redondeo del efectivo: 1 a 5 baja, 6 a 9 sube', () => {
  assert.deepEqual([10, 11, 15, 16, 19, 20, 12345, 99996].map(redondear), [10, 10, 10, 20, 20, 20, 12340, 100000]);
});
test('vuelto: descuenta el monto exacto de la cuenta y cuenta en caja lo que entró', () => {
  const { pago, vuelto } = armarPago({ monto: '12345', medio: 'Efectivo', recibido: '20000' }, 12345);
  assert.deepEqual([pago.monto, pago.redondeo, vuelto, enCaja(pago)], [12345, -5, 7660, 12340]);
  assert.equal(armarPago({ monto: '12345', medio: 'Efectivo', recibido: '' }, 12345).vuelto, 0);
  const t = armarPago({ monto: '12345', medio: 'Débito', recibido: '20000', operacion: ' 77 ' }, 12345);
  assert.deepEqual([t.pago, t.vuelto], [{ monto: 12345, medio: 'Débito', operacion: '77' }, 0]);
  assert.equal(enCaja({ monto: 100, medio: 'Efectivo' }), 100);   // pagos anteriores, sin redondeo
});
test('no acepta montos imposibles ni efectivo que no alcanza', () => {
  for (const [monto, recibido] of [['', ''], ['0', ''], ['-5', ''], ['10.5', ''], ['10001', ''], ['10000', '9990'], ['10000', '-1']])
    assert.ok(armarPago({ monto, medio: 'Efectivo', recibido }, 10000).error, `${monto}/${recibido}`);
});
test('billetes sugeridos siempre alcanzan', () => {
  assert.deepEqual(billetes(12340), [12340, 13000, 14000, 15000, 20000]); assert.deepEqual(billetes(20000), [20000]); assert.deepEqual(billetes(0), []);
  for (const n of [10, 990, 45670, 130000]) assert.ok(billetes(n).every(b => b >= n));
});
test('el emisor simulado marca todo como simulado, no repite y rechaza lo que no corresponde', () => {
  const g = { folios: {}, emitidas: {} }, emitir = emisorSimulado(g, '2027-01-02'), pedido = { clave: 'c:1', docs: [{ tipo: 'boleta', monto: 11900 }] };
  const [a] = emitir(pedido), [b] = emitir(pedido), [c] = emitir({ ...pedido, clave: 'c:2' });
  assert.equal(a.folio, b.folio); assert.notEqual(a.folio, c.folio); assert.equal(a.simulada, true); assert.equal(neto(a), 10000);
  for (const tipo of ['honorarios', 'factura']) assert.throws(() => emitir({ clave: tipo, docs: [{ tipo, monto: 1 }] }));
  assert.equal(claveEmision({ id: 'x' }, [{ id: 'b' }, { id: 'a' }]), claveEmision({ id: 'x' }, [{ id: 'a' }, { id: 'b' }]));
});

const hoy = new Date().toISOString();
function armar(cobros, pagos, { items = [{ id: 'i', nombre: 'Consulta', cantidad: 1, precio: 10000 }], simulado = true } = {}) {
  let cuenta = { id: 'c', estado: 'cerrada', items, pagos, total: 10000 }; const pedidos = [], avisos = [], g = { folios: {}, emitidas: {} };
  const db = { filas: async t => structuredClone(t === 'cuentas' ? [cuenta] : [{ id: 'p', tipo: 'Alimento' }]), guardarFila: async (_, f) => { cuenta = { ...cuenta, ...f }; } };
  if (simulado) db.emitirBoleta = async p => { pedidos.push(p); return emisorSimulado(g, '2027-01-02')(p); };
  const h = { db, clinica: { cobros }, avisar: m => avisos.push(m), fechaISO: f => f.toISOString().slice(0, 10) };
  return { c: crearCobros(h), cuenta: () => cuenta, pedidos, avisos, db };
}
test('emite una sola boleta por los pagos pendientes, aunque se toque dos veces', async () => {
  const x = armar({ regimen: 'empresa' }, [{ id: '1', fecha: hoy, monto: 4000, medio: 'Efectivo' }, { id: '2', fecha: hoy, monto: 6000, medio: 'Débito' }]);
  await Promise.all([x.c.emitir(x.cuenta()), x.c.emitir(x.cuenta())]); await x.c.emitir(x.cuenta());
  assert.equal(x.pedidos.length, 1); assert.deepEqual(x.pedidos[0].docs, [{ tipo: 'boleta', monto: 10000 }]);
  assert.ok(x.cuenta().pagos.every(p => p.docs[0].simulada)); assert.equal(x.c.porEmitir(x.cuenta()), 0); assert.match(x.c.resumenDocs(x.cuenta())[0], /simulada/);
});
test('si el voucher vale como boleta, el pago con tarjeta no se emite otra vez', async () => {
  const x = armar({ regimen: 'empresa', tarjeta: 'voucher' }, [{ id: '1', fecha: hoy, monto: 4000, medio: 'Efectivo' }, { id: '2', fecha: hoy, monto: 6000, medio: 'Débito' }]);
  await x.c.emitir(x.cuenta()); assert.equal(x.pedidos[0].docs[0].monto, 4000); assert.equal(x.cuenta().pagos[1].docs, undefined);
});
test('sociedad de profesionales: servicios exentos y productos con IVA, en documentos separados', async () => {
  const x = armar({ regimen: 'sociedad' }, [{ id: '1', fecha: hoy, monto: 10000, medio: 'Efectivo' }], { items: [{ id: 'a', cantidad: 1, precio: 7000 }, { id: 'b', producto_id: 'p', cantidad: 1, precio: 3000 }] });
  await x.c.emitir(x.cuenta()); assert.deepEqual(x.pedidos[0].docs, [{ tipo: 'boleta_exenta', monto: 7000 }, { tipo: 'boleta', monto: 3000 }]);
});
test('sin internet el pago queda y la boleta se emite al volver la señal', async () => {
  const x = armar({ regimen: 'empresa' }, [{ id: '1', fecha: hoy, monto: 10000, medio: 'Efectivo' }]);
  navigator.onLine = false; await x.c.emitir(x.cuenta());
  assert.equal(x.pedidos.length, 0); assert.equal(x.cuenta().pagos[0].en_cola, true); assert.match(x.avisos[0], /Por emitir/);
  navigator.onLine = true; window.dispatchEvent(new Event('online')); await new Promise(r => setTimeout(r, 30));
  assert.equal(x.cuenta().pagos[0].docs.length, 1); assert.equal('en_cola' in x.cuenta().pagos[0], false);
});
test('si el emisor falla, el pago no se pierde y se puede reintentar', async () => {
  const x = armar({ regimen: 'empresa' }, [{ id: '1', fecha: hoy, monto: 10000, medio: 'Efectivo' }]), bueno = x.db.emitirBoleta;
  x.db.emitirBoleta = async () => { throw new Error('Emisor caído'); }; await x.c.emitir(x.cuenta());
  assert.equal(x.c.porEmitir(x.cuenta()), 10000); x.db.emitirBoleta = bueno; await x.c.emitir(x.cuenta()); assert.equal(x.c.porEmitir(x.cuenta()), 0);
});
test('fuera del modo prueba no se ofrece emitir, y con honorarios tampoco', () => {
  const p = [{ id: '1', fecha: hoy, monto: 10000, medio: 'Efectivo' }];
  assert.equal(armar({ regimen: 'empresa', emision: 'auto' }, p, { simulado: false }).c.automatica(), false);
  assert.equal(armar({ regimen: 'empresa' }, p, { simulado: false }).c.porEmitir({ pagos: p }), 0);
  assert.equal(armar({ regimen: 'independiente' }, p).c.porEmitir({ pagos: p }), 0);
  const datos = readFileSync(APP + 'datos.js', 'utf8'); assert.ok(datos.indexOf('emitirBoleta') > datos.indexOf('Modo demostración'));
  assert.ok(!readFileSync(APP + 'local.js', 'utf8').includes('emitirBoleta'));
});
