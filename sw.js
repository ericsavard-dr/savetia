// Guarda la app en el equipo para que abra rápido y sin señal. Los datos clínicos no se guardan aquí.
const VERSION = 'clinica-v62';
const ARCHIVOS = ['./', 'index.html', 'estilos.css', 'app.js', 'datos.js', 'documentos.js', 'local.js', 'cuentas.js', 'texto.js', 'planilla.js', 'importar.js', 'exportar.js', 'reservas.js', 'clave.js', 'viaje.js', 'gestion.js', 'hospital.js', 'clientes.js', 'admin.js', 'cobros.js', 'cobro.js', 'ejemplo.js', 'suscripcion.js', 'opiniones.js', 'primeros-pasos.js', 'avisos.html', 'diagramas.js', 'bianca.js', 'voz.js', 'planes.js', 'instrucciones.js', 'orientacion.js', 'vendedor.js', 'config.js', 'vendor/supabase.js', 'vendor/pdf.js', 'verificar.html', 'verificar.js', 'cita.html', 'cita.js',
  'manifest.webmanifest', 'iconos/icono-192.png', 'iconos/icono-512.png', 'iconos/savetia-logo.svg', 'iconos/savetia-animado.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Primero la red (para recibir mejoras al tiro); si no hay señal, la copia guardada.
// Con señal débil se espera 3 segundos la página. Si no llega, esa apertura usa completa la copia guardada, para no mezclar versiones.
const ESPERA = 3000;
const conCopia = new Set();   // ventanas que se abrieron con la copia
const PAGINA = new URL('conoce/', self.registration.scope).pathname;   // la página de presentación no se guarda en el equipo
const copiaDe = async req => (await caches.match(req, { ignoreSearch: req.mode === 'navigate' })) || (req.mode === 'navigate' ? caches.match('index.html') : undefined);
async function responder(e) {
  const navega = e.request.mode === 'navigate';
  if (!navega && conCopia.has(e.clientId)) { const r = await copiaDe(e.request); if (r) return r; }
  const red = fetch(e.request).then(r => {
    if (r.status === 200) { const copia = r.clone(); e.waitUntil(caches.open(VERSION).then(c => c.put(e.request, copia)).catch(() => {})); }
    return r;
  });
  const usarCopia = async () => { const r = await copiaDe(e.request); if (r && navega && e.resultingClientId) conCopia.add(e.resultingClientId); return r; };
  let reloj;
  const lenta = navega ? new Promise(ok => { reloj = setTimeout(async () => { const r = await usarCopia(); if (r) ok(r); }, ESPERA); }) : new Promise(() => {});
  try { return await Promise.race([red, lenta]); }
  catch (err) { const r = await usarCopia(); if (r) return r; throw err; }
  finally { clearTimeout(reloj); red.catch(() => {}); }
}
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith(PAGINA)) return;
  e.respondWith(responder(e));
});
