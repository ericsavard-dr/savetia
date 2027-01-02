// Descargar los datos de la clínica en un Excel. Se arma en el equipo, con la copia local: funciona sin internet y no pasa por ningún servidor.
import { escribirExcel } from './planilla.js';
import { stockPorProducto } from './gestion.js';
import { ESTADOS_CIRUGIA, ESTADOS_EXAMEN } from './hospital.js';
import { textoHallazgo, resumenOdontograma } from './diagramas.js';

const TABLAS = ['tutores', 'pacientes', 'consultas', 'vacunas', 'citas', 'cuentas', 'productos', 'movimientos', 'documentos', 'examenes', 'hospitalizaciones', 'cirugias', 'perfiles'];
const ESTADOS = { agendada: 'Agendada', confirmada: 'Confirmada', atendida: 'Atendida', no_asistio: 'No asistió', cancelada: 'Cancelada' };
export const NO_INCLUYE = 'fotos, archivos adjuntos, PDF, firmas, controles de hospitalización, presupuestos, peluquería, compras, proveedores, turnos ni campañas';
const hora = s => s ? new Date(s) : null, dia = s => s ? { dia: s } : null, num = n => n == null || n === '' ? null : Number(n);
const lineas = l => (l || []).filter(Boolean).join('\n');

// Arma las hojas a partir de las tablas. Cada mascota lleva un número de ficha para reconocerla en todas las hojas.
export function armarHojas(t, { clinica, estado, ahora = new Date() } = {}) {
  const por = (l, k) => [...l].sort((a, b) => String(a[k] || '').localeCompare(String(b[k] || ''), 'es'));
  const tutores = por(t.tutores, 'nombre'), pacientes = por(t.pacientes, 'creado');
  const tu = new Map(tutores.map(x => [x.id, x])), pa = new Map(pacientes.map((p, i) => [p.id, { ...p, ficha: i + 1 }])), eq = new Map(t.perfiles.map(p => [p.id, p.nombre]));
  const deQuien = id => { const p = pa.get(id); return [p?.ficha, p?.nombre, tu.get(p?.tutor_id)?.nombre]; }, QUIEN = [['N° ficha', 9], ['Mascota', 18], ['Tutor', 24]];
  const mascotas = new Map(); pacientes.forEach(p => mascotas.set(p.tutor_id, (mascotas.get(p.tutor_id) || 0) + 1));
  const stock = stockPorProducto(t.movimientos);
  const hojas = [
    { nombre: 'Pacientes', columnas: [['N° ficha', 9], ['Mascota', 18], ['Especie', 12], ['Raza', 18], ['Sexo', 10], ['Nacimiento', 12], ['Color', 14], ['Microchip', 18], ['Esterilizado', 12], ['Alergias', 24], ['Fallecido', 10], ['Notas', 36], ['Nota del tutor', 30], ['Tutor', 24], ['RUT', 14], ['Teléfono', 18], ['Correo', 28], ['Dirección', 28]],
      filas: pacientes.map((p, i) => { const x = tu.get(p.tutor_id) || {}; return [i + 1, p.nombre, p.especie, p.raza, p.sexo, dia(p.nacimiento), p.color, p.chip, !!p.esterilizado, p.alergias, !!p.fallecido, p.notas, p.nota_tutor, x.nombre, x.rut, x.telefono, x.correo, x.direccion]; }) },
    { nombre: 'Tutores', columnas: [['Tutor', 24], ['RUT', 14], ['Teléfono', 18], ['Correo', 28], ['Dirección', 28], ['Acepta ofertas', 14], ['Mascotas', 10], ['Notas', 36]],
      filas: tutores.map(x => [x.nombre, x.rut, x.telefono, x.correo, x.direccion, !!x.acepta_ofertas, mascotas.get(x.id) || 0, x.notas]) },
    { nombre: 'Consultas', columnas: [['Fecha', 17], ...QUIEN, ['Veterinario', 22], ['Motivo', 26], ['Anamnesis', 40], ['Examen físico', 40], ['Peso (kg)', 10], ['Temperatura (°C)', 15], ['Diagnóstico', 32], ['Tratamiento', 40], ['Indicaciones', 40], ['Próximo control', 15], ['Mapa del cuerpo', 36], ['Dientes', 36]],
      filas: por(t.consultas, 'fecha').map(c => [hora(c.fecha), ...deQuien(c.paciente_id), eq.get(c.veterinario_id), c.motivo, c.anamnesis, c.examen, num(c.peso_kg), num(c.temperatura), c.diagnostico, c.tratamiento, c.indicaciones, dia(c.proximo_control),
        lineas((c.hallazgos || []).map(textoHallazgo)), lineas([resumenOdontograma(c.odontograma || {}), ...Object.entries(c.odontograma || {}).filter(([, v]) => v?.nota).map(([n, v]) => `Pieza ${n}: ${v.nota}`)])]) },
    { nombre: 'Vacunas', columnas: [['Fecha', 12], ...QUIEN, ['Tipo', 18], ['Producto', 24], ['Próxima dosis', 14], ['Lote', 14], ['Veterinario', 22], ['Notas', 30]],
      filas: por(t.vacunas, 'fecha').map(v => [dia(v.fecha), ...deQuien(v.paciente_id), v.tipo, v.producto, dia(v.proxima), v.lote, eq.get(v.veterinario_id), v.notas]) },
    { nombre: 'Recetas y órdenes', columnas: [['Fecha', 17], ['Tipo', 18], ['Folio', 8], ...QUIEN, ['Detalle', 50], ['Notas', 36], ['Firmado por', 22], ['Código', 14], ['Anulado', 10], ['Motivo de anulación', 26]],
      filas: por(t.documentos, 'fecha').map(d => { const k = d.contenido || {}, q = deQuien(d.paciente_id);
        return [hora(d.fecha), { receta: 'Receta', orden: 'Orden de exámenes' }[d.tipo] || d.tipo, num(d.folio), q[0], k.paciente?.nombre || q[1], k.tutor?.nombre || q[2],
          lineas([...(k.items || []).map(i => [i.medicamento, i.presentacion, i.dosis, i.via, i.frecuencia && 'cada ' + i.frecuencia, i.duracion && 'durante ' + i.duracion, i.cantidad && 'dispensar ' + i.cantidad, i.indicaciones].filter(Boolean).join(' · ')), ...(k.examenes || [])]),
          k.notas, k.firmante?.nombre || eq.get(d.firmado_por), d.codigo, !!d.anulado, d.anulado_motivo]; }) },
    { nombre: 'Exámenes', columnas: [['Fecha', 12], ...QUIEN, ['Tipo', 16], ['Examen', 24], ['Estado', 12], ['Laboratorio', 20], ['Resultados', 44], ['Informe', 44], ['Archivos adjuntos', 16]],
      filas: por(t.examenes, 'fecha').map(e => [dia(e.fecha), ...deQuien(e.paciente_id), e.tipo, e.examen, ESTADOS_EXAMEN[e.estado] || e.estado, e.laboratorio,
        lineas((e.resultados || []).filter(r => r.valor != null && r.valor !== '').map(r => `${r.parametro}: ${r.valor}${r.unidad ? ' ' + r.unidad : ''}${r.min != null && r.max != null ? ` (referencia ${r.min} a ${r.max})` : ''}`)), e.informe, (e.adjuntos || []).length]) },
    { nombre: 'Hospitalizaciones', columnas: [['Ingreso', 17], ['Alta', 17], ...QUIEN, ['Área', 18], ['Lugar', 14], ['Veterinario', 22], ['Motivo', 30], ['Diagnóstico', 30], ['Indicaciones al alta', 40]],
      filas: por(t.hospitalizaciones, 'ingreso').map(h => [hora(h.ingreso), hora(h.alta), ...deQuien(h.paciente_id), h.area, h.cama, eq.get(h.veterinario_id), h.motivo, h.diagnostico, h.indicaciones_alta]) },
    { nombre: 'Cirugías', columnas: [['Fecha', 17], ...QUIEN, ['Procedimiento', 28], ['Estado', 12], ['Cirujano', 22], ['Anestesista', 20], ['ASA', 8], ['Duración (min)', 14], ['Protocolo', 36], ['Descripción', 40], ['Complicaciones', 30], ['Postoperatorio', 40]],
      filas: por(t.cirugias, 'fecha').map(c => [hora(c.fecha), ...deQuien(c.paciente_id), c.procedimiento, ESTADOS_CIRUGIA[c.estado] || c.estado, eq.get(c.cirujano_id), c.anestesista, c.asa, num(c.duracion_min), c.protocolo, c.descripcion, c.complicaciones, c.postop]) },
    { nombre: 'Citas', columnas: [['Fecha y hora', 17], ['Minutos', 9], ['N° ficha', 9], ['Mascota', 18], ['Tutor', 24], ['Teléfono', 18], ['Correo', 28], ['Veterinario', 22], ['Motivo', 30], ['Estado', 12], ['Origen', 10]],
      filas: por(t.citas, 'inicio').map(c => { const q = deQuien(c.paciente_id); return [hora(c.inicio), num(c.duracion_min), q[0], c.mascota || q[1], c.tutor_nombre || q[2], c.telefono, c.correo, c.veterinario, c.motivo, ESTADOS[c.estado] || c.estado, c.origen]; }) },
    { nombre: 'Cobros', columnas: [['Fecha', 17], ['N° ficha', 9], ['Mascota', 18], ['Cliente', 24], ['Estado', 12], ['Detalle', 46], ['Total', 12], ['Pagado', 12], ['Pagos', 40], ['Notas', 30]],
      filas: por(t.cuentas, 'fecha').map(c => { const q = deQuien(c.paciente_id); return [hora(c.fecha), q[0], q[1], c.cliente || tu.get(c.tutor_id)?.nombre || q[2], c.estado && c.estado[0].toUpperCase() + c.estado.slice(1),
        lineas((c.items || []).map(i => `${i.cantidad} × ${i.nombre}: $${Math.round(Number(i.precio) * Number(i.cantidad)).toLocaleString('es-CL')}`)), num(c.total), num(c.pagado),
        lineas((c.pagos || []).map(p => `${new Date(p.fecha).toLocaleDateString('es-CL')} ${p.medio || ''}: $${Number(p.monto).toLocaleString('es-CL')}${(p.docs || []).map(x => x.folio ? ` (documento ${x.folio})` : '').join('')}`)), c.notas]; }) },
    { nombre: 'Inventario', columnas: [['Nombre', 30], ['Tipo', 14], ['Área', 18], ['Código', 16], ['Unidad', 10], ['Precio', 12], ['Costo', 12], ['Existencias', 12], ['Mínimo', 10], ['Activo', 9], ['Notas', 30]],
      filas: por(t.productos, 'nombre').map(p => [p.nombre, p.tipo, p.area, p.codigo, p.unidad, num(p.precio), num(p.costo), p.controla_stock ? stock.get(p.id) || 0 : null, p.controla_stock ? num(p.stock_minimo) : null, p.activo !== false, p.notas]) }
  ];
  const resumen = { nombre: 'Resumen', columnas: [['Datos de la clínica', 30], ['', 70]], filas: [
    ['Clínica', clinica?.nombre], ['Descargado el', ahora], ['Estado de los datos', estado], ...hojas.map(h => [h.nombre, h.filas.length]),
    ['No incluye', NO_INCLUYE], ['Importante', 'Contiene datos personales y clínicos. Guárdalo en un lugar seguro y compártelo solo con quien corresponda.'],
    ['Para volver a importar', 'En Pacientes → Importar desde Excel se usa la hoja Pacientes. Las demás hojas todavía no se importan.']] };
  return [...hojas, resumen];
}

