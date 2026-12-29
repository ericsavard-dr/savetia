// Viajes con animales: qué pide el SAG para salir de Chile o entrar, según el tipo de animal, y el certificado de salud
// que firma el veterinario particular (modelo del SAG del 14-10-2026). La autorización la da siempre el SAG, no la app.
// Si el SAG cambia sus reglas, se corrige aquí: textos en GUIAS, plazos en revisar() y modelo en generarCertificado().
export const REVISADO = '29 de diciembre de 2026';
const SAG = 'https://www.sag.gob.cl/';
const L = {
  salida: ['Salida de perros y gatos', SAG + 'ambitos-de-accion/salida-de-mascotas-de-chile-perros-y-gatos'],
  retorno: ['Retorno a Chile', SAG + 'ambitos-de-accion/retorno-de-mascotas-perros-y-gatos-que-salieron-desde-chile'],
  paises: ['Requisitos por país', 'https://reqpecuaria.sag.gob.cl/'],
  lineaRM: ['Solicitud en línea: Metropolitana y Antofagasta', 'https://mascotas.sag.gob.cl'],
  linea: ['Solicitud en línea: otras regiones', 'https://cerofilas.sag.gob.cl'],
  modelo: ['Modelo original del SAG (Word)', SAG + 'sites/default/files/Certificado_salud_mascotas_perros_gatos_14102026.docx'],
  registro: ['Registro Nacional de Mascotas', 'https://registratumascota.cl'],
  ingreso: ['Ingreso de perros, gatos y hurones', SAG + 'ambitos-de-accion/ingreso-de-perros-gatos-y-hurones-mascotas-animales-de-compania-tradicionales'],
  resolucion: ['Resolución 3.343 de 2026', SAG + 'sites/default/files/RES_3343_2026%20Version%20DO.pdf'],
  modifica: ['Resolución 5.444, que la modifica', SAG + 'sites/default/files/RES_5444_2026%20Macotas%20modif.pdf'],
  declaracion: ['Declaración jurada de ingreso', SAG + 'ambitos-de-accion/declaracion-jurada-sag-de-ingreso-chile'],
  aves: ['Ingreso de aves de compañía', SAG + 'ambitos-de-accion/ingreso-de-aves-de-compania'],
  otros: ['Ingreso de otras mascotas', SAG + 'ambitos-de-accion/ingreso-de-otros-animales-mascotas-o-de-compania-no-tradicionales'],
  zoo: ['Ingreso para exhibición o zoológico', SAG + 'ambitos-de-accion/ingreso-de-ejemplares-para-exhibicion-o-zoologico-mamiferos-aves-y-otras-especies'],
  fauna: ['Formulario de internación de fauna exótica (Word)', SAG + 'sites/default/files/formulario_internacion_fauna_exotica.docx'],
  cites: ['CITES en el SAG', SAG + 'ambitos-de-accion/convencion-cites'],
  citesSalida: ['Solicitud CITES de exportación (Word)', SAG + 'sites/default/files/formulario_solicitud_exportacion-reexportacion_2.doc'],
  oficinas: ['Oficinas del SAG', SAG + 'directorio-de-oficinas']
};

export const CLASES = { pg: 'Perro o gato', huron: 'Hurón', ave: 'Ave', otro: 'Conejo, roedor, reptil u otra mascota', silvestre: 'Animal silvestre o de zoológico' };
export const claseDe = especie => ({ Perro: 'pg', Gato: 'pg', 'Hurón': 'huron', Ave: 'ave', 'Fauna silvestre': 'silvestre' })[especie] || 'otro';

