// Correos de recordatorio de una cita y de una vacuna o antiparasitario. Van aparte de index.ts para poder probarlo sin enviar nada (pruebas/recordatorio.test.js).
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// c: cita · cl: clínica · cuando: "lunes, 4 de enero a las 10:00" · enlace: { codigo, anular, cambiar } o null (sin botones)
export function correoCita({ c, cl, cuando, enlace, app, pie }) {
  const mascota = c.mascota || 'tu mascota', saludo = `Hola${c.tutor_nombre ? ' ' + c.tutor_nombre : ''}`, base = `Te recordamos la hora de ${mascota} con ${c.veterinario} el ${cuando}.`;
  const contacto = `avísanos respondiendo este correo${cl.telefono ? ' o al ' + cl.telefono : ''}.`, asunto = `Recordatorio: hora de ${mascota} · ${cl.nombre}`;
  if (!enlace?.codigo) return { asunto, texto: `${saludo},\n\n${base}\n\nSi no puedes asistir, ${contacto}${pie}` };
  // El código va después de # para que no quede en los registros del servidor.
  const url = a => `${app}cita.html#c=${encodeURIComponent(enlace.codigo)}${a ? '&a=' + a : ''}`, confirmada = c.estado === 'confirmada';
  const botones = [[confirmada ? 'Ver mi hora' : 'Confirmar', '', true], ...(enlace.cambiar ? [['Cambiar', 'cambiar']] : []), ...(enlace.anular ? [['Anular', 'anular']] : [])];
  const fin = enlace.anular ? `¿Dudas? Responde este correo${cl.telefono ? ' o llama al ' + cl.telefono : ''}.` : `Si no puedes asistir, ${contacto}`;
  const html = `<div style="background:#f3faf9;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#34323d">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #dcf3ee;padding:24px">
    <p style="font-size:14px;color:#16607e;font-weight:bold;margin:0 0 14px">${esc(cl.nombre)}</p>
    <p style="font-size:16px;margin:0 0 12px">${esc(saludo)}:</p>
    <p style="font-size:16px;line-height:1.55;margin:0 0 18px">Te recordamos la hora de <b>${esc(mascota)}</b> con ${esc(c.veterinario)}:<br><b>${esc(cuando)}</b></p>
    <p style="margin:0 0 10px">${botones.map(([t, a, lleno]) => `<a href="${esc(url(a))}" style="display:inline-block;margin:0 8px 10px 0;padding:13px 22px;border-radius:10px;border:1px solid #16607e;font-weight:bold;text-decoration:none;${lleno ? 'background:#16607e;color:#ffffff' : 'background:#ffffff;color:#16607e'}">${t}</a>`).join('')}</p>
    <p style="font-size:14px;line-height:1.5;margin:0 0 18px">${esc(fin)}</p>
    <p style="font-size:12px;color:#6b6776;line-height:1.5;margin:0;border-top:1px solid #e6e2ec;padding-top:12px">${esc(pie.trim()).replace(/\n/g, '<br>')}<br>Este enlace es personal: no lo reenvíes.</p>
  </div></div>`;
  const texto = `${saludo},\n\n${base}\n\n${botones.map(([t, a]) => `${t}: ${url(a)}`).join('\n')}\n\n${fin}\nEste enlace es personal: no lo reenvíes.${pie}`;
  return { asunto, texto, html };
}

// v: vacuna o antiparasitario · p: paciente · t: tutor · cl: clínica. Si la clínica recibe reservas en línea, ofrece el portal.
export function correoVacuna({ v, p, t, cl, app, pie }) {
  const mascota = p.nombre || 'tu mascota', vacuna = v.tipo === 'Vacuna', que = vacuna ? `la vacuna ${v.producto}` : `el ${String(v.tipo).toLowerCase()} (${v.producto})`;
  const llamar = `responde este correo${cl.telefono ? ' o escríbenos al ' + cl.telefono : ''}`;
  const reservar = cl.reservas?.activa ? `Puedes pedir la hora en tu portal: ${app}\nEntra con este mismo correo. Si no encuentras una hora que te sirva, ${llamar}.` : `Para reservar tu hora, ${llamar}.`;
  return { asunto: `Recordatorio: ${mascota} tiene ${vacuna ? 'vacuna' : 'dosis'} mañana`,
    texto: `Hola${t.nombre ? ' ' + t.nombre : ''},\n\nTe recordamos que mañana a ${mascota} le corresponde ${que}.\n\n${reservar}${pie}` };
}
