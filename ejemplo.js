// Modo prueba abierto a cualquiera: una clínica inventada, guardada solo en este equipo. Aquí va lo que evita confundirla con una real:
// la franja fija arriba y la marca de agua en todos los PDF (recetas, certificados, boletas).
const MODO = 'vetlosandes-modo';
export const MARCA = 'EJEMPLO - SIN VALIDEZ';

// Un enlace de confirmación o de invitación siempre abre la cuenta real, aunque el equipo haya quedado en modo prueba.
export const traeAcceso = url => /[#&?](access_token|refresh_token|code|token_hash|error_code)=/.test(url);
export const activo = () => { if (traeAcceso(location.href)) localStorage.removeItem(MODO); return localStorage.getItem(MODO) === 'demo'; };
export const salir = () => { localStorage.removeItem(MODO); location.replace(location.pathname); };
export const entrar = () => { localStorage.setItem(MODO, 'demo'); location.replace(location.pathname); };

let marcado;
export function marcarPDF() {
  return marcado ||= import('./vendor/pdf.js').then(({ jsPDF }) => jsPDF.API.events.push(['addPage', function () {
    const w = this.internal.pageSize.getWidth(), alto = this.internal.pageSize.getHeight(), tam = this.getFontSize(), color = this.getTextColor(), letra = this.getFont();
    this.setFont('helvetica', 'bold').setFontSize(w * 0.15).setTextColor(244, 200, 196);
    for (let y = alto * 0.3; y < alto; y += Math.max(60, alto * 0.33)) this.text(MARCA, w / 2, y, { align: 'center', angle: 0 });
    this.setFont(letra.fontName, letra.fontStyle).setFontSize(tam).setTextColor(color);
  }])).catch(() => { marcado = null; });
}

export function franja() {
  marcarPDF();
  if (document.getElementById('franja-ejemplo')) return;
  const f = document.createElement('div'); f.id = 'franja-ejemplo'; f.setAttribute('role', 'region'); f.setAttribute('aria-label', 'Modo prueba');
  f.innerHTML = '<span><b>Datos de ejemplo.</b> No escribas datos reales.</span> <button type="button">Salir</button>';
  f.querySelector('button').onclick = salir;
  document.body.prepend(f);
}