const FAUNA = 'Permiso de internación de fauna silvestre exótica del SAG, cuando la especie lo requiere. Pueden tardar hasta 60 días hábiles en responder.';
const CITES = 'Permiso CITES si la especie está protegida por ese convenio (por ejemplo, muchos loros y tortugas).';
const SALIDA_OTROS = {
  pasos: ['Los requisitos dependen del país de destino y de la especie. Empieza con meses de anticipación.',
    'Pregunta al consulado o a la autoridad veterinaria del destino qué certificado y exámenes exige.',
    'Lleva esa respuesta a una oficina del SAG para saber si pueden certificarla y en qué plazo.',
    'Si la especie está protegida por CITES, pide el permiso de exportación en la oficina regional del SAG antes de comprar el pasaje. Tendrás que acreditar el origen legal del animal.'],
  links: ['paises', 'citesSalida', 'cites', 'oficinas']
};
const GUIAS = {
  sale: {
    pg: { pasos: ['Revisa lo que exige el país de destino. Algunos piden trámites con meses de anticipación.',
      'El veterinario examina al animal y firma el certificado de salud.',
      'Con ese certificado y los respaldos originales de las vacunas, el tutor pide al SAG el Certificado Zoosanitario de Exportación. Cuesta 0,41 UTM por la primera mascota y puede demorar de 3 a 5 días hábiles.',
      'Para volver a Chile con ese mismo certificado: dentro de 60 días desde su emisión, con microchip o tatuaje y la antirrábica vigente.'],
    links: ['salida', 'paises', 'lineaRM', 'linea', 'registro', 'retorno', 'modelo'] },
    huron: SALIDA_OTROS, ave: SALIDA_OTROS, otro: SALIDA_OTROS,
    silvestre: { pasos: [...SALIDA_OTROS.pasos, 'Si es de un zoológico o centro, ten a mano su inscripción en el Registro Nacional de Tenedores de Fauna Silvestre.'], links: SALIDA_OTROS.links }
  },
  entra: {
    pg: { pasos: ['El certificado para entrar lo emite la autoridad veterinaria del país de origen, no una clínica en Chile. Desde la Unión Europea también sirve su pasaporte de mascotas.',
      'Debe incluir un examen clínico hecho dentro de los 10 días previos a su emisión.',
      'Antiparasitario interno y externo entre 5 y 30 días antes de su emisión, con producto, principio activo y dosis.',
      'Vale 10 días desde su emisión, ampliables hasta 5 más según el viaje. Debe venir en español y en el idioma del país de origen o en inglés.',
      'Si salió de Chile hace menos de 60 días, puede volver con el certificado de exportación del SAG, con la antirrábica vigente y microchip o tatuaje.'],
    links: ['ingreso', 'resolucion', 'modifica', 'retorno', 'declaracion'] },
    huron: { pasos: ['Certificado de la autoridad veterinaria del país de origen, con examen clínico, antiparasitarios y los mismos plazos que perros y gatos.',
      'Debe estar esterilizado y tener una vacuna antirrábica indicada para hurones.', 'Resolución del SAG que autoriza internar fauna silvestre exótica. Pueden tardar hasta 60 días hábiles en responder.',
      'No puede volver a Chile solo con el certificado de exportación, como los perros y gatos.'], links: ['ingreso', 'resolucion', 'fauna', 'oficinas'] },
    ave: { pasos: ['Certificado de la autoridad veterinaria del país de origen. Ese país debe estar libre de influenza aviar y enfermedad de Newcastle.',
      'Identificación individual (anillo o microchip) y 90 días o más en cautiverio antes del embarque. No puede estar vacunada contra influenza aviar.',
      'Cuarentena de 21 días antes del embarque, con exámenes negativos y antiparasitarios.', 'Solo entra por el aeropuerto de Santiago y hace otros 21 días de cuarentena en la estación del SAG en Lo Aguirre.', FAUNA, CITES],
    links: ['aves', 'fauna', 'cites', 'oficinas'] },
    otro: { pasos: ['Certificado sanitario original del país de origen, en español y en su idioma o en inglés, según el protocolo acordado entre ese país y el SAG.',
      'Pide el protocolo al SAG con al menos dos meses de anticipación (propec@sag.gob.cl). No todos los países tienen uno para cada especie.', FAUNA, CITES], links: ['otros', 'fauna', 'cites', 'oficinas'] },
    silvestre: { pasos: ['Certificado del servicio veterinario del país de origen, acordado antes con el SAG. Pídelo con al menos 3 meses de anticipación (propec@sag.gob.cl).',
      FAUNA, CITES, 'Si es para exhibición, quien lo recibe debe estar inscrito antes en el Registro Nacional de Tenedores de Fauna Silvestre. El SAG puede revisar las instalaciones.'], links: ['zoo', 'fauna', 'cites', 'oficinas'] }
  }
};

const DIA = 864e5, utc = f => Date.parse(f + 'T00:00Z');
export const mas = (f, n) => new Date(utc(f) + n * DIA).toISOString().slice(0, 10);
const entre = (a, b) => Math.round((utc(b) - utc(a)) / DIA);
const llano = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const ultima = l => [...l].sort((a, b) => b.fecha.localeCompare(a.fecha));
const esRabia = v => v.tipo === 'Vacuna' && /rabi|rabic/.test(llano(v.producto));
const esPoli = v => v.tipo === 'Vacuna' && !esRabia(v) && /triple|cuadruple|quintuple|sextuple|septuple|octuple|polivalente|felocell|dhpp|da2pp|vanguard/.test(llano(v.producto));
const UE = /^(alemania|austria|belgica|bulgaria|chipre|croacia|dinamarca|eslovaquia|eslovenia|espana|estonia|finlandia|francia|grecia|hungria|irlanda|italia|letonia|lituania|luxemburgo|malta|paises bajos|holanda|polonia|portugal|republica checa|chequia|rumania|suecia)$/;
const EQUINOCOCO = /^(finlandia|irlanda|irlanda del norte|reino unido|inglaterra|escocia|gales|malta|noruega)$/;

