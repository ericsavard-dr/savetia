// Correo de bienvenida y recordatorio de vacuna: datos iguales a los de la app, y datos ajenos escapados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { APP, copiaModulos } from './modulos.js';
const carpeta = copiaModulos(), app = f => import(pathToFileURL(join(carpeta, f)));
const correo = f => import('data:text/javascript,' + encodeURIComponent(readFileSync(APP + 'supabase/functions/correo/' + f, 'utf8')));
const { MANUALES, correoBienvenida, WHATSAPP_SAVETIA, CONTACTO_SAVETIA } = await correo('bienvenida.js');
const { correoVacuna } = await correo('recordatorio.js');
const { PRUEBA_COMPLETA } = await app('planes.js'), { VENTAS_WHATSAPP, VENTAS_CORREO } = await app('config.js'), { temasDe, NIVELES } = await app('instrucciones.js');

test('cada tipo de cuenta tiene su manual y su correo', () => {
  assert.deepEqual(Object.keys(MANUALES).sort(), Object.keys(NIVELES).sort());
  for (const [tipo, m] of Object.entries(MANUALES)) {
    assert.ok(existsSync(join(APP, 'manuales', m.archivo)), m.archivo);
    const c = correoBienvenida(tipo, 'Ana', 'Clínica', 'https://x.cl/');
    for (const t of [c.html, c.texto]) { assert.ok(t.includes(m.titulo)); assert.ok(!/undefined|null/.test(t)); }
  }
});

test('el contacto y los topes de la prueba coinciden con la app', () => {
  assert.equal(WHATSAPP_SAVETIA.replace(/\D/g, ''), VENTAS_WHATSAPP); assert.equal(CONTACTO_SAVETIA, VENTAS_CORREO);
  const { texto } = correoBienvenida('admin', '', '', 'https://x.cl/');
  assert.ok(texto.includes(`${PRUEBA_COMPLETA.dias} días, hasta ${PRUEBA_COMPLETA.pacientes} pacientes y ${PRUEBA_COMPLETA.veterinarios} veterinarios`));
});

test('el tutor no recibe precios ni el WhatsApp de ventas', () => {
  const { html, texto } = correoBienvenida('tutor', 'Ana', 'Clínica', 'https://x.cl/');
  assert.ok(!/20%|plan|wa\.me/.test(html + texto));
});

test('las instrucciones del tutor explican cómo entrar y qué hacer si algo falla', () => {
  const t = temasDe('tutor').map(x => x.titulo);
  assert.ok(t.includes('Entrar, recordar la cuenta y salir') && t.includes('Si algo no funciona'));
});

test('el nombre de la clínica no puede meter código en el correo', () => {
  assert.ok(!/<script|<img src=x/.test(correoBienvenida('admin', '<img src=x>', '<script>', 'https://x.cl/').html));
});

test('el recordatorio de vacuna ofrece el portal solo si la clínica recibe reservas', () => {
  const armar = reservas => correoVacuna({ v: { tipo: 'Vacuna', producto: 'Antirrábica' }, p: { nombre: 'Luna' }, t: { nombre: 'Ana' }, cl: { telefono: '+56 9 1', reservas }, app: 'https://x.cl/', pie: '\n\nClínica' }).texto;
  assert.ok(armar({ activa: true }).includes('https://x.cl/')); assert.ok(!armar(null).includes('https://x.cl/'));
  assert.ok(armar(null).includes('Para reservar tu hora, responde este correo o escríbenos al +56 9 1.'));
});
