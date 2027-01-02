// Genera los 5 manuales en PDF desde instrucciones.js, para que digan lo mismo que la app.
// Uso, desde la carpeta del proyecto y con Playwright instalado: node manuales/generar.mjs
// Correrlo cada vez que cambie instrucciones.js. La función "correo" adjunta estos PDF al correo de bienvenida.
import { writeFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { copiaModulos, APP } from '../pruebas/modulos.js';
import { MANUALES, CONTACTO_SAVETIA, WHATSAPP_SAVETIA } from '../supabase/functions/correo/bienvenida.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const { NIVELES, temasDe } = await import(pathToFileURL(join(copiaModulos(), 'instrucciones.js')));

const logo = 'data:image/svg+xml;base64,' + readFileSync(join(APP, 'iconos/savetia-logo.svg')).toString('base64');
const mes = new Date().toLocaleDateString('es-CL', { month: 'long', year: 'numeric', timeZone: 'America/Santiago' }).replace(' de ', ' ').replace(/^./, c => c.toUpperCase());
const html = (tipo, m) => `<!doctype html><html lang="es"><meta charset="utf-8"><title>${m.titulo} · SaVetia</title><style>
  @page { size: A4; margin: 16mm 15mm 18mm } * { box-sizing: border-box }
  body { font: 10.2pt/1.45 Inter, Arial, sans-serif; color: #34323d; margin: 0; -webkit-print-color-adjust: exact }
  .portada { height: 258mm; break-after: page; border-radius: 5mm; background: linear-gradient(160deg, #f3faf9, #eaf7fb 50%, #dcf3ee); display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 20mm }
  .portada img { width: 62mm } h1 { font-size: 27pt; line-height: 1.2; color: #16607e; margin: 14mm 0 6mm } .portada p { font-size: 13pt; max-width: 125mm; margin: 0 } .portada small { margin-top: 24mm; font-size: 10pt; color: #5f5b69 }
  .intro, .fin { background: #eef8fb; border-radius: 3mm; padding: 4mm 5mm; margin: 0 0 7mm } .fin { background: #f8f4ee; margin: 5mm 0 0; break-inside: avoid }
  section { break-inside: avoid; margin: 0 0 5mm } h2 { font-size: 13pt; line-height: 1.3; color: #16607e; border-left: 1mm solid #1b93b3; padding-left: 3mm; margin: 0 0 2.5mm }
  ol { margin: 0; padding-left: 7mm } li { margin: 0 0 1.1mm } b { color: #16607e }</style>
  <div class="portada"><img src="${logo}" alt="SaVetia"><h1>${m.titulo}</h1><p>${NIVELES[tipo].intro}</p><small>SaVetia · Administración veterinaria · ${mes}</small></div>
  <p class="intro">Este manual explica, paso a paso, cómo usar SaVetia con una cuenta de <b>${m.nivel}</b>. Las mismas instrucciones están dentro de la app, en <b>${tipo === 'tutor' ? 'Ayuda' : 'Instrucciones'}</b>.</p>
  ${temasDe(tipo).map(t => `<section><h2>${t.titulo}</h2><ol>${t.lineas.map(l => `<li>${l}</li>`).join('')}</ol></section>`).join('')}
  <p class="fin"><b>Entra en:</b> www.savetia.cl · <b>Contacto SaVetia:</b> ${tipo === 'tutor' ? '' : `WhatsApp ${WHATSAPP_SAVETIA} · `}${CONTACTO_SAVETIA}</p></html>`;

const navegador = await chromium.launch(), pagina = await navegador.newPage();
for (const [tipo, m] of Object.entries(MANUALES)) {
  await pagina.setContent(html(tipo, m), { waitUntil: 'load' });
  writeFileSync(join(APP, 'manuales', m.archivo), await pagina.pdf({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
    footerTemplate: `<div style="width:100%;padding:0 15mm;font:7.5pt Arial;color:#5f5b69;display:flex;justify-content:space-between"><span>SaVetia · ${m.titulo}</span><span class="pageNumber"></span></div>` }));
  console.log(m.archivo);
}
await navegador.close();
