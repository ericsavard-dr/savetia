// Cobro en Caja: redondeo del efectivo, vuelto y emisión de boletas.
// La emisión real necesita un proveedor conectado al SII y todavía no existe. En el modo prueba la hace emisorSimulado():
// sus boletas dicen SIMULADA y no llegan al SII. Fuera del modo prueba, db.emitirBoleta no existe y la app no ofrece emitir.

// Ley 20.956, art. 13: en efectivo, lo que termina en 1 a 5 baja a la decena y en 6 a 9 sube. La boleta conserva el monto exacto.
export const redondear = n => { n = Math.round(Number(n) || 0); const u = n % 10; return u <= 5 ? n - u : n + 10 - u; };
// Lo que entra al cajón por un pago. `monto` es lo que se descuenta de la cuenta.
export const enCaja = p => (Number(p.monto) || 0) + (p.medio === 'Efectivo' ? Number(p.redondeo) || 0 : 0);
export const esTarjeta = medio => medio === 'Débito' || medio === 'Crédito';

// Botones para el efectivo: justo y los billetes con que se suele pagar.
export function billetes(aCobrar) {
  const r = [aCobrar, ...[1000, 2000, 5000, 10000, 20000].map(b => Math.ceil(aCobrar / b) * b)];
  return [...new Set(r)].filter(x => x > 0).sort((a, b) => a - b).slice(0, 5);
}

// Revisa el cobro antes de guardarlo. Devuelve { error } o { pago, vuelto }.
export function armarPago({ monto, medio, recibido, operacion }, saldo) {
  monto = Number(monto);
  if (!Number.isInteger(monto) || monto < 1) return { error: 'Escribe un monto válido, sin decimales' };
  if (monto > saldo) return { error: 'El monto es mayor que el saldo. Si pagó con un billete más grande, escríbelo en Recibido' };
  const pago = { monto, medio };
  if (medio !== 'Efectivo') {
    const op = String(operacion || '').trim().slice(0, 40);
    return { pago: esTarjeta(medio) && op ? { ...pago, operacion: op } : pago, vuelto: 0 };
  }
  const aCobrar = redondear(monto), dado = recibido === '' || recibido == null ? aCobrar : Number(recibido);
  if (!Number.isInteger(dado) || dado < 0) return { error: 'Revisa el efectivo recibido' };
  if (dado < aCobrar) return { error: 'El efectivo recibido no alcanza. Si paga solo una parte, cambia el monto' };
  return { pago: aCobrar === monto ? pago : { ...pago, redondeo: aCobrar - monto }, vuelto: dado - aCobrar };
}

// Lo que se le pide al emisor. La clave evita emitir dos veces si se repite el intento para los mismos pagos.
export const claveEmision = (cuenta, pagos) => cuenta.id + ':' + pagos.map(p => p.id).sort().join('+');
export const neto = d => d.tipo === 'boleta' ? Math.round(d.monto / 1.19) : d.monto;

// `guardados` es { folios, emitidas }, que el modo prueba conserva en el navegador.
export function emisorSimulado(guardados, hoy) {
  return pedido => {
    if (guardados.emitidas[pedido.clave]) return guardados.emitidas[pedido.clave];
    if (!pedido.docs.length || pedido.docs.some(d => !['boleta', 'boleta_exenta'].includes(d.tipo) || !(d.monto > 0))) throw new Error('Este documento no se puede emitir desde la app');
    return guardados.emitidas[pedido.clave] = pedido.docs.map(d => {
      const folio = guardados.folios[d.tipo] = (guardados.folios[d.tipo] || 900000) + 1;
      return { tipo: d.tipo, folio: String(folio), fecha: hoy, monto: d.monto, simulada: true };
    });
  };
}

// PDF angosto, como el de una impresora de boletas.
export async function pdfBoleta({ doc, clinica, cliente, items, nombre, pesos }) {
  const { jsPDF } = await import('./vendor/pdf.js');
  const alto = 118 + items.length * 9, pdf = new jsPDF({ unit: 'mm', format: [80, alto] }), W = 80, M = 5;
  let y = 9;
  const centro = (t, tam = 9, negrita = false) => { pdf.setFont('helvetica', negrita ? 'bold' : 'normal').setFontSize(tam); pdf.splitTextToSize(String(t), W - 2 * M).forEach(l => { pdf.text(l, W / 2, y, { align: 'center' }); y += tam * 0.45; }); };
  const fila = (a, b, negrita) => { pdf.setFont('helvetica', negrita ? 'bold' : 'normal').setFontSize(9); const l = pdf.splitTextToSize(String(a), 48); pdf.text(l, M, y); pdf.text(b, W - M, y, { align: 'right' }); y += 4 * l.length + 1; };
  const raya = () => { pdf.setDrawColor(190).line(M, y, W - M, y); y += 5; };
  if (doc.simulada) { pdf.setTextColor(180, 35, 24); centro('BOLETA SIMULADA', 12, true); centro('Sin validez tributaria. No fue enviada al SII.', 8); pdf.setTextColor(30, 30, 30); y += 3; }
  centro(clinica.nombre || '', 11, true); if (clinica.rut) centro('RUT ' + clinica.rut); centro([clinica.direccion, clinica.ciudad].filter(Boolean).join(', '));
  y += 2; centro(`${nombre} N° ${doc.folio}`, 10, true); centro(doc.fecha.split('-').reverse().join('-')); y += 2; raya();
  fila('Cliente: ' + cliente, ''); raya();
  items.forEach(i => fila(i.nombre, pesos(i.total))); raya();
  if (doc.tipo === 'boleta') { fila('Neto', pesos(neto(doc))); fila('IVA (19%)', pesos(doc.monto - neto(doc))); } else fila('Exento de IVA', pesos(doc.monto));
  fila('Total', pesos(doc.monto), true);
  pdf.save(`boleta-${doc.simulada ? 'simulada-' : ''}${doc.folio}.pdf`);
}