// Compara la ficha con los plazos. estado: ok (está), falta, ojo (hay que revisarlo). Las fechas son AAAA-MM-DD.
export function revisar({ paciente: p, vacunas = [], sentido = 'sale', clase = claseDe(p.especie), fecha, pais = '', hoy, corta = f => f }) {
  if (clase !== 'pg' && !(clase === 'huron' && sentido === 'entra')) return [];
  const viaje = fecha || hoy, dest = llano(pais).trim(), r = [], pon = (estado, titulo, texto) => r.push({ estado, titulo, texto });
  if (fecha && fecha < hoy) pon('ojo', 'Fecha', 'La fecha del viaje ya pasó.');
  if (p.chip) pon('ok', 'Microchip', p.chip);
  else if (sentido === 'entra') pon('falta', 'Microchip', 'Para entrar a Chile debe tener microchip o tatuaje.');
  else pon(UE.test(dest) ? 'falta' : 'ojo', 'Microchip', UE.test(dest) ? 'La Unión Europea lo exige, puesto antes de la antirrábica o el mismo día.' : 'No está en la ficha. Lo piden muchos países y sirve para volver a Chile con el mismo certificado.');

  const rab = ultima(vacunas.filter(v => esRabia(v) && v.fecha <= viaje)), v = rab[0], previa = rab[1];
  if (!v) pon('falta', 'Antirrábica', 'No hay una registrada en la ficha.');
  else {
    const primera = !previa || !previa.proxima || previa.proxima < v.fecha, dias = entre(v.fecha, viaje), cuando = `Aplicada el ${corta(v.fecha)}`;
    if (v.proxima && v.proxima < viaje) pon('falta', 'Antirrábica', `${cuando}. Vence el ${corta(v.proxima)}, antes del viaje.`);
    else if (!v.proxima) pon('ojo', 'Antirrábica', `${cuando}, pero sin fecha de vigencia. Complétala en Vacunas.`);
    else if (primera && dias < 21) { const exige = sentido === 'entra' || UE.test(dest); pon(exige ? 'falta' : 'ojo', 'Antirrábica', `${cuando}. Si es su primera dosis o la anterior estaba vencida, ${exige ? 'deben pasar' : 'el país puede exigir que pasen'} 21 días: desde el ${corta(mas(v.fecha, 21))}.`); }
    else pon('ok', 'Antirrábica', `${cuando}, vigente hasta el ${corta(v.proxima)}.`);
    if (primera && (sentido === 'entra' || UE.test(dest)) && dias >= 21) pon('ojo', 'Dosis anterior', 'La ficha no muestra una dosis anterior vigente. Si existe, adjunta ese certificado.');
  }
  if (sentido === 'entra') { if (clase === 'huron') pon(p.esterilizado ? 'ok' : 'falta', 'Esterilización', p.esterilizado ? 'Registrada en la ficha.' : 'Los hurones deben entrar esterilizados.'); return r; }

  const poli = ultima(vacunas.filter(x => esPoli(x) && x.fecha <= viaje))[0], nombre = p.especie === 'Gato' ? 'Triple felina' : 'Séxtuple u óctuple';
  if (!poli) pon('falta', nombre, 'No hay una registrada en la ficha.');
  else if (poli.proxima && poli.proxima < viaje) pon('falta', nombre, `${poli.producto}: vence el ${corta(poli.proxima)}, antes del viaje.`);
  else pon(poli.proxima ? 'ok' : 'ojo', nombre, `${poli.producto}, aplicada el ${corta(poli.fecha)}${poli.proxima ? '' : ', sin fecha de vigencia'}.`);
  for (const t of ['interno', 'externo']) {
    const a = ultima(vacunas.filter(x => x.tipo === 'Antiparasitario ' + t && x.fecha <= viaje))[0];
    if (!a) pon('falta', 'Antiparasitario ' + t, 'No hay uno registrado en la ficha.');
    else if (a.proxima && a.proxima < viaje) pon('falta', 'Antiparasitario ' + t, `${a.producto}: toca repetirlo el ${corta(a.proxima)}, antes del viaje.`);
    else pon(a.proxima ? 'ok' : 'ojo', 'Antiparasitario ' + t, `${a.producto}, aplicado el ${corta(a.fecha)}. Revisa el plazo que pide el país.`);
  }
  if (p.especie === 'Perro' && EQUINOCOCO.test(dest)) pon('ojo', 'Equinococo', 'Este destino puede pedir un tratamiento contra Echinococcus entre 24 y 120 horas antes.');
  if (p.nacimiento && entre(p.nacimiento, viaje) < 122) pon('ojo', 'Edad', 'Tendrá menos de 4 meses. El SAG pide consultar antes en una de sus oficinas.');
  if (fecha && fecha >= hoy) { const desde = mas(fecha, -10); pon(desde > hoy ? 'ojo' : 'ok', 'Examen y certificado', desde > hoy ? `Hazlo desde el ${corta(desde)}: vale si se firma dentro de los 10 días previos al viaje.` : 'Ya estás dentro de los 10 días previos al viaje.'); }
  else if (!fecha) pon('ojo', 'Examen y certificado', 'Indica la fecha del viaje para calcular desde cuándo hacerlo.');
  return r;
}

// Enfermedades del anexo del SAG para cada especie. Las marcadas por defecto salen del nombre de la vacuna; el veterinario las confirma.
const ENF = { Perro: ['Distemper o moquillo canino', 'Adenovirus / hepatitis', 'Leptospira L. canicola e icterohaemorrhagiae', 'Parvovirus', 'Parainfluenza', 'Coronavirus'], Gato: ['Panleucopenia', 'Rinotraqueítis', 'Calicivirus'] };
const cubre = (producto, especie) => { const n = llano(producto); return especie === 'Gato' ? (/triple|cuadruple|quintuple/.test(n) ? ENF.Gato : []) : /octuple/.test(n) ? ENF.Perro : /sextuple/.test(n) ? ENF.Perro.slice(0, 5) : []; };
const TIPOS = ['', 'Inactivada', 'Viva', 'Modificada', 'Mixta'];
const CONFIRMA = ['Se encuentra clínicamente sano al examen físico y apto para el viaje, sin presentar tumoraciones, heridas frescas o en proceso de cicatrización, ni signos de enfermedades infectocontagiosas, cuarentenables o transmisibles.',
  'Al examen físico no se observa presencia de parásitos externos; asimismo, se han verificado los antecedentes de desparasitación interna y externa consignados en el anexo correspondiente.'];

