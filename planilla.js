// Lee planillas en el equipo, sin librerías y sin subirlas a ninguna parte: Excel (.xlsx) y CSV.
// Devuelve [{ nombre, filas: [{ n: número de fila, celdas: [texto] }] }].
export const PESO_MAXIMO = 10e6;
const ABIERTO_MAXIMO = 80e6;   // un archivo chico puede inflarse mucho al abrirlo

export async function leerPlanilla(bytes) {
  if (bytes.length > PESO_MAXIMO) throw new Error('El archivo pesa más de 10 MB. Divídelo en dos planillas.');
  if (bytes[0] === 0xD0 && bytes[1] === 0xCF) throw new Error('Este Excel es de un formato antiguo (.xls) o tiene contraseña. Ábrelo, quítale la contraseña y guárdalo como «Libro de Excel (.xlsx)».');
  if (bytes[0] === 0x50 && bytes[1] === 0x4B) return leerExcel(bytes);
  const texto = decodificar(bytes);
  if (/^\s*<(!doctype|html|table|\?xml)/i.test(texto)) throw new Error('Este archivo no es una planilla de Excel verdadera. Ábrelo en Excel y guárdalo como «Libro de Excel (.xlsx)».');
  if (texto.includes('\0')) throw new Error('No reconocemos este archivo. Usa un Excel (.xlsx) o un CSV.');
  return [{ nombre: 'CSV', filas: leerCSV(texto) }];
}

// ---------- CSV ----------
function decodificar(b) {
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { return new TextDecoder('windows-1252').decode(b); }   // el CSV que guarda Excel en español
}
export function leerCSV(texto) {
  const primera = texto.slice(0, texto.search(/[\r\n]/) < 0 ? undefined : texto.search(/[\r\n]/));
  const sep = [';', '\t', ','].map(s => [s, primera.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const filas = []; let fila = [], campo = '', dentro = false;
  const cerrar = () => { fila.push(campo.trim()); campo = ''; };
  const terminar = () => { cerrar(); filas.push({ n: filas.length + 1, celdas: fila }); fila = []; };
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (dentro) { if (c !== '"') campo += c; else if (texto[i + 1] === '"') { campo += '"'; i++; } else dentro = false; }
    else if (c === '"' && !campo.trim()) { campo = ''; dentro = true; }
    else if (c === sep) cerrar();
    else if (c === '\n' || c === '\r') { if (c === '\r' && texto[i + 1] === '\n') i++; terminar(); }
    else campo += c;
  }
  if (campo || fila.length) terminar();
  return filas.filter(f => f.celdas.some(Boolean));
}

// ---------- Excel (.xlsx): un zip con archivos XML ----------
async function abrirZip(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), dañado = () => new Error('El archivo está dañado o incompleto. Vuelve a guardarlo en Excel.');
  let fin = b.length - 22;
  while (fin >= 0 && v.getUint32(fin, true) !== 0x06054b50) fin--;
  if (fin < 0) throw dañado();
  const archivos = new Map(); let p = v.getUint32(fin + 16, true), abierto = 0;
  for (let i = v.getUint16(fin + 10, true); i > 0; i--) {
    if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw dañado();
    const largo = v.getUint16(p + 28, true);
    archivos.set(new TextDecoder().decode(b.subarray(p + 46, p + 46 + largo)), { metodo: v.getUint16(p + 10, true), peso: v.getUint32(p + 20, true), en: v.getUint32(p + 42, true) });
    p += 46 + largo + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async nombre => {
    const a = archivos.get(nombre); if (!a) return null;
    if (a.en + 30 > b.length) throw dañado();
    const desde = a.en + 30 + v.getUint16(a.en + 26, true) + v.getUint16(a.en + 28, true), datos = b.subarray(desde, desde + a.peso);
    if (a.metodo !== 0 && a.metodo !== 8) throw dañado();
    if (a.metodo === 8 && !globalThis.DecompressionStream) throw new Error('Este navegador no puede abrir Excel. Actualízalo o guarda la planilla como CSV.');
    const flujo = new Blob([datos]).stream(), lector = (a.metodo === 8 ? flujo.pipeThrough(new DecompressionStream('deflate-raw')) : flujo).getReader();
    const partes = [], deco = new TextDecoder();
    for (;;) {
      let r; try { r = await lector.read(); } catch { throw dañado(); }
      if (r.done) break;
      if ((abierto += r.value.length) > ABIERTO_MAXIMO) { lector.cancel().catch(() => {}); throw new Error('La planilla es demasiado grande. Deja solo la hoja de pacientes y vuelve a intentarlo.'); }
      partes.push(deco.decode(r.value, { stream: true }));
    }
    return partes.join('') + deco.decode();
  };
}
const ENTIDAD = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const punto = n => { try { return String.fromCodePoint(n); } catch { return ''; } };
const sinEntidades = s => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (t, h, d, e) => h ? punto(parseInt(h, 16)) : d ? punto(Number(d)) : ENTIDAD[e] ?? t).replace(/_x000D_/g, '');
const attr = (s, k) => { const m = s.match(new RegExp(`(?:^|\\s)${k}="([^"]*)"`)); return m ? sinEntidades(m[1]) : ''; };
const etiqueta = n => new RegExp(`<(?:\\w+:)?${n}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${n}>)`, 'g');
const textos = xml => [...xml.replace(etiqueta('rPh'), '').matchAll(etiqueta('t'))].map(m => sinEntidades(m[2] || '')).join('');
const columna = ref => { let n = 0; for (const c of ref.replace(/[^A-Z]/g, '')) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };

