// Instrucciones de uso dentro de la app, por nivel de acceso.
import { MOSTRAR_PLANES, VENTAS_CORREO, VENTAS_WHATSAPP } from './config.js';
import { PRECIO, LIMITES, PRUEBA_COMPLETA } from './planes.js';
// Cada tema es una sección plegable: título + pasos cortos. Texto simple, sin tecnicismos.

const sinPlan = s => MOSTRAR_PLANES ? s : s.replace(/ \((plan [^)]*|Clínica plus)\)/g, '');
const T = (titulo, ...lineas) => ({ titulo: sinPlan(titulo), lineas: lineas.map(sinPlan) });

export const NIVELES = {
  admin: { nombre: 'Administrador', intro: 'Estás a cargo de la clínica: ves todo, configuras todo y eres el único que ve el Panel, la Auditoría y los costos.' },
  veterinario: { nombre: 'Veterinario', intro: 'Atiendes pacientes, registras consultas y firmas recetas y órdenes.' },
  recepcion: { nombre: 'Recepción', intro: 'Agendas, registras pacientes y tutores, cobras y atiendes a los clientes. Ves las fichas, pero no firmas recetas.' },
  tutor: { nombre: 'Tutor', intro: 'Ves la salud de tus mascotas, pides horas y hablas con la clínica desde el celular.' },
  vendedor: { nombre: 'Dueño de SaVetia', intro: 'Administras las clínicas clientes y sus planes desde el Panel del vendedor.' }
};

const clp = n => '$' + n.toLocaleString('es-CL');
const equipo = p => LIMITES[p].usuarios === Infinity ? 'sin límite de usuarios' : `hasta ${LIMITES[p].usuarios} usuarios`;
const WHATSAPP = VENTAS_WHATSAPP.replace(/^(56)(9)(\d{4})(\d{4})$/, '+$1 $2 $3 $4');
const falla = ayuda => T('Si algo no funciona',
  'Cierra la app por completo y vuelve a abrirla.',
  'Revisa que tengas internet si es la primera vez que entras en ese equipo.', ayuda);
const FALLA_CLINICA = falla(`Si sigue igual, escríbele a SaVetia por WhatsApp al <b>${WHATSAPP}</b> o a <b>${VENTAS_CORREO}</b>. Si mandas una foto de la pantalla, tapa los datos de tutores.`);

const COMUNES = [
  T('Moverte por la app',
    'En el teléfono, abajo tienes las secciones de siempre y la última que elegiste. <b>Más</b> abre el menú completo y el botón para cerrar sesión.',
    '<b>+ Crear</b> (arriba) sirve desde cualquier pantalla: nueva cita, nuevo paciente, nueva venta, recordatorios o buscar una ficha.',
    'Al volver a abrir la app, parte en la última sección que usaste en ese equipo.'),
  T('Instalar la app en tu equipo',
    'Computador (Chrome o Edge): toca el ícono de instalar en la barra de direcciones.',
    'Android: Chrome → menú ⋮ → <b>Instalar app</b>.',
    'iPhone o iPad: Safari → Compartir → <b>Agregar a inicio</b>.',
    'También puedes usar el programa de Windows o la app de Android que te entregue la clínica.'),
  T('Entrar, recordar la cuenta y salir',
    'Entra con tu correo y contraseña. Deja marcada <b>Recordar mi cuenta en este equipo</b> solo si el equipo es tuyo y tiene clave.',
    'La próxima vez, toca tu cuenta en <b>Entrar como</b>. La ✕ la olvida en ese equipo.',
    '¿Olvidaste la contraseña? Escribe tu correo y toca <b>Olvidé mi contraseña</b>.',
    'Para cambiarla, toca <b>Cambiar contraseña</b>: está en el menú y, en el portal del tutor, al final de la página. Te pedirá la actual.',
    'En un equipo compartido, usa siempre <b>Cerrar sesión</b> al terminar.'),
  T('Trabajar sin internet',
    'La app guarda una copia de los datos en el equipo: puedes seguir trabajando sin señal.',
    'Los cambios se suben solos al volver la conexión. El botón de abajo muestra si hay cambios pendientes.'),
  T('Dictar con la voz',
    'En los campos de texto largo aparece un 🎤. Tócalo, habla y el texto se escribe solo. Tócalo otra vez para parar.',
    'Funciona en Chrome, Edge y Safari. La primera vez, acepta el permiso del micrófono.'),
  falla('Si sigue igual, habla con el administrador de tu clínica.')
];

