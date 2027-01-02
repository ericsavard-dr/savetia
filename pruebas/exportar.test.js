// Descargar los datos en Excel: que no falte ni se cruce nada, y que lo descargado se pueda volver a importar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copiaModulos } from './modulos.js';
const M = copiaModulos();
const { leerPlanilla, escribirExcel } = await import(M + '/planilla.js');
const { armarHojas } = await import(M + '/exportar.js');
const { analizar, reconocer, buscarTitulos } = await import(M + '/importar.js');

const vacias = { tutores: [], pacientes: [], consultas: [], vacunas: [], citas: [], cuentas: [], productos: [], movimientos: [], documentos: [], examenes: [], hospitalizaciones: [], cirugias: [], perfiles: [] };
const datos = { ...vacias,
  perfiles: [{ id: 'v1', nombre: 'Dra. Ñandú' }],
  tutores: [{ id: 't1', nombre: 'Ana Pérez', rut: '12.345.678-5', telefono: '+56 9 1234 5678', correo: 'ana@example.com', direccion: 'Calle 1 <B> & "C"' }, { id: 't2', nombre: 'Ana Pérez', telefono: '+56 9 8765 4321', correo: 'otra@example.com' }, { id: 't3', nombre: 'Sin Mascota' }],
  pacientes: [{ id: 'p1', tutor_id: 't1', nombre: 'Luna', especie: 'Perro', sexo: 'Hembra', nacimiento: '2020-02-29', chip: '900123456789012345', esterilizado: true, alergias: '=HYPERLINK("http://x")', notas: 'línea 1\nlínea 2 😀', creado: '2026-01-01' },
    { id: 'p2', tutor_id: 't2', nombre: 'Luna', especie: 'Gato', sexo: 'Macho', esterilizado: false, fallecido: true, creado: '2026-01-02' }],
  consultas: [{ id: 'c1', paciente_id: 'p2', fecha: '2026-05-04T12:30:00Z', veterinario_id: 'v1', peso_kg: '4.25', motivo: 'Control', hallazgos: null, odontograma: { 104: { estado: 'Fractura', nota: 'revisar' } } }],
  vacunas: [{ id: 'x', paciente_id: 'p1', fecha: '2026-03-01', tipo: 'Antirrábica', proxima: '2027-03-01' }],
  documentos: [{ id: 'd', tipo: 'receta', folio: 7, paciente_id: 'p1', fecha: '2026-03-01T12:00:00Z', codigo: 'ABC', anulado: true, anulado_motivo: 'Error', contenido: { items: [{ medicamento: 'Amoxicilina', dosis: '1 comprimido', frecuencia: '12 horas' }] } }],
  examenes: [{ id: 'e', paciente_id: 'p1', examen: 'Hemograma', estado: 'listo', fecha: '2026-03-01', resultados: [{ parametro: 'Plaquetas', valor: 0, unidad: 'x', min: 1, max: 2 }, { parametro: 'Vacío', valor: '' }] }],
  productos: [{ id: 'pr', nombre: 'Vacuna', controla_stock: true, precio: '15000', costo: 0 }], movimientos: [{ producto_id: 'pr', cantidad: '10' }, { producto_id: 'pr', cantidad: '-3' }],
  cuentas: [{ id: 'k', fecha: '2026-03-01T12:00:00Z', paciente_id: null, cliente: 'Mostrador', estado: 'abierta', items: [{ nombre: 'Collar', cantidad: 2, precio: 1000 }], pagos: [{ fecha: '2026-03-01T12:00:00Z', monto: 500, medio: 'Efectivo' }], total: 2000, pagado: 500 }] };
const ida = async t => { const r = await escribirExcel(armarHojas(t, { clinica: { nombre: 'Clínica Ñ' }, estado: 'prueba' })), hojas = await leerPlanilla(new Uint8Array(await r.archivo.arrayBuffer())); return { ...r, hojas, hoja: n => hojas.find(h => h.nombre === n).filas.map(f => f.celdas) }; };

test('cada registro queda con su mascota, aunque se llamen igual, y nada se ejecuta como fórmula', async () => {
  const { hoja, cortadas } = await ida(datos); assert.equal(cortadas, 0);
  const p = hoja('Pacientes'), fila = (n, i) => Object.fromEntries(p[0].map((t, k) => [t, p[i][k]]))[n];
  assert.equal(fila('Microchip', 1), '900123456789012345'); assert.equal(fila('Alergias', 1), '=HYPERLINK("http://x")');
  assert.equal(fila('Notas', 1), 'línea 1\nlínea 2 😀'); assert.equal(fila('Dirección', 1), 'Calle 1 <B> & "C"');
  const c = hoja('Consultas')[1]; assert.equal(String(c[1]), '2'); assert.equal(c[2], 'Luna'); assert.equal(c[4], 'Dra. Ñandú');
  assert.ok(c.some(v => /Pieza 104: revisar/.test(v)));
  assert.equal(hoja('Tutores').length, 4);
  const rec = hoja('Recetas y órdenes')[1]; assert.ok(rec.includes('Amoxicilina · 1 comprimido · cada 12 horas')); assert.ok(rec.includes('Error'));
  assert.ok(hoja('Exámenes')[1].includes('Plaquetas: 0 x (referencia 1 a 2)'));
  const inv = hoja('Inventario')[1]; assert.equal(String(inv[7]), '7'); assert.equal(String(inv[6]), '0');
  assert.ok(hoja('Cobros')[1].includes('2 × Collar: $2.000'));
});

test('la hoja Pacientes se vuelve a importar completa en una clínica vacía', async () => {
  const { hojas } = await ida(datos), f = hojas[0].filas, i = buscarTitulos(f);
  const r = analizar(f.slice(i + 1), reconocer(f[i].celdas), { hoy: new Date('2027-01-02T12:00:00Z') });
  assert.equal(r.pacientes.length, 2); assert.equal(r.tutores.length, 2);
  const [a, b] = r.pacientes; assert.equal(a.nacimiento, '2020-02-29'); assert.equal(a.chip, '900123456789012345'); assert.equal(a.esterilizado, true); assert.equal(b.fallecido, true);
  assert.notEqual(a.tutor_id, b.tutor_id);
});

test('una clínica vacía, letras no permitidas y textos enormes no dañan el archivo', async () => {
  assert.equal((await ida(vacias)).hoja('Pacientes').length, 1);
  const r = await ida({ ...datos, pacientes: [{ id: 'p1', nombre: 'A\u0000\uD800B', notas: 'x'.repeat(40000) }] });
  const f = r.hoja('Pacientes')[1]; assert.equal(f[1], 'AB'); assert.equal(r.cortadas, 1); assert.ok(f.some(v => /texto cortado/.test(v)));
});

test('sin compresión en el equipo también sale un Excel válido', async () => {
  const C = globalThis.CompressionStream; globalThis.CompressionStream = undefined;
  try { assert.equal((await ida(datos)).hoja('Pacientes').length, 3); } finally { globalThis.CompressionStream = C; }
});