async function leerExcel(bytes) {
  const abrir = await abrirZip(bytes), libro = await abrir('xl/workbook.xml');
  if (!libro) throw new Error('No reconocemos este archivo. Guárdalo como «Libro de Excel (.xlsx)» o como CSV.');
  const rutas = new Map([...((await abrir('xl/_rels/workbook.xml.rels')) || '').matchAll(etiqueta('Relationship'))].map(m => [attr(m[1], 'Id'), attr(m[1], 'Target')]));
  const compartidos = [...((await abrir('xl/sharedStrings.xml')) || '').matchAll(etiqueta('si'))].map(m => textos(m[2] || ''));
  const desde1904 = /<(?:\w+:)?workbookPr\b[^>]*date1904="(1|true)"/.test(libro);
  const hojas = [];
  for (const [, a] of libro.matchAll(etiqueta('sheet'))) {
    if (/hidden/i.test(attr(a, 'state'))) continue;
    const ruta = rutas.get(attr(a, '(?:\\w+:)?id')) || '', xml = await abrir(ruta.startsWith('/') ? ruta.slice(1) : 'xl/' + ruta);
    if (!xml) continue;
    const filas = []; let n = 0;
    for (const [, af, cuerpo = ''] of xml.matchAll(etiqueta('row'))) {
      n = Number(attr(af, 'r')) || n + 1;
      const celdas = []; let i = -1;
      for (const [, ac, dentro = ''] of cuerpo.matchAll(etiqueta('c'))) {
        const ref = attr(ac, 'r'), tipo = attr(ac, 't'); i = ref ? columna(ref) : i + 1;
        if (i > 300) break;
        const v = sinEntidades([...dentro.matchAll(etiqueta('v'))][0]?.[2] || '');
        celdas[i] = (tipo === 's' ? compartidos[Number(v)] ?? '' : tipo === 'inlineStr' ? textos(dentro) : tipo === 'b' ? (v === '1' ? 'Sí' : 'No') : tipo === 'e' ? ''
          : tipo || v === '' ? v : String(Number(v))).trim();
      }
      for (let k = 0; k < celdas.length; k++) celdas[k] ??= '';
      if (celdas.some(Boolean)) filas.push({ n, celdas });
    }
    if (filas.length) hojas.push({ nombre: attr(a, 'name'), filas, desde1904 });
  }
  return hojas;
}

// ---------- Escribir Excel ----------
// hojas: [{ nombre, columnas: [[título, ancho]], filas: [[valor]] }]. Un valor puede ser texto, número, sí/no, Date (fecha y hora) o { dia: 'AAAA-MM-DD' }.
// El texto se guarda como texto: algo que empiece con «=» nunca se ejecuta como fórmula.
const CELDA_MAXIMA = 32767;   // tope de Excel por celda
const TABLA = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = TABLA[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const xml = s => s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '').replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, m => m.length === 2 ? m : '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const letra = i => (i >= 26 ? letra(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26);
const serie = (...f) => (Date.UTC(...f) - Date.UTC(1899, 11, 30)) / 864e5;