const AGENDA = T('Agenda y citas',
  'Elige día, semana o mes. Filtra por veterinario con los botones de arriba.',
  '<b>+ Nueva cita</b> o toca una hora libre. Busca el paciente o créalo en el momento.',
  'El recordatorio por correo sale 24 horas antes y trae un botón para confirmar. Si el tutor lo toca, la cita pasa sola a <b>Confirmada</b>.',
  'Toca una cita para confirmarla, moverla, anularla, mandar el recordatorio por WhatsApp o abrir la ficha.',
  'Las reservas de la página web llegan marcadas como <b>Web</b>. El aviso naranjo muestra las horas pedidas desde el portal.',
  '<b>Reservas en línea</b> (Clínica, solo el administrador): los tutores eligen una hora libre y queda en la agenda al instante. También pueden anularla o cambiarla hasta el plazo que definas, y la agenda te avisa. Si aparece <b>Tope de hora</b>, hay dos citas juntas: mueve una y avisa al tutor.');
const PACIENTES = T('Pacientes y tutores',
  '<b>Pacientes</b> → busca por mascota, tutor, teléfono o RUT.',
  '<b>+ Nuevo paciente</b>: datos del tutor y de la mascota. Si el tutor ya existe, búscalo para no duplicarlo.',
  '<b>Importar desde Excel</b> (solo el administrador): trae tutores y mascotas desde una planilla. Revisas todo antes de guardar y puedes deshacerlo.',
  '<b>Eliminar</b>, en la ficha (solo el administrador): borra al paciente y su historial clínico. Los cobros quedan en Caja. Te muestra qué se borra antes de confirmar y no se puede deshacer.',
  '<b>Descargar mis datos en Excel</b> (Clínica → Datos y privacidad, solo el administrador): un archivo con fichas, consultas, vacunas, citas, cobros e inventario. Guárdalo en un lugar seguro.',
  'El correo del tutor es clave: con él recibe recordatorios y entra a su portal.');
const CONSULTA = T('Registrar una consulta',
  'En la ficha, pestaña <b>Consultas</b> → <b>+ Nueva consulta</b>.',
  'Completa motivo, anamnesis, examen físico, peso, temperatura, diagnóstico, tratamiento e indicaciones.',
  'Marca hallazgos en el mapa del cuerpo y el odontograma si aplica.',
  'Elige el servicio a cobrar y toca <b>Guardar</b>.');
const RECETAS = T('Recetas y órdenes',
  'Antes de la primera: registra tu firma, RUT y título en <b>Equipo → Editar</b> (tu cuenta).',
  'En la ficha: <b>Receta</b> u <b>Orden de exámenes</b>. El PDF lleva tu firma y un código QR para verificarlo.',
  '<b>Enviar por correo</b> la manda al tutor o a un laboratorio. Si te equivocas, <b>Anular</b> (no se borra).');
const VACUNAS = T('Vacunas, carnet y exámenes',
  'Pestaña <b>Vacunas y antiparasitarios</b>: registra lo aplicado y la próxima dosis. El tutor recibe el recordatorio.',
  '<b>Carnet</b> descarga el carnet de vacunas en PDF.',
  'Pestaña <b>Viaje (SAG)</b>: qué se pide para salir o entrar a Chile, qué falta en la ficha y el certificado de salud para firmar.',
  'Pestaña <b>Exámenes</b>: adjunta resultados y marca si el tutor puede verlos en su portal.');
const HOSPITAL = T('Hospital y cirugías (plan Profesional)',
  '<b>Hospital</b>: internar, controles de signos vitales y alta.',
  'Cirugías con preoperatorio, monitoreo y consentimiento firmado por el tutor en pantalla.');
const COBRAR = T('Cobrar (plan Básico o superior)',
  'En la ficha toca <b>Cuenta</b>: ves lo cargado en la atención. Agrega lo que falte.',
  'Elige cómo paga y toca <b>Registrar pago</b>. En efectivo, escribe lo <b>Recibido</b> y la app calcula el vuelto.',
  'Si paga con dos medios, cambia el monto y registra cada parte. Con tarjeta, cobra primero en tu máquina.',
  'El efectivo se redondea a la decena, como pide la ley. La boleta conserva el monto exacto.',
  '<b>Caja</b> muestra las cuentas abiertas: al cerrar el día deben quedar en cero.');
const BOLETAS = T('Pagos y boletas (plan Básico o superior)',
  'El administrador elige en <b>Boletas → Cómo cobro</b> qué documentos emite la clínica y agrega su cuenta bancaria o link de pago.',
  '<b>Por emitir</b> muestra los pagos sin boleta. Emítela en el SII o con tu proveedor y anota el folio en la app.',
  'En una cuenta con saldo, <b>Pedir pago</b> abre WhatsApp con el monto y los datos para pagar.');
