// Correo de bienvenida con el manual de cada tipo de cuenta. Va aparte de index.ts para poder probarlo sin enviar nada (pruebas/bienvenida.test.js).
// Los PDF salen de instrucciones.js con manuales/generar.mjs.
export const CONTACTO_SAVETIA = 'savetia.app@gmail.com';
export const WHATSAPP_SAVETIA = '+56 9 9678 2690';   // el mismo de VENTAS_WHATSAPP en config.js
const EMPEZAR = 'Para empezar';
export const MANUALES = {
  admin: { archivo: 'manual-administrador.pdf', titulo: 'Manual del Administrador', nivel: 'Administrador',
    texto: 'Ya tienes tu clínica en SaVetia. Te enviamos el manual para configurarla y usarla en el día a día.',
    lista: [EMPEZAR, [
      'Escríbenos por WhatsApp el nombre de tu clínica y activamos tu prueba completa: todas las funciones por 30 días, hasta 20 pacientes y 2 veterinarios, sin costo ni tarjeta.',
      'Completa tus datos, tu horario y tus precios. Si ya tienes una planilla de pacientes, puedes importarla desde Excel.',
      'Al terminar, toca «Dar mi opinión» en el menú. Si después contratas un plan, pagas 20% menos los primeros 3 meses.']] },
  veterinario: { archivo: 'manual-veterinario.pdf', titulo: 'Manual del Veterinario', nivel: 'Veterinario',
    texto: 'Ya eres parte del equipo de tu clínica en SaVetia. Te enviamos el manual para atender, registrar consultas y firmar recetas.',
    lista: [EMPEZAR, ['En «Equipo», toca «Editar» junto a tu nombre y completa tu RUT, tu título y tu firma. Sin eso no puedes firmar recetas.', 'Revisa que tu horario y tu nombre en la agenda estén bien.']] },
  recepcion: { archivo: 'manual-recepcion.pdf', titulo: 'Manual de Recepción', nivel: 'Recepción',
    texto: 'Ya eres parte del equipo de tu clínica en SaVetia. Te enviamos el manual para agendar, registrar pacientes y cobrar.',
    lista: [EMPEZAR, ['En «Agenda», toca «+ Nueva cita» o una hora libre.', 'Antes de crear un paciente, búscalo por el nombre o el teléfono de su tutor.']] },
  tutor: { archivo: 'manual-tutor.pdf', titulo: 'Manual del Tutor', nivel: 'Tutor',
    texto: 'Ya tienes tu portal de SaVetia. Te enviamos el manual para usarlo.',
    lista: ['Qué puedes hacer', ['Ver el historial, las vacunas y las recetas de tus mascotas.', 'Pedir hora. Si tu clínica recibe reservas en línea, también puedes cambiarla o anularla.', 'Preguntarle a Bianca, la asistente. En una urgencia, llama a tu clínica.']] },
  vendedor: { archivo: 'manual-dueno.pdf', titulo: 'Manual del Dueño de SaVetia', nivel: 'Dueño de SaVetia',
    texto: 'Tu cuenta tiene el Panel del vendedor. Te enviamos el manual para administrar clínicas, pruebas y planes.' }
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function correoBienvenida(tipo, nombre, clinica, app) {
  const m = MANUALES[tipo], saludo = `Hola${nombre ? ' ' + nombre : ''}:`, [titulo, puntos] = m.lista || ['', []];
  // El tutor pregunta a su clínica, que es quien tiene sus datos. El resto escribe a SaVetia.
  const wa = `https://wa.me/${WHATSAPP_SAVETIA.replace(/\D/g, '')}`, tutor = tipo === 'tutor';
  const dudas = tutor ? 'Para horas o preguntas sobre tu mascota, habla con tu clínica. Si no puedes entrar a la app, responde este correo.' : '';
  const html = `<div style="background:#f3faf9;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#34323d">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #dcf3ee">
    <div style="background:#16607e;background:linear-gradient(135deg,#1b7f9c,#16607e);padding:22px 24px;text-align:center">
      <img src="${app}iconos/icono-192.png" width="64" height="64" alt="SaVetia" style="border-radius:14px;background:#fff">
      <div style="color:#fff;font-size:22px;font-weight:bold;margin-top:8px">SaVetia</div>
      <div style="color:#fff;font-size:12px;letter-spacing:2px">ADMINISTRACIÓN VETERINARIA</div></div>
    <div style="padding:24px">
      <p style="font-size:16px;margin:0 0 12px">${esc(saludo)}</p>
      <p style="line-height:1.55;margin:0 0 12px">${esc(m.texto)}${clinica ? ` Clínica: <b>${esc(clinica)}</b>.` : ''}</p>
      <p style="margin:0 0 18px"><span style="background:#eef8fb;color:#16607e;border-radius:99px;padding:4px 10px;font-size:13px;font-weight:bold">Tipo de cuenta: ${esc(m.nivel)}</span></p>
      ${puntos.length ? `<p style="font-weight:bold;color:#16607e;margin:0 0 8px">${titulo}</p>
      <ol style="line-height:1.55;margin:0 0 20px;padding-left:22px">${puntos.map(x => `<li style="margin:0 0 8px">${esc(x)}</li>`).join('')}</ol>` : ''}
      <p style="line-height:1.55;margin:0 0 20px">Adjuntamos el <b>${esc(m.titulo)}</b> en PDF. Las mismas instrucciones están dentro de la app, en <b>${tutor ? 'Ayuda' : 'Instrucciones'}</b>.</p>
      <p style="text-align:center;margin:0 0 22px"><a href="${app}" style="background:#16607e;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:bold;display:inline-block">Abrir SaVetia</a></p>
      <p style="font-size:14px;color:#5f5b69;line-height:1.5;margin:0">${dudas || `¿Dudas? Responde este correo o escríbenos por <a href="${wa}" style="color:#16607e">WhatsApp al ${WHATSAPP_SAVETIA}</a>.`}</p></div>
    <div style="background:#f8f4ee;color:#5f5b69;font-size:12px;line-height:1.5;text-align:center;padding:12px">SaVetia · <a href="https://www.savetia.cl" style="color:#16607e">www.savetia.cl</a><br>Recibes este correo porque se creó tu cuenta en SaVetia.</div>
  </div></div>`;
  const texto = `${saludo}\n\n${m.texto}${clinica ? ' Clínica: ' + clinica + '.' : ''}\nTipo de cuenta: ${m.nivel}.\n\n${puntos.length ? `${titulo}:\n${puntos.map((x, i) => `${i + 1}. ${x}`).join('\n')}\n\n` : ''}` +
    `Adjuntamos el ${m.titulo} en PDF. Abre SaVetia: ${app}\n\n${dudas || `¿Dudas? Responde este correo o escríbenos por WhatsApp al ${WHATSAPP_SAVETIA}.`}\n\nSaVetia · www.savetia.cl`;
  return { asunto: `Te damos la bienvenida a SaVetia · ${m.titulo}`, html, texto };
}
