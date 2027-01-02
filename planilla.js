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