const PELU = T('Peluquería y presupuestos (plan Profesional)',
  '<b>Peluquería</b>: mueve cada mascota por el tablero (agendado, en proceso, listo, entregado) y avisa por WhatsApp cuando esté lista.',
  '<b>Presupuesto</b> en la ficha: arma, descarga en PDF, manda por WhatsApp o publícalo en el portal para que el tutor lo acepte.');

const ADMIN = [
  T('Configurar la clínica (una sola vez)',
    '<b>Clínica</b>: logo, datos de contacto y minutos por cita.',
    '<b>Equipo → + Invitar</b>: correo y rol de cada persona. Ella crea su cuenta con ese mismo correo.',
    '<b>Equipo → Editar</b> en cada veterinario: nombre en la agenda y horario. Sin eso no recibe citas.',
    '<b>Inventario</b>: productos y servicios con precio; stock mínimo en lo que se descuenta de bodega.'),
  T('Cerrar la agenda',
    '<b>Agenda → Cerrar agenda</b> (al final de la pantalla): para quién, motivo y fechas. En ese tramo no se ofrecen horas en la app ni en la web.'),
  T('Equipo y seguridad',
    'Cuando alguien deja la clínica: <b>Equipo → Editar → desmarcar Cuenta activa</b>. Pierde el acceso al tiro.',
    'Cada persona con su propia cuenta; nunca compartas la tuya.'),
  T('Panel, compras, turnos y auditoría',
    '<b>Panel</b> (plan Básico): ventas, atenciones, cuentas por cobrar, stock bajo y vencimientos.',
    '<b>Compras</b> (Clínica plus): proveedores, sugerido según stock mínimo, órdenes y recepción a bodega.',
    '<b>Turnos</b> (Clínica plus): toca un casillero para asignar; “Copiar semana anterior” ahorra tiempo.',
    '<b>Auditoría</b> (Clínica plus): quién creó, cambió o borró cada registro; exporta a CSV.'),
  T('Clientes: portal, campañas y puntos (plan Profesional)',
    '<b>Clientes → Solicitudes</b>: horas pedidas desde el portal, para agendar.',
    '<b>Campañas</b>: elige un grupo de tutores y mándales un mensaje por WhatsApp.',
    '<b>Fidelización</b>: porcentaje de puntos por compra y canje en la cuenta.'),
  MOSTRAR_PLANES ? T('Tu plan',
    'En <b>Clínica</b>, arriba, ves tu plan y su vigencia. <b>Ver planes</b> muestra qué incluye cada uno.',
    `<b>Prueba completa</b>: todas las funciones por ${PRUEBA_COMPLETA.dias} días, hasta ${PRUEBA_COMPLETA.pacientes} pacientes y ${PRUEBA_COMPLETA.veterinarios} veterinarios, sin costo. Pídela por WhatsApp al ${WHATSAPP} con el nombre de tu clínica.`,
    `Precios al mes, con IVA incluido: ${['Básico', 'Profesional', 'Clínica plus'].map(p => `<b>${p}</b> ${clp(PRECIO[p])}, ${equipo(p)}`).join('; ')}. Pagando 3, 6 o 12 meses puede salir menos.`,
    'Por ahora puedes usar la prueba. Te avisaremos cuando se puedan contratar los planes pagados.',
    'Si pruebas la app y respondes <b>Dar mi opinión</b>, pagas <b>20% menos los primeros 3 meses</b>.',
    'Lo que tiene 🔒 viene en un plan mayor. Al cambiar de plan se activa al tiro y no se pierde nada.')
  : T('Tu prueba',
    'Pruebas SaVetia sin compromiso y por tiempo limitado: todas las funciones, hasta 20 pacientes y 2 veterinarios. Lo que tiene 🔒 se abre al activar tu prueba.',
    '<b>Dar mi opinión</b>, en el menú, abre un cuestionario de 10 preguntas. Puedes corregir tus respuestas después.')
];

