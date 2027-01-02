// Importar pacientes desde una planilla: nada se adivina, nada se repite y nada ajeno se mezcla.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { copiaModulos } from './modulos.js';
const { leerPlanilla, leerCSV } = await import(copiaModulos() + '/planilla.js');
const { analizar, reconocer, buscarTitulos, fechaDe, rutDe } = await import(copiaModulos() + '/importar.js');

const hoy = new Date('2027-01-02T12:00:00Z');
const correr = (texto, op = {}) => { const f = leerCSV(texto), i = buscarTitulos(f); return analizar(f.slice(i + 1), reconocer(f[i].celdas), { hoy, ...op }); };
// Arma un .xlsx mínimo, comprimido como los de Excel.
function xlsx(archivos) {
  const partes = [], indice = []; let en = 0;
  for (const [nombre, texto] of Object.entries(archivos)) {
    const n = Buffer.from(nombre), crudo = Buffer.from(texto), d = deflateRawSync(crudo), l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(d.length, 18); l.writeUInt32LE(crudo.length, 22); l.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(crudo.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(en, 42);
    partes.push(l, n, d); indice.push(c, n); en += 30 + n.length + d.length;
  }
  const dir = Buffer.concat(indice), f = Buffer.alloc(22), k = Object.keys(archivos).length;
  f.writeUInt32LE(0x06054b50, 0); f.writeUInt16LE(k, 8); f.writeUInt16LE(k, 10); f.writeUInt32LE(dir.length, 12); f.writeUInt32LE(en, 16);
  return new Uint8Array(Buffer.concat([...partes, dir, f]));
}

test('lee un Excel: textos compartidos, celdas vacías, números largos, fechas y hojas ocultas', async () => {
  const [hoja, otra] = await leerPlanilla(xlsx({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Oculta" sheetId="1" state="hidden" r:id="rId1"/><sheet name="Perros &amp; gatos" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Mascota</t></si><si><r><t>Ñu</t></r><r><t xml:space="preserve">ñez</t></r></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet2.xml': '<worksheet><cols><col min="1"/></cols><sheetData><row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2" s="1"/><c r="D2" t="inlineStr"><is><t>Nacimiento</t></is></c></row><row r="3"/><row r="5"><c r="A5" t="s"><v>1</v></c><c r="C5"><v>9.85112345678903E14</v></c><c r="D5" s="2"><v>44270</v></c></row></sheetData></worksheet>'
  }));
  assert.equal(otra, undefined); assert.equal(hoja.nombre, 'Perros & gatos');
  assert.deepEqual(hoja.filas, [{ n: 2, celdas: ['Mascota', '', '', 'Nacimiento'] }, { n: 5, celdas: ['Ñuñez', '', '985112345678903', '44270'] }]);
  assert.equal(fechaDe('44270', false, hoy), '2021-03-15');
});
test('un archivo que no sirve se explica, no se importa a medias', async () => {
  await assert.rejects(leerPlanilla(new Uint8Array([0xD0, 0xCF, 0x11, 0xE0])), /\.xls/);
  await assert.rejects(leerPlanilla(new Uint8Array([0x50, 0x4B, 3, 4])), /dañado/);
  await assert.rejects(leerPlanilla(new TextEncoder().encode('<html><table>')), /planilla/);
});
test('CSV de Excel en español: tildes, punto y coma, comillas y saltos dentro de una celda', async () => {
  const [{ filas }] = await leerPlanilla(new Uint8Array(Buffer.from('Mascota;Dueño\r\n"Ñandú; ""el"" loco";"Peña\nSoto"\r\n\r\nLuna;Ana', 'latin1')));
  assert.deepEqual(filas.map(f => [f.n, ...f.celdas]), [[1, 'Mascota', 'Dueño'], [2, 'Ñandú; "el" loco', 'Peña\nSoto'], [4, 'Luna', 'Ana']]);
});
test('reconoce los títulos aunque no estén en la primera fila', () => {
  assert.deepEqual(reconocer(['Nombre', 'Especie', 'Propietario', 'Fono', 'E-mail']), { nombre: 0, especie: 1, tutor: 2, telefono: 3, correo: 4 });
  assert.deepEqual(reconocer(['Mascota', 'Nombre', 'Apellidos']), { nombre: 0, tutor: 1, apellido: 2 });
  assert.equal(buscarTitulos(leerCSV('Clínica Ejemplo;;\nMascota;Tutor;Raza\nLuna;Ana;Quiltro')), 1);
});
test('fechas a la chilena, y lo imposible queda en blanco', () => {
  for (const [a, b] of [['05-03-2021', '2021-03-05'], ['5/3/21', '2021-03-05'], ['2021-03-05T00:00:00', '2021-03-05'], ['12/25/2020', null], ['31-02-2020', null], ['05-03-2030', null], ['2021', null], ['3 años', null]]) assert.equal(fechaDe(a, false, hoy), b, a);
  assert.equal(rutDe('12.345.678-5'), '123456785'); assert.equal(rutDe('12.345.678-9'), ''); assert.equal(rutDe('11.111.111-1'), '');
});
test('normaliza la ficha y avisa lo que no entendió', () => {
  const r = correr('Mascota;Especie;Sexo;Castrado;Alergias;Nacimiento;Chip;Correo;Tutor\nLuna;CANINA;H;Sí;Ninguna;99-99-2020;9,85E+14;malo;Ana\nMax;Erizo;M;no;Penicilina;01-02-2020;985112345678903;Max@Mail.cl;Leo');
  const [luna, max] = r.pacientes;
  assert.deepEqual([luna.especie, luna.sexo, luna.esterilizado, luna.alergias, luna.nacimiento, luna.chip], ['Perro', 'Hembra', true, null, null, null]);
  assert.deepEqual([max.especie, max.sexo, max.esterilizado, max.alergias, max.notas], ['Otro', 'Macho', false, 'Penicilina', 'Especie en la planilla: Erizo']);
  assert.equal(r.tutores.find(t => t.nombre === 'Leo').correo, 'max@mail.cl'); assert.ok(r.tutores.every(t => t.acepta_ofertas === false));
  assert.equal(r.avisos.filter(a => a.n === 2).length, 3); assert.equal(r.avisos.filter(a => a.n === 3).length, 1);
});
test('un «?» no se toma como un no', () => {
  const r = correr('Mascota;Especie;Tutor;Sexo;Castrado;Alergias;Fallecido\nA;Perro;Ana;?;?;?;?\nB;Gato;Ana;-;-;-;-');
  assert.deepEqual(r.pacientes.map(p => p.alergias), ['?', null]); assert.equal(r.avisos.filter(a => a.n === 2).length, 3);
});
test('una mascota fallecida no entra como viva', () => {
  assert.deepEqual(correr('Mascota;Tutor;Fallecido\nA;Ana;Sí\nB;Ana;No\nC;Ana;\nD;Ana;12-03-2024').pacientes.map(p => p.fallecido), [true, false, false, true]);
});
test('junta las mascotas de un tutor, pero no a dos personas con el mismo nombre', () => {
  const r = correr('Mascota;Tutor;Teléfono;Correo\nA;Juan Pérez;+56 9 1234 5678;\nB;juan perez;912345678;j@a.cl\nC;Juan Pérez;+56 9 8888 7777;');
  assert.equal(r.tutores.length, 2); assert.equal(r.pacientes[0].tutor_id, r.pacientes[1].tutor_id); assert.notEqual(r.pacientes[0].tutor_id, r.pacientes[2].tutor_id);
  assert.equal(r.tutores[0].correo, 'j@a.cl'); assert.equal(r.avisos.length, 1);
});
test('usa el tutor que ya existe y no repite fichas al importar dos veces', () => {
  const csv = 'Mascota;Especie;Tutor;RUT\nLuna;Perro;Ana Díaz;12.345.678-5\nSol;Gato;Beto Ríos;\nLuna;Perro;Ana Diaz;123456785';
  const uno = correr(csv); assert.deepEqual([uno.pacientes.length, uno.repetidos.map(x => x.n)], [2, [4]]);
  const dos = correr(csv, { pacientes: uno.pacientes, tutores: uno.tutores }); assert.deepEqual([dos.pacientes.length, dos.tutores.length, dos.repetidos.length], [0, 0, 3]);
  const otra = correr('Mascota;Especie;Tutor;RUT\nNube;Gato;Ana Díaz;12345678-5', { pacientes: uno.pacientes, tutores: uno.tutores });
  assert.equal(otra.tutores.length, 0); assert.equal(otra.pacientes[0].tutor_id, uno.pacientes[0].tutor_id);
});
test('sin datos de contacto no se cuelga de un tutor ya existente con el mismo nombre', () => {
  const r = correr('Mascota;Tutor\nNube;Ana Díaz', { tutores: [{ id: 't', nombre: 'Ana Díaz', telefono: '912345678' }] });
  assert.equal(r.tutores.length, 1); assert.match(r.avisos.at(-1).texto, /se creará otro/);
});
test('respeta el tope de la prueba y dice qué filas no sirven', () => {
  const r = correr('Mascota;Tutor\nA;Ana\n;Ana\nB;\nC;Beto\nD;Caro', { cupo: 2 });
  assert.deepEqual([r.pacientes.map(p => p.nombre), r.fuera, r.tutores.length, r.errores.map(e => e.n)], [['A', 'C'], 1, 2, [3, 4]]);
});