export function datosCertificado({ paciente: p, tutor: t = {}, vacunas = [], peso, vet = {}, clinica = {}, viaje = {}, hoy }) {
  const hasta = l => ultima(l.filter(x => x.fecha <= hoy))[0] || {};
  const rab = hasta(vacunas.filter(esRabia)), poli = hasta(vacunas.filter(esPoli)), ai = hasta(vacunas.filter(x => x.tipo === 'Antiparasitario interno')), ae = hasta(vacunas.filter(x => x.tipo === 'Antiparasitario externo'));
  const s = x => x == null ? '' : String(x), c = cubre(poli.producto, p.especie);
  return { nombre: s(p.nombre), especie: s(p.especie), raza: s(p.raza), sexo: s(p.sexo), repro: p.esterilizado ? 'Esterilizado/a' : '', nacimiento: s(p.nacimiento), color: s(p.color), peso: s(peso).replace('.', ','), chip: s(p.chip), chip_fecha: '', chip_sitio: '', pasaporte: '',
    r_nombre: s(t.nombre), r_rut: s(t.rut), r_telefono: s(t.telefono), r_correo: s(t.correo), r_direccion: s(t.direccion), r_comuna: '', r_region: '', pais: s(viaje.pais), transito: '', fecha: s(viaje.fecha),
    medio: '', modalidad: '', vuelo: '', patente: '', empresa: '', pasos: '',
    v_nombre: s(vet.nombre), v_correo: s(vet.correo || clinica.correo), v_rut: s(vet.rut), v_telefono: s(vet.telefono || clinica.telefono), v_direccion: s(clinica.direccion), v_comuna: s(clinica.ciudad), v_region: '', inspeccion: s(hoy),
    canil: '', camas: '', observaciones: '', obs_anexo: '',
    rab_nombre: s(rab.producto), rab_tipo: '', rab_lab: '', rab_lote: s(rab.lote), rab_fecha: s(rab.fecha), rab_vence: s(rab.proxima), rab_cert: '',
    poli_nombre: s(poli.producto), poli_tipo: '', poli_lab: '', poli_lote: s(poli.lote), poli_fecha: s(poli.fecha), poli_vence: s(poli.proxima),
    ...Object.fromEntries((ENF[p.especie] || []).map((e, i) => ['enf' + i, c.includes(e) ? 'si' : ''])),
    ...Object.fromEntries([['ai', ai], ['ae', ae]].flatMap(([k, a]) => [[k + '_nombre', s(a.producto)], [k + '_lab', ''], [k + '_principio', ''], [k + '_lote', s(a.lote)], [k + '_dosis', ''], [k + '_via', ''], [k + '_fecha', s(a.fecha)], [k + '_hora', ''], [k + '_vence', s(a.proxima)]])) };
}