const TUTOR = [
  T('Entrar por primera vez',
    'Toca <b>Crear una cuenta</b> con el <b>mismo correo que diste en la clínica</b>. Con otro correo no verás a tus mascotas.',
    'Elige <b>Soy tutor de una mascota</b>.',
    'Abre el correo que te enviamos y toca <b>Entrar a SaVetia</b>. No necesitas código.'),
  T('Qué puedes ver',
    'Datos, peso, próximas citas e historial de consultas de cada mascota.',
    'Vacunas y antiparasitarios, con el carnet en PDF.',
    'Recetas y resultados de exámenes que la clínica comparta.'),
  T('Pedir hora y responder presupuestos',
    '<b>Pedir hora</b>: si tu clínica recibe reservas en línea, elige profesional, día y hora, y queda reservada al instante. Si no, propones día y horario, y la clínica te confirma.',
    '<b>Cambiar</b> o <b>Anular</b>, en tus próximas citas, sirven para las horas que reservaste en línea, hasta el plazo que define la clínica. Para las demás, escríbele.',
    'Si es una urgencia, llama a la clínica.',
    'Presupuestos: revísalos y toca <b>Aceptar</b> o <b>Rechazar</b>.'),
  T('Bianca, tu asistente',
    'Toca <b>Pregúntale a Bianca</b>: te orienta en la app y si tu mascota tiene un síntoma. Puedes hablarle con el 🎤.',
    'Bianca no reemplaza al veterinario. En una urgencia, llama de inmediato a tu clínica.'),
  T('Tus datos',
    '<b>Mis datos</b>: actualiza teléfono, dirección y si quieres recibir novedades.',
    'Solo tú y tu clínica ven la información de tus mascotas.')
];

const VENDEDOR = [
  T('Qué muestra el panel',
    'Clínicas, cuántas pagan e ingreso mensual estimado.',
    'Avisos: planes por vencer y clínicas en prueba que usan la app.',
    'Uso de cada clínica: equipo, pacientes, consultas, citas, documentos y última actividad. Nunca fichas ni datos de tutores.'),
  T('Activar o renovar un plan',
    'La clínica te escribe desde <b>Quiero el plan</b> con el plan, el período y el total.',
    'Mientras no abras las ventas, activa solo <b>Prueba completa</b> o <b>Prueba piloto</b>.',
    'Confirma el pago. Toca el plan de la clínica, elige plan y período pagado: la fecha se calcula sola.',
    'El 20% de los primeros 3 meses, para quien probó y opinó, se descuenta solo al pagar en la app. Si activas el plan a mano, réstalo tú del cobro.',
    '<b>Opiniones de la prueba</b>, al final del panel: qué respondió cada persona. Puedes descargarlas en una planilla.',
    '<b>Guardar</b>: se activa al instante. <b>Prueba completa</b>: todas las funciones por 30 días, hasta 2 veterinarios y 20 pacientes, sin cobro. <b>Prueba piloto</b>: lo mismo con hasta 150 pacientes, para un máximo de 5 clínicas a la vez.'),
  T('Seguridad',
    'Usa esta cuenta solo para el panel y no compartas su contraseña.'),
  T('Caducar o reactivar una clínica',
    '<b>Caducar</b> quita el acceso a todo su equipo y la saca de tu lista. No borra sus datos.',
    'Para devolverle el acceso, abre <b>Caducadas</b>, debajo de la lista, y toca <b>Reactivar</b>.')
];

export function temasDe(nivel) {
  if (nivel === 'admin') return [...ADMIN, AGENDA, PACIENTES, CONSULTA, RECETAS, VACUNAS, COBRAR, BOLETAS, HOSPITAL, PELU, ...COMUNES.slice(0, -1), FALLA_CLINICA];
  if (nivel === 'veterinario') return [AGENDA, PACIENTES, CONSULTA, RECETAS, VACUNAS, HOSPITAL, COBRAR, BOLETAS, ...COMUNES];
  if (nivel === 'recepcion') return [AGENDA, PACIENTES, COBRAR, BOLETAS, PELU, VACUNAS, ...COMUNES];
  if (nivel === 'tutor') return [...TUTOR, COMUNES[1], COMUNES[2], COMUNES.at(-1)];
  if (nivel === 'vendedor') return [...VENDEDOR, COMUNES[2]];
  return COMUNES;
}

// HTML de las instrucciones de un nivel: introducción + temas plegables.
export function htmlInstrucciones(nivel) {
  const n = NIVELES[nivel] || { nombre: '', intro: '' };
  return `<div class="instrucciones">
    <p class="inst-intro"><span class="chip">${n.nombre}</span> ${n.intro}</p>
    ${temasDe(nivel).map((t, i) => `<details${i === 0 ? ' open' : ''}><summary>${t.titulo}</summary><ol>${t.lineas.map(l => `<li>${l}</li>`).join('')}</ol></details>`).join('')}
  </div>`;
}
