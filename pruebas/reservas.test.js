// Reserva de hora exacta: solo horas realmente libres, sin horas dobles y con los mismos límites que la base.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP, copiaModulos } from './modulos.js';
const { calcularHoras, topa, SERVICIOS_DIRECTOS, ANTICIPACION, DIAS } = await import(copiaModulos() + '/reservas.js');

const ahora = new Date(2027, 0, 4, 8, 0);   // lunes, hora del equipo
const vet = (id, extra = {}) => ({ id, activo: true, agenda_nombre: 'Vet ' + id, horario: { 1: [['09:00', '11:10']], 2: [['09:00', '10:00']] }, ...extra });
const horas = (op = {}, r = {}) => calcularHoras({ clinica: { minutos_cita: 30, reservas: { activa: true, anticipacion: 0, dias: 1, ...r } }, perfiles: [vet('A')], citas: [], ...op }, ahora);
const ver = l => l.map(x => x[2].slice(8) + ' ' + x[3]).join(', ');
const cita = (h, m, duracion_min, mas = {}) => ({ id: h + ':' + m, veterinario: 'Vet A', inicio: new Date(2027, 0, 4, h, m).toISOString(), duracion_min, estado: 'agendada', ...mas });

test('ofrece solo horas completas del horario y respeta la anticipación y los días', () => {
  assert.equal(ver(horas()), '04 09:00, 04 09:30, 04 10:00, 04 10:30, 05 09:00, 05 09:30');
  assert.equal(ver(horas({}, { anticipacion: 2 })), '04 10:00, 04 10:30, 05 09:00, 05 09:30');
  assert.equal(ver(horas({}, { dias: 0 })), '04 09:00, 04 09:30, 04 10:00, 04 10:30');
});

test('una cita ocupa toda su duración; una anulada no; la de otro profesional tampoco', () => {
  assert.equal(ver(horas({ citas: [cita(9, 15, 45), cita(10, 30, 30, { estado: 'cancelada' }), cita(10, 0, 30, { veterinario: 'Vet B' })] }, { dias: 0 })), '04 10:00, 04 10:30');
});

test('descuenta cierres, vacaciones, inactivos y profesionales excluidos', () => {
  const b = { desde: '2027-01-04', hasta: '2027-01-04' };
  assert.equal(ver(horas({ bloqueos: [{ ...b, hora_inicio: '09:15:00', hora_fin: '10:00:00' }] }, { dias: 0 })), '04 10:00, 04 10:30');
  assert.equal(ver(horas({ bloqueos: [b] })), '05 09:00, 05 09:30');
  assert.equal(ver(horas({ turnos: [{ perfil_id: 'A', fecha: '2027-01-04', tipo: 'Vacaciones' }, { perfil_id: 'A', fecha: '2027-01-05', tipo: 'Turno' }] })), '05 09:00, 05 09:30');
  assert.equal(horas({ perfiles: [vet('A', { activo: false }), vet('B')] }, { excluir: ['Vet B'] }).length, 0);
});

test('avisa el tope de hora solo si hay una reserva en línea', () => {
  const web = cita(9, 0, 30, { id: 'w', origen: 'web' }), app = cita(9, 15, 30, { id: 'a', origen: 'app' });
  assert.ok(topa(web, [web, app])); assert.ok(topa(app, [web, app]));
  assert.ok(!topa(app, [app, { ...app, id: 'b' }])); assert.ok(!topa(web, [web, { ...app, estado: 'cancelada' }])); assert.ok(!topa(web, [web, cita(9, 30, 30, { id: 'c' })]));
});

test('la base y la app usan los mismos servicios y valores de partida', () => {
  const sql = readFileSync(APP + 'supabase/reservas.sql', 'utf8');
  assert.ok(sql.includes(`not in (${SERVICIOS_DIRECTOS.map(s => `'${s}'`).join(', ')})`));
  assert.ok(sql.includes(`'anticipacion')::int, ${ANTICIPACION})`)); assert.ok(sql.includes(`'dias')::int, ${DIAS})`));
});

test('el tutor anula o cambia solo dentro del plazo, y no mueve citas que la clínica alargó', async () => {
  const { permisos, CAMBIOS } = await import(copiaModulos() + '/reservas.js');
  const clinica = { minutos_cita: 30, reservas: { activa: true, cambios: 2 } }, ver = (c, k = clinica) => { const p = permisos(c, k, ahora); return [p.anular, p.cambiar]; };
  assert.deepEqual(ver(cita(10, 0, 30)), [true, true]);   // justo 2 horas antes
  assert.deepEqual(ver(cita(9, 59, 30)), [false, false]);
  assert.deepEqual(ver(cita(10, 0, 60)), [true, false]);
  assert.deepEqual(ver(cita(10, 0, 30), { minutos_cita: 30, reservas: {} }), [false, false]);
  const sql = readFileSync(APP + 'supabase/reservas-cambios.sql', 'utf8');
  assert.ok(sql.includes(`'cambios')::int, ${CAMBIOS})`));
});