// h: { db, clinica, dialogo, avisar }
export function abrirExportador(h) {
  h.dialogo(`<h2>Descargar mis datos</h2>
    <p>Un Excel con los pacientes, tutores, consultas, vacunas, recetas, exámenes, hospitalizaciones, cirugías, citas, cobros e inventario de tu clínica.</p>
    <p class="aviso-sol">Contiene datos personales y clínicos. Guárdalo en un lugar seguro y no lo descargues en un equipo compartido.</p>
    <p class="sutil">No incluye ${NO_INCLUYE}. El archivo se arma en este equipo.</p>
    <p class="sutil" id="exp-estado" role="status"></p>
    <p id="exp-enlace" hidden><a>¿No se descargó? Toca aquí para guardarlo</a></p>
    <div class="acciones"><button type="button" class="btn sec" data-cerrar>Cerrar</button><button type="button" class="btn" id="exp-ir">Descargar Excel</button></div>`, d => {
    const b = d.querySelector('#exp-ir'), e = d.querySelector('#exp-estado'); let anterior = null;
    b.onclick = async () => {
      b.disabled = true; e.textContent = 'Preparando el archivo…';
      try {
        let estado = 'Datos de ejemplo';
        if (!h.db.demo) {
          const alDia = navigator.onLine && await h.db.sincronizar();
          const s = await h.db.estado(), ultima = s.ultima ? new Date(s.ultima).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }) : null;
          if (!ultima) throw new Error('Este equipo todavía no tiene los datos de la clínica. Conéctate a internet y espera a que la app diga «Al día».');
          estado = alDia ? 'Al día con la nube' : `Copia de este equipo. Puede faltar lo que otras personas anotaron después del ${ultima}`;
        }
        const t = Object.fromEntries(await Promise.all(TABLAS.map(async x => [x, await h.db.filas(x)]))), ahora = new Date();
        const { archivo, cortadas } = await escribirExcel(armarHojas(t, { clinica: h.clinica, estado, ahora }));
        if (anterior) URL.revokeObjectURL(anterior);
        const url = anterior = URL.createObjectURL(archivo), a = d.querySelector('#exp-enlace a'), dos = n => String(n).padStart(2, '0');
        a.href = url; a.download = `savetia-datos-${ahora.getFullYear()}-${dos(ahora.getMonth() + 1)}-${dos(ahora.getDate())}.xlsx`; a.click(); a.parentElement.hidden = false;
        e.textContent = `Listo: ${t.pacientes.length.toLocaleString('es-CL')} pacientes. ${estado}.${cortadas ? ` ${cortadas} textos muy largos quedaron cortados por el límite de Excel.` : ''} Busca el archivo en tus descargas.`;
      } catch (x) { console.error(x); e.textContent = ''; h.avisar('No se pudo descargar: ' + (x.message || x), true); }
      b.disabled = false;
    };
  });
}
