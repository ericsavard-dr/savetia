// Lista de primeros pasos en la Agenda: lo que conviene dejar listo antes de la primera consulta.
// Cada paso se marca solo con los datos ya guardados. Quien la oculta no la vuelve a ver en ese equipo.
const clave = yo => 'savetia-pasos:' + yo.id;
const oculta = yo => { try { return localStorage.getItem(clave(yo)) === 'oculta'; } catch { return false; } };
const conHorario = p => !!p.agenda_nombre && Object.values(p.horario || {}).some(tramos => tramos?.length);

export function pasos({ yo, clinica, equipo, productos, pacientes, conPrecios }) {
  const firma = { id: 'firma', texto: 'Registra tu firma, RUT y título', ayuda: 'Sin esto no puedes emitir recetas ni órdenes.', listo: !!(yo.firma && yo.rut && yo.titulo) };
  if (yo.rol === 'recepcion') return [];
  if (yo.rol !== 'admin') return [{ id: 'horario', texto: 'Define tu horario de atención', ayuda: 'Así la agenda ofrece tus horas libres.', listo: conHorario(yo) }, firma];
  const atienden = equipo.filter(p => p.activo && p.agenda_nombre);
  return [
    { id: 'clinica', texto: 'Completa los datos de la clínica', ayuda: 'El teléfono y la dirección aparecen en recetas y mensajes.', listo: !!(clinica.telefono && clinica.direccion) },
    { id: 'horario', texto: 'Define el horario de quienes atienden', ayuda: 'Nombre en la agenda y horas de cada profesional.', listo: atienden.length > 0 && atienden.every(conHorario) },
    { ...firma, ayuda: 'Solo si atiendes pacientes. ' + firma.ayuda },
    ...(conPrecios ? [{ id: 'precios', texto: 'Agrega tus servicios con precio', ayuda: 'Se cobran solos desde la consulta.', listo: productos.some(p => p.activo !== false && p.tipo === 'Servicio' && Number(p.precio) > 0) }] : []),
    { id: 'paciente', texto: 'Crea tu primer paciente', ayuda: 'Con su tutor y un teléfono. Si ya tienes una planilla, impórtala en Pacientes.', listo: pacientes > 0 }
  ];
}

// el: la vista de la Agenda. datos: función que reúne lo que usa pasos(). ir: { [id]: función } al tocar cada paso.
export async function mostrarPasos(el, yo, datos, ir) {
  if (yo.rol === 'recepcion' || oculta(yo)) return;
  const lista = pasos(await datos()), faltan = lista.filter(p => !p.listo).length;
  if (!faltan || !el.querySelector('.cab-agenda') || el.querySelector('#primeros-pasos')) return;
  el.insertAdjacentHTML('afterbegin', `<section class="tarjeta" id="primeros-pasos"><div class="fila"><h2 class="crece" style="margin:0">Antes de tu primera consulta</h2>
      <span class="sutil">${lista.length - faltan} de ${lista.length} listos</span><button type="button" class="btn chico sec" id="pasos-ocultar">Ocultar</button></div>
    <div class="lista" style="margin-top:10px">${lista.map(p => `<div class="item"><span class="crece"><b>${p.texto}</b>${p.listo ? '' : `<span class="sutil">${p.ayuda}</span>`}</span>
      ${p.listo ? '<span class="chip confirmada">Listo</span>' : `<button type="button" class="btn chico" data-paso="${p.id}" aria-label="Hacer: ${p.texto}">Hacer</button>`}</div>`).join('')}</div></section>`);
  el.querySelector('#pasos-ocultar').onclick = () => { try { localStorage.setItem(clave(yo), 'oculta'); } catch { /* sin almacenamiento */ } el.querySelector('#primeros-pasos').remove(); };
  el.querySelectorAll('[data-paso]').forEach(b => b.onclick = () => ir[b.dataset.paso]());
}