export async function generarCertificado(d) {
  const { jsPDF } = await import('./vendor/pdf.js');
  const pdf = new jsPDF({ unit: 'mm', format: 'letter' });
  const W = 215.9, H = 279.4, M = 14, A = W - 2 * M, verde = [31, 109, 85], suave = [234, 243, 239], gris = [95, 92, 106], tinta = [22, 32, 43];
  const fc = f => f ? f.split('-').reverse().join('-') : '';
  let y = 0;
  const encabezar = () => { pdf.setFont('helvetica', 'bold').setFontSize(7.5).setTextColor(...verde).text('USO EXCLUSIVO DE MÉDICOS VETERINARIOS EN EJERCICIO PRIVADO', W / 2, 9, { align: 'center' });
    pdf.setFont('helvetica', 'normal').setFontSize(7).text(pdf.splitTextToSize('Este documento no reemplaza el Certificado Zoosanitario de Exportación emitido por el Servicio Agrícola y Ganadero (SAG) para la salida o el retorno de mascotas a Chile.', A), W / 2, 12.5, { align: 'center' }); y = 20; };
  const pagina = () => { pdf.addPage(); encabezar(); };
  const cabe = h => { if (y + h > H - 16) pagina(); };
  const titulo = (n, t) => { cabe(16); y += 2; pdf.setFillColor(...suave).setDrawColor(170, 185, 180).setLineWidth(0.2).rect(M, y, A, 6, 'FD'); pdf.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...verde).text(String(n), M + 2, y + 4.2).setTextColor(...tinta).text(t, M + 9, y + 4.2); y += 6; };
  const nota = (t, tam = 7.5) => { pdf.setFont('helvetica', 'normal').setFontSize(tam); const l = pdf.splitTextToSize(t, A), h = l.length * tam * 0.42; cabe(h + 2); pdf.setTextColor(...gris).text(l, M, y + 3.4); y += h + 2; };
  // Celdas con su etiqueta. Lo que queda vacío muestra una línea para completar a mano.
  const fila = celdas => {
    const w = A / celdas.length; pdf.setFontSize(8.5);
    const c = celdas.map(([e, v]) => { pdf.setFont('helvetica', 'normal'); return { e: pdf.setFontSize(7).splitTextToSize(e, w - 4), v: v ? pdf.setFontSize(9).splitTextToSize(String(v), w - 4) : [] }; });
    const h = Math.max(...c.map(x => x.e.length * 3 + Math.max(1, x.v.length) * 4 + 2.4)); cabe(h);
    c.forEach((x, i) => { const x0 = M + i * w; pdf.setDrawColor(200, 200, 210).setLineWidth(0.2).rect(x0, y, w, h);
      pdf.setFont('helvetica', 'normal').setFontSize(7).setTextColor(...gris).text(x.e, x0 + 2, y + 3);
      const vy = y + x.e.length * 3 + 3.4;
      if (x.v.length) pdf.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...tinta).text(x.v, x0 + 2, vy); }); y += h;
  };
  const marca = (ops, v) => ops.map(o => `[${o === v ? 'X' : '  '}] ${o}`).join('   ');
  const tabla = (cols, filas) => {
    const pinta = (celdas, cab) => { const l = celdas.map((t, i) => pdf.setFont('helvetica', cab ? 'bold' : 'normal').setFontSize(7).splitTextToSize(String(t || ''), cols[i][1] - 2)), h = Math.max(cab ? 6 : 8, ...l.map(x => x.length * 3 + 2.4)); cabe(h);
      let x = M; l.forEach((t, i) => { if (cab) pdf.setFillColor(...verde).rect(x, y, cols[i][1], h, 'F'); pdf.setDrawColor(200, 200, 210).rect(x, y, cols[i][1], h); pdf.setFont('helvetica', cab ? 'bold' : 'normal').setFontSize(7).setTextColor(...(cab ? [255, 255, 255] : tinta)).text(t, x + 1, y + 3.4); x += cols[i][1]; }); y += h; };
    pinta(cols.map(c => c[0]), true); filas.forEach(f => pinta(f));
  };
  encabezar();
  pdf.setFont('helvetica', 'bold').setFontSize(12).setTextColor(...tinta).text(['CERTIFICADO DE SALUD DE PERROS O GATOS PARA SOLICITAR', 'CERTIFICADO ZOOSANITARIO DE EXPORTACIÓN'], W / 2, y + 4, { align: 'center' }).setFontSize(10).setTextColor(...verde).text('PERROS Y GATOS', W / 2, y + 14.5, { align: 'center' }); y += 16;
  titulo(1, 'Información del animal de compañía');
  fila([['Nombre', d.nombre], ['Especie', d.especie]]); fila([['Raza', d.raza], ['Sexo', d.sexo]]);
  fila([['Condición reproductiva', marca(['Entero/a', 'Esterilizado/a'], d.repro)], ['Fecha de nacimiento (si se desconoce, edad aproximada)', fc(d.nacimiento)]]);
  fila([['Color del pelaje', d.color], ['Peso (kg)', d.peso]]); fila([['Número de microchip *', d.chip], ['Fecha de implantación o lectura', fc(d.chip_fecha)]]);
  fila([['Sitio anatómico de implantación del microchip', d.chip_sitio], ['N.° de pasaporte (UE, si aplica)', d.pasaporte]]);
  nota('* El microchip debe consignarse cuando lo exige el país al que viaja y cuando corresponda para el retorno a Chile.', 7);
  titulo(2, 'Información de la persona responsable y del viaje');
  fila([['Nombre y apellidos', d.r_nombre], ['RUT/RUN/Pasaporte', d.r_rut]]); fila([['Teléfono', d.r_telefono], ['Correo electrónico', d.r_correo]]); fila([['Dirección', d.r_direccion], ['Comuna', d.r_comuna]]);
  fila([['Región', d.r_region], ['País al que viaja', d.pais]]); fila([['País(es) de tránsito', d.transito], ['Fecha prevista de viaje', fc(d.fecha)]]);
  fila([['Medio de transporte', marca(['Aéreo', 'Terrestre', 'Marítimo'], d.medio)], ['Modalidad', marca(['Particular', 'Público/comercial'], d.modalidad)]]);
  fila([['N.° de vuelo / nave', d.vuelo], ['Patente del vehículo', d.patente]]); fila([['Empresa transportista (si aplica)', d.empresa], ['Paso(s) fronterizo(s) (si aplica)', d.pasos]]);
  nota('La persona responsable corresponde a quien realizará el viaje con el animal. Si no es el propietario o tutor, debe portar una autorización simple del propietario.', 7);
  titulo(3, 'Evaluación del estado de salud');
  nota('El médico veterinario que suscribe certifica que el animal de compañía (perro o gato):', 8.5); CONFIRMA.forEach(t => nota('•  ' + t, 8.5));
  cabe(46); titulo(4, 'Datos del médico veterinario que firma el documento');
  fila([['Nombre y apellidos', d.v_nombre], ['Correo electrónico', d.v_correo]]); fila([['RUN/RUT', d.v_rut], ['Teléfono', d.v_telefono]]); fila([['Dirección', d.v_direccion], ['Comuna', d.v_comuna]]); fila([['Región', d.v_region], ['Fecha de inspección física', fc(d.inspeccion)]]);
  nota('La inspección física debe efectuarse con la anticipación exigida por el país al que viaja. Cuando corresponda, considerar 10 días antes de la fecha de viaje; para perros con destino a Reino Unido, Finlandia, Noruega o Malta, verificar además las exigencias específicas aplicables entre 24 y 120 horas antes del viaje.', 7);
  nota('Adjunte la información sanitaria y los respaldos correspondientes al anexo de la especie.', 7);
  titulo(5, 'Observaciones sanitarias relevantes');
  fila([['Condición del canil/contenedor de transporte (si aplica)', marca(['Lavado', 'Desinfectado', 'No aplica'], d.canil)], ['Camas y materiales', marca(['Sin camas/materiales similares', 'No aplica'], d.camas)]]);
  fila([['Observaciones', d.observaciones]]);
  cabe(34); y += 26; pdf.setDrawColor(...tinta).setLineWidth(0.3).line(W / 2 - 38, y, W / 2 + 38, y); pdf.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...tinta).text('Firma y timbre del médico veterinario', W / 2, y + 4.5, { align: 'center' });

  pagina(); const gato = d.especie === 'Gato';
  pdf.setFont('helvetica', 'bold').setFontSize(12).setTextColor(...verde).text([`ANEXO ${gato ? 1 : 2}`, `Programa de vacunación y desparasitación para ${gato ? 'FELINOS' : 'CANINOS'}`], W / 2, y + 4, { align: 'center' }); y += 13;
  nota(`Animal: ${d.nombre}${d.chip ? ' · Microchip ' + d.chip : ''}`, 9);
  nota('Complete los antecedentes sanitarios aplicables y adjunte los respaldos originales correspondientes. Cuando exista etiqueta adhesiva de la vacuna, adjúntela; en su defecto, indique el número de serie/lote y acompañe el respaldo documental.');
  titulo(1, 'Vacunación');
  const vac = k => [d[k + '_nombre'], d[k + '_tipo'], d[k + '_lab'], d[k + '_lote'], fc(d[k + '_fecha']), fc(d[k + '_vence'])];
  tabla([['Vacuna', 36], ['Nombre de la vacuna', 32], ['Tipo de vacuna *', 21], ['Laboratorio', 24], ['N.° serie/lote', 20], ['Fecha vacunación', 18], ['Vigencia / vencimiento', 18], ['N.° cert. antirrábica **', 18.9]],
    [...ENF[d.especie].map((e, i) => [e, ...(d['enf' + i] ? vac('poli') : ['', '', '', '', '', '']), 'No aplica']), ['Antirrábica', ...vac('rab'), d.rab_cert]]);
  y += 1; nota('* Tipo de vacuna: indicar, según corresponda, inactivada, viva, modificada o mixta.');
  nota('** Para la vacuna antirrábica, indicar el número del certificado de vacunación. La vacunación debe estar respaldada por el certificado original vigente. Para acreditar que el animal no es primovacunado, adjuntar también el certificado anterior cuando corresponda.');
  nota('En animales primovacunados contra la rabia, considerar el plazo de 21 días antes del ingreso al país al que viaja, cuando este requisito resulte aplicable. Para viajes a la Unión Europea, la vacunación antirrábica debe haberse aplicado después de la implantación o lectura del microchip.');
  titulo(2, 'Desparasitación');
  const des = k => ['nombre', 'lab', 'principio', 'lote', 'dosis', 'via'].map(c => d[`${k}_${c}`]).concat(fc(d[k + '_fecha']), d[k + '_hora'], fc(d[k + '_vence']));
  tabla([['Tipo', 14], ['Nombre comercial', 26], ['Laboratorio', 22], ['Principio activo', 28], ['Lote', 17], ['Dosis aplicada', 18], ['Vía de administración', 21], ['Fecha de aplicación', 17], ['Hora', 9.9], ['Vigencia', 15]], [['Interna', ...des('ai')], ['Externa', ...des('ae')]]);
  y += 1; nota('Para perros con destino a Finlandia, Reino Unido, Irlanda, Malta o Noruega, verificar si corresponde aplicar un tratamiento antiparasitario efectivo contra Echinococcus multilocularis y cumplir el plazo exigido por el país. Cuando corresponda, considerar su aplicación entre 24 y 120 horas antes del viaje.');
  nota('Si el médico veterinario que firma este certificado no administró la vacuna o el tratamiento antiparasitario, debe adjuntar los respaldos documentales originales que verificó.');
  cabe(24); fila([['Observaciones sanitarias relevantes', d.obs_anexo]]);
  const n = pdf.getNumberOfPages();
  for (let i = 1; i <= n; i++) { pdf.setPage(i); pdf.setFont('helvetica', 'normal').setFontSize(7).setTextColor(...gris).text('Preparado con SaVetia según el modelo publicado por el SAG (14-10-2026). Válido solo con firma y timbre del médico veterinario.', M, H - 8).text(`${i} / ${n}`, W - M, H - 8, { align: 'right' }); }
  return pdf;
}

