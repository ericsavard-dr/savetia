// El modo prueba es público: sin datos de personas reales y sin tapar un enlace de acceso.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP, copiaModulos } from './modulos.js';
const caja = new Map(); globalThis.localStorage ??= { getItem: k => caja.get(k) ?? null, setItem: (k, v) => caja.set(k, String(v)), removeItem: k => caja.delete(k) };
const d = copiaModulos(), { demo } = await import(d + '/datos.js'), { traeAcceso } = await import(d + '/ejemplo.js');

test('los datos de ejemplo no identifican a nadie ni usan teléfonos reales', async () => {
  const db = demo(), texto = JSON.stringify([await db.clinica(), await db.perfiles(), ...await Promise.all(['tutores', 'citas', 'proveedores', 'cirugias', 'cuentas'].map(t => db.filas(t)))]);
  assert.doesNotMatch(texto, /Savard|Borie|vetlosandes|Los Andes|Higgins/i);
  const tel = [...texto.matchAll(/"telefono":"([^"]+)"/g)].map(m => m[1].replace(/\D/g, '').slice(-8)); assert.ok(tel.length > 10);
  assert.ok(tel.every(t => t.startsWith('0000')), tel.find(t => !t.startsWith('0000')));
  for (const m of texto.matchAll(/"correo":"([^"]+)"/g)) assert.match(m[1], /example(\.com)?$/);
});
test('un enlace de confirmación o invitación sale del modo prueba', () => {
  for (const u of ['https://x/#access_token=a&type=invite', 'https://x/?code=1', 'https://x/#error_code=otp']) assert.ok(traeAcceso(u), u);
  for (const u of ['https://x/', 'https://x/#/boletas?t=cobro', 'https://x/#/caja']) assert.ok(!traeAcceso(u), u);
});
