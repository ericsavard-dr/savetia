// La app usa módulos .js sin package.json. Node los necesita marcados como módulos: se copian a una carpeta temporal.
import { mkdtempSync, writeFileSync, readdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
export const APP = fileURLToPath(new URL('..', import.meta.url));
let copia;
export function copiaModulos() {
  if (copia) return copia;
  copia = mkdtempSync(join(tmpdir(), 'savetia-'));
  writeFileSync(join(copia, 'package.json'), '{"type":"module"}');
  for (const f of readdirSync(APP)) if (f.endsWith('.js')) copyFileSync(join(APP, f), join(copia, f));
  return copia;
}