// ---- Pantallas ----
const enlaces = (ks, esc) => ks.map(k => `<a class="btn chico sec" href="${esc(L[k][1])}" target="_blank" rel="noopener">${esc(L[k][0])}</a>`).join('');
const ICONO = { ok: ['✓', 'Listo'], falta: ['✕', 'Falta'], ojo: ['!', 'Revisar'] };

// Pestaña «Viaje» de la ficha. guardado: { leer(), guardar(x) } recuerda el viaje en este equipo mientras se prepara.
export function pintarViaje(caja, o) {
  const { paciente: p, vacunas, esc, fechaCorta, hoy, guardado } = o;
  const g = { sentido: 'sale', clase: claseDe(p.especie), fecha: '', pais: '', ...guardado.leer() };
  const op = (lista, sel) => lista.map(([v, t]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${esc(t)}</option>`).join('');
  caja.innerHTML = `<form class="tarjeta grid-2" id="f-viaje"><label>Viaje<select name="sentido">${op([['sale', 'Sale de Chile'], ['entra', 'Entra a Chile']], g.sentido)}</select></label>
      <label>Tipo de animal<select name="clase">${op(Object.entries(CLASES), g.clase)}</select></label>
      <label><span id="t-pais"></span><input name="pais" value="${esc(g.pais)}" maxlength="60"></label><label>Fecha del viaje<input type="date" name="fecha" value="${esc(g.fecha)}"></label></form><div id="viaje-res"></div>`;
  const f = caja.querySelector('form'), res = caja.querySelector('#viaje-res');
  f.onsubmit = e => e.preventDefault();
  const pintar = () => {
    for (const k of ['sentido', 'clase', 'fecha', 'pais']) g[k] = f.elements[k].value.trim();
    caja.querySelector('#t-pais').textContent = g.sentido === 'sale' ? 'País de destino' : 'País de origen';
    const guia = GUIAS[g.sentido][g.clase], lista = revisar({ paciente: p, vacunas, ...g, hoy, corta: fechaCorta }), cert = g.sentido === 'sale' && g.clase === 'pg' && ENF[p.especie];
    res.innerHTML = `${lista.length ? `<h2>En la ficha de ${esc(p.nombre)}</h2><ul class="viaje-lista">${lista.map(x => `<li class="${x.estado}"><i aria-hidden="true">${ICONO[x.estado][0]}</i><span><b>${esc(x.titulo)} <small>${ICONO[x.estado][1]}</small></b>${esc(x.texto)}</span></li>`).join('')}</ul>` : ''}
      ${cert ? (o.puedeFirmar ? '<button class="btn" id="certificado">Preparar certificado de salud</button>' : '<p class="sutil">El certificado de salud lo prepara y firma un veterinario.</p>') : ''}
      <h2>Qué hacer</h2><ol class="viaje-pasos">${guia.pasos.map(x => `<li>${esc(x)}</li>`).join('')}</ol><div class="fila">${enlaces(guia.links, esc)}</div>
      <p class="sutil">Información del SAG revisada el ${REVISADO}. Puede cambiar: confírmala antes de viajar. La autorización la entrega el SAG, no la clínica.</p>`;
    res.querySelector('#certificado')?.addEventListener('click', () => dialogoCertificado({ ...o, viaje: g }));
  };
  f.oninput = () => { pintar(); guardado.guardar({ ...guardado.leer(), ...g }); };
  pintar();
}

function dialogoCertificado(o) {
  const { paciente: p, esc, dialogo, avisar, guardado } = o, base = datosCertificado(o), cambios = guardado.leer().form || {}, d = { ...base, ...cambios };
  const c = (k, t, extra = '') => `<label>${t}<input name="${k}" value="${esc(d[k])}" ${extra}></label>`, fe = (k, t) => c(k, t, 'type="date"');
  const sel = (k, t, ops) => `<label>${t}<select name="${k}">${ops.map(x => `<option value="${esc(x)}"${x === d[k] ? ' selected' : ''}>${esc(x || 'Sin indicar')}</option>`).join('')}</select></label>`;
  const vac = (k, t) => `<h3 class="ancho">${t}</h3>${c(k + '_nombre', 'Nombre de la vacuna')}${sel(k + '_tipo', 'Tipo', TIPOS)}${c(k + '_lab', 'Laboratorio')}${c(k + '_lote', 'N.° de serie o lote')}${fe(k + '_fecha', 'Fecha de vacunación')}${fe(k + '_vence', 'Vigente hasta')}`;
  const des = (k, t) => `<h3 class="ancho">${t}</h3>${c(k + '_nombre', 'Nombre comercial')}${c(k + '_lab', 'Laboratorio')}${c(k + '_principio', 'Principio activo')}${c(k + '_lote', 'Lote')}${c(k + '_dosis', 'Dosis aplicada')}${c(k + '_via', 'Vía')}${fe(k + '_fecha', 'Fecha')}${c(k + '_hora', 'Hora', 'type="time"')}${fe(k + '_vence', 'Vigente hasta')}`;
  const sec = (t, h, abierta) => `<details class="ancho"${abierta ? ' open' : ''}><summary>${t}</summary><div class="grid-2">${h}</div></details>`;
  dialogo(`<h2>Certificado de salud de ${esc(p.nombre)}</h2><p class="sutil">Sigue el modelo del SAG. Lo que dejes vacío queda en blanco para completarlo a mano. Lo que escribas aquí no cambia la ficha.</p><form id="f-cert" class="viaje-cert">
    ${sec('Animal', c('nombre', 'Nombre') + c('raza', 'Raza') + sel('sexo', 'Sexo', ['', 'Macho', 'Hembra']) + sel('repro', 'Condición reproductiva', ['', 'Entero/a', 'Esterilizado/a']) + fe('nacimiento', 'Nacimiento') + c('color', 'Color del pelaje') + c('peso', 'Peso (kg)', 'inputmode="decimal"') + c('chip', 'Microchip') + fe('chip_fecha', 'Fecha de implantación o lectura') + c('chip_sitio', 'Sitio del microchip') + c('pasaporte', 'Pasaporte UE, si tiene'), true)}
    ${sec('Persona que viaja con el animal', c('r_nombre', 'Nombre y apellidos') + c('r_rut', 'RUT o pasaporte') + c('r_telefono', 'Teléfono') + c('r_correo', 'Correo') + c('r_direccion', 'Dirección') + c('r_comuna', 'Comuna') + c('r_region', 'Región') + '<p class="ancho sutil">Si no es el tutor, debe llevar una autorización simple del propietario.</p>')}
    ${sec('Viaje', c('pais', 'País de destino') + fe('fecha', 'Fecha del viaje') + c('transito', 'Países de tránsito') + sel('medio', 'Medio', ['', 'Aéreo', 'Terrestre', 'Marítimo']) + sel('modalidad', 'Modalidad', ['', 'Particular', 'Público/comercial']) + c('vuelo', 'N.° de vuelo o nave') + c('patente', 'Patente') + c('empresa', 'Empresa transportista') + c('pasos', 'Pasos fronterizos'))}
    ${sec('Vacunas', vac('rab', 'Antirrábica') + c('rab_cert', 'N.° de certificado antirrábica') + vac('poli', p.especie === 'Gato' ? 'Triple felina' : 'Séxtuple u óctuple') + `<fieldset class="ancho"><legend>Esta vacuna cubre (confírmalo en su etiqueta)</legend>${ENF[p.especie].map((e, i) => `<label class="check"><input type="checkbox" name="enf${i}" value="si"${d['enf' + i] ? ' checked' : ''}> ${esc(e)}</label>`).join('')}</fieldset>`)}
    ${sec('Desparasitación', des('ai', 'Interna') + des('ae', 'Externa'))}
    ${sec('Veterinario y observaciones', c('v_nombre', 'Nombre y apellidos') + c('v_rut', 'RUT') + c('v_correo', 'Correo') + c('v_telefono', 'Teléfono') + c('v_direccion', 'Dirección') + c('v_comuna', 'Comuna') + c('v_region', 'Región') + fe('inspeccion', 'Fecha del examen físico') + sel('canil', 'Canil de transporte', ['', 'Lavado', 'Desinfectado', 'No aplica']) + sel('camas', 'Camas y materiales', ['', 'Sin camas/materiales similares', 'No aplica']) + `<label class="ancho">Observaciones sanitarias<textarea name="observaciones">${esc(d.observaciones)}</textarea></label><label class="ancho">Observaciones del anexo de vacunas<textarea name="obs_anexo">${esc(d.obs_anexo)}</textarea></label>`)}
    <div class="tarjeta"><b>Al firmar, el veterinario certifica que el animal:</b><ul>${CONFIRMA.map(x => `<li>${esc(x)}</li>`).join('')}</ul><label class="check"><input type="checkbox" id="examinado" required> Lo examiné y puedo certificarlo</label></div>
    <div class="acciones"><button type="button" class="btn sec" data-cerrar>Cancelar</button><button class="btn">Descargar PDF para firmar</button></div></form>`, dlg => {
    const f = dlg.querySelector('#f-cert'), leer = () => Object.fromEntries(Object.keys(base).map(k => { const e = f.elements[k]; return [k, !e ? base[k] : e.type === 'checkbox' ? (e.checked ? 'si' : '') : e.value.trim()]; }));
    f.oninput = () => { const x = leer(); guardado.guardar({ ...guardado.leer(), form: Object.fromEntries(Object.entries(x).filter(([k, v]) => v !== base[k])) }); };
    f.onsubmit = async e => {
      e.preventDefault(); const x = leer(), b = f.querySelector('.acciones .btn:not(.sec)');
      if (x.fecha && x.inspeccion && x.inspeccion > x.fecha) return avisar('El examen no puede ser posterior al viaje', true);
      b.disabled = true;
      try { (await generarCertificado(x)).save(`certificado-salud-viaje-${(x.nombre || 'paciente').replace(/[^\w-]+/g, '_')}.pdf`); dlg.close(); const lejos = x.fecha && x.inspeccion && entre(x.inspeccion, x.fecha) > 10; avisar(lejos ? 'PDF listo, pero el examen es más de 10 días antes del viaje: tendrás que repetirlo' : 'PDF listo: imprímelo, fírmalo y tímbralo', lejos); }
      catch (err) { console.error(err); b.disabled = false; avisar('No se pudo crear el PDF: ' + err.message, true); }
    };
  });
}