function celda(v, ref, res, estilo = 0) {
  if (v == null || v === '') return '';
  if (v instanceof Date) return isNaN(v) ? '' : `<c r="${ref}" s="3"><v>${serie(v.getFullYear(), v.getMonth(), v.getDate(), v.getHours(), v.getMinutes())}</v></c>`;
  if (v.dia !== undefined) { const m = String(v.dia || '').match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? `<c r="${ref}" s="2"><v>${serie(+m[1], m[2] - 1, +m[3])}</v></c>` : ''; }
  if (typeof v === 'number') return isFinite(v) ? `<c r="${ref}"><v>${v}</v></c>` : '';
  let t = typeof v === 'boolean' ? (v ? 'Sí' : 'No') : String(v);
  if (t.length > CELDA_MAXIMA) { t = t.slice(0, CELDA_MAXIMA - 20) + ' […texto cortado]'; res.cortadas++; }
  return `<c r="${ref}" t="inlineStr" s="${estilo || 4}"><is><t xml:space="preserve">${xml(t)}</t></is></c>`;
}
async function comprimir(b) {
  if (!globalThis.CompressionStream) return null;   // sin compresión también es un Excel válido
  try { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); } catch { return null; }
}
export async function escribirExcel(hojas) {
  const res = { cortadas: 0 }, E = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org/', doc = NS + 'officeDocument/2006/relationships', main = NS + 'spreadsheetml/2006/main';
  const archivos = {
    '[Content_Types].xml': `${E}<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${E}<Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="rId1" Type="${doc}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${E}<workbook xmlns="${main}" xmlns:r="${doc}"><sheets>${hojas.map((h, i) => `<sheet name="${xml(h.nombre)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${E}<Relationships xmlns="${NS}package/2006/relationships">${hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${doc}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${hojas.length + 1}" Type="${doc}/styles" Target="styles.xml"/></Relationships>`,
    // Estilos: 0 normal, 1 títulos, 2 fecha, 3 fecha y hora, 4 texto
    'xl/styles.xml': `${E}<styleSheet xmlns="${main}"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd\\-mm\\-yyyy"/><numFmt numFmtId="165" formatCode="dd\\-mm\\-yyyy\\ hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF16607E"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf><xf numFmtId="165" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf><xf numFmtId="49" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
  };
  hojas.forEach((h, i) => {
    const fila = (vs, n, estilo) => `<row r="${n}">${vs.map((v, k) => celda(v, letra(k) + n, res, estilo)).join('')}</row>`, ancho = letra(h.columnas.length - 1);
    archivos[`xl/worksheets/sheet${i + 1}.xml`] = `${E}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"${i ? '' : ' tabSelected="1"'}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${h.columnas.map(([, a], k) => `<col min="${k + 1}" max="${k + 1}" width="${a}" customWidth="1"/>`).join('')}</cols><sheetData>${fila(h.columnas.map(c => c[0]), 1, 1)}${h.filas.map((f, k) => fila(f, k + 2)).join('')}</sheetData>${h.filas.length ? `<autoFilter ref="A1:${ancho}${h.filas.length + 1}"/>` : ''}</worksheet>`;
  });
  const partes = [], indice = []; let en = 0;
  for (const [nombre, texto] of Object.entries(archivos)) {
    const n = new TextEncoder().encode(nombre), crudo = new TextEncoder().encode(texto), chico = await comprimir(crudo), datos = chico || crudo;
    const cab = (firma, largo, d) => { const v = new DataView(new ArrayBuffer(largo)); v.setUint32(0, firma, true); v.setUint16(d, 20, true); v.setUint16(d + 2, 0x800, true); v.setUint16(d + 4, chico ? 8 : 0, true);
      v.setUint16(d + 8, 0x21, true); v.setUint32(d + 10, crc(crudo), true); v.setUint32(d + 14, datos.length, true); v.setUint32(d + 18, crudo.length, true); v.setUint16(d + 22, n.length, true); return v; };
    const l = cab(0x04034b50, 30, 4), c = cab(0x02014b50, 46, 6); c.setUint16(4, 20, true); c.setUint32(42, en, true);
    partes.push(l, n, datos); indice.push(c, n); en += 30 + n.length + datos.length;
  }
  const largo = indice.reduce((s, x) => s + x.byteLength, 0), f = new DataView(new ArrayBuffer(22)), k = Object.keys(archivos).length;
  f.setUint32(0, 0x06054b50, true); f.setUint16(8, k, true); f.setUint16(10, k, true); f.setUint32(12, largo, true); f.setUint32(16, en, true);
  return { archivo: new Blob([...partes, ...indice, f], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), cortadas: res.cortadas };
}
