// Recordatorio por correo: botones correctos, datos ajenos escapados y salida sin botones si el enlace falla.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP } from './modulos.js';
const { correoCita } = await import('data:text/javascript,' + encodeURIComponent(readFileSync(APP + 'supabase/functions/correo/recordatorio.js', 'utf8')));
const armar = (enlace, c = {}) => correoCita({ c: { mascota: 'Luna', tutor_nombre: 'Ana', veterinario: 'Vet A', estado: 'agendada', ...c }, cl: { nombre: 'Clínica', telefono: '+56 9 1' }, cuando: 'lunes a las 10:00', enlace, app: 'https://x.cl/', pie: '\n\nClínica\nCalle 1' });
const codigo = 'a'.repeat(32);

test('el correo lleva solo los botones que la cita permite', () => {
  const todo = armar({ codigo, anular: true, cambiar: true });
  for (const t of ['>Confirmar<', '>Cambiar<', '>Anular<']) assert.ok(todo.html.includes(t), t);
  assert.ok(todo.texto.includes(`Anular: https://x.cl/cita.html#c=${codigo}&a=anular`));
  const poco = armar({ codigo, anular: false, cambiar: false });
  assert.ok(!/>Anular<|>Cambiar</.test(poco.html)); assert.ok(poco.html.includes('Si no puedes asistir'));
  assert.ok(armar({ codigo }, { estado: 'confirmada' }).html.includes('>Ver mi hora<'));
});

test('si no hay enlace, el recordatorio sale igual que siempre', () => {
  const m = armar(null); assert.equal(m.html, undefined); assert.ok(!m.texto.includes('cita.html')); assert.ok(m.texto.includes('Si no puedes asistir, avísanos respondiendo este correo o al +56 9 1.'));
});

test('los nombres no pueden meter código en el correo', () => {
  const m = armar({ codigo, anular: true }, { mascota: '<img src=x>', tutor_nombre: '<a href="//malo">', veterinario: '"><script>' });
  assert.ok(!/<img|<script|<a href="\/\//.test(m.html));
});
