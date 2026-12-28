// Cambiar la contraseña y medidor de seguridad. El medidor orienta: solo se exige el largo mínimo.

export const MINIMO = 8, MAXIMO = 72;   // el máximo es de Supabase y se cuenta en bytes
const NIVELES = ['Muy débil', 'Débil', 'Aceptable', 'Fuerte', 'Muy fuerte'];
const COMUNES = ['contraseña', 'contrasena', 'password', 'veterinaria', 'veterinario', 'savetia', 'mascota', 'clinica', 'clínica', 'qwerty', 'asdf', 'admin', 'hola', 'chile', 'perro', 'gato', 'clave', 'teamo', 'colocolo'];
const plano = s => s.toLowerCase().replace(/[@4]/g, 'a').replace(/0/g, 'o').replace(/3/g, 'e').replace(/[1!]/g, 'i').replace(/[5$]/g, 's');

// Estima cuánto costaría adivinarla: largo y variedad suman; palabras comunes, datos propios, repeticiones y secuencias casi no cuentan.
export function medir(clave, propios = []) {
  if (!clave) return { nivel: 0, nombre: '', consejo: '' };
  const letras = [...clave];
  const palabras = [...COMUNES, ...propios.flatMap(x => String(x || '').toLowerCase().split(/[^\p{L}\p{N}]+/u)).filter(x => x.length > 3)];
  let resto = clave.toLowerCase(), largo = letras.length, comun = false;
  for (const p of palabras) for (const texto of [resto, plano(resto)]) if (texto.includes(p) || texto.includes(plano(p))) {
    const i = Math.max(texto.indexOf(p), texto.indexOf(plano(p)));
    resto = resto.slice(0, i) + ' ' + resto.slice(i + p.length); largo -= p.length - 1; comun = true; break;
  }
  let seguidas = 0;
  const c = [...resto].map(x => x.codePointAt(0));
  for (let i = 2; i < c.length; i++) { const d = c[i] - c[i - 1]; if (Math.abs(d) <= 1 && d === c[i - 1] - c[i - 2]) seguidas++; }   // aaa, 1234, cba
  largo -= seguidas;
  const variedad = [[/[a-z]/, 26], [/[A-Z]/, 26], [/\d/, 10], [/[\x20-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/, 33], [/[^\x00-\x7f]/, 40]].filter(([r]) => r.test(clave)).reduce((s, [, n]) => s + n, 0);
  const distintos = new Set(letras).size; let bits = Math.max(0, Math.min(largo, distintos * 2)) * Math.log2(variedad || 1);
  if (/^\p{L}+( \p{L}+)+$/u.test(clave)) bits = Math.min(bits, clave.split(' ').length * 16);   // frase de solo palabras: cuenta por palabra, no por letra
  const nivel = letras.length < MINIMO || bits < 32 ? 1 : bits < 48 ? 2 : bits < 62 ? 3 : bits < 85 ? 4 : 5;
  const consejo = letras.length < MINIMO ? `Usa ${MINIMO} caracteres o más.` : comun && nivel < 4 ? 'Evita palabras comunes y tus propios datos.' : seguidas > 1 && nivel < 4 ? 'Evita repeticiones y secuencias como 1234.'
    : nivel < 4 ? (letras.length < 12 ? 'Hazla más larga: cuatro palabras al azar funcionan bien.' : 'Mezcla mayúsculas, números o símbolos.') : '';
  return { nivel, nombre: NIVELES[nivel - 1], consejo };
}

export const htmlMedidor = `<div class="medidor" data-nivel="0"><span class="barra" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span><span class="sutil" role="status"></span></div>`;
export function activarMedidor(campo, caja, propios = []) {
  const pintar = () => { const m = medir(campo.value.trim(), propios); caja.dataset.nivel = m.nivel;
    caja.querySelector('[role=status]').textContent = m.nivel ? `Seguridad: ${m.nombre}.${m.consejo ? ' ' + m.consejo : ''}` : 'Puedes usar letras, números, espacios, símbolos y emojis.'; };
  campo.addEventListener('input', pintar); pintar();
}

// Revisa la nueva contraseña antes de guardarla. Devuelve el problema, o '' si está bien.
export async function problemaClave(sb, nueva, repetida) {
  if ([...nueva].length < MINIMO) return `La nueva contraseña debe tener al menos ${MINIMO} caracteres.`;
  if (new TextEncoder().encode(nueva).length > MAXIMO) return 'La nueva contraseña es demasiado larga. Acórtala un poco.';
  if (nueva !== repetida) return 'Las dos contraseñas nuevas no coinciden.';
  const { data, error } = await sb.rpc('clave_repetida', { p_nueva: nueva }).then(r => r, e => ({ error: e }));
  if (error) return error.code === 'PGRST202' ? '' : 'No se pudo revisar la contraseña. Revisa tu internet e inténtalo de nuevo.';   // sin supabase/claves.sql, Supabase rechaza igual la actual
  return data === 'repetida' ? 'Ya usaste esa contraseña hace poco. Elige una distinta de las dos últimas.' : data === 'espera' ? 'Demasiados intentos. Espera una hora.' : '';
}
export const errorClave = e => e.code === 'same_password' ? 'La nueva contraseña debe ser distinta de la actual.' : e.code === 'weak_password' ? 'Esa contraseña es muy fácil de adivinar o apareció en una filtración. Elige otra.'
  : e.status === 429 ? 'Demasiados intentos. Espera unos minutos.' : !navigator.onLine || e.name === 'AuthRetryableFetchError' ? 'No hay conexión. Revisa tu internet e inténtalo de nuevo.' : 'No se pudo cambiar: ' + e.message;

export async function dialogoClave({ sb, dialogo, avisar, esc, alCambiar }) {
  if (!navigator.onLine) return avisar('Necesitas internet para cambiar tu contraseña', true);
  const { data: { session } } = await sb.auth.getSession();
  const u = session?.user; if (!u) return avisar('Vuelve a iniciar sesión para cambiar tu contraseña', true);
  dialogo(`<h2>Cambia tu contraseña</h2><form id="f-clave" class="f-clave">
    <input type="email" autocomplete="username" value="${esc(u.email)}" hidden>
    <label>Contraseña actual<input type="password" name="actual" autocomplete="current-password" required></label>
    <label>Nueva contraseña (mínimo ${MINIMO} caracteres)<input type="password" name="nueva" autocomplete="new-password" required></label>${htmlMedidor}
    <label>Repite la nueva contraseña<input type="password" name="repetida" autocomplete="new-password" required></label>
    <label class="check"><input type="checkbox" id="ver-claves"> Mostrar las contraseñas</label>
    <p class="sutil">No puede ser igual a las dos últimas que usaste. Al cambiarla se cerrará tu sesión en los otros equipos.</p>
    <p id="msg-clave" role="alert" style="color:var(--mal);margin:0"></p>
    <div class="acciones"><button type="button" class="btn sec" data-cerrar>Cancelar</button><button class="btn">Cambiar contraseña</button></div></form>`, d => {
    const f = d.querySelector('#f-clave'), msg = d.querySelector('#msg-clave'), b = f.querySelector('.acciones .btn:not(.sec)');
    activarMedidor(f.nueva, d.querySelector('.medidor'), [u.email, u.user_metadata?.nombre]);
    d.querySelector('#ver-claves').onchange = e => ['actual', 'nueva', 'repetida'].forEach(k => { f[k].type = e.target.checked ? 'text' : 'password'; });
    f.onsubmit = async e => {
      e.preventDefault(); if (b.disabled) return;
      const actual = f.actual.value.trim(), nueva = f.nueva.value.trim();
      const fin = t => { msg.textContent = t; b.disabled = false; };
      b.disabled = true; msg.textContent = '';
      if (nueva !== f.repetida.value.trim()) return fin('Las dos contraseñas nuevas no coinciden.');
      // Entrar de nuevo comprueba la contraseña actual en el servidor, que además limita los intentos.
      const { error: e1 } = await sb.auth.signInWithPassword({ email: u.email, password: actual });
      if (e1) return fin(e1.code === 'invalid_credentials' || /invalid login/i.test(e1.message) ? 'La contraseña actual no es correcta.' : errorClave(e1));
      const problema = await problemaClave(sb, nueva, f.repetida.value.trim());
      if (problema) return fin(problema);
      const { error } = await sb.auth.updateUser({ password: nueva, current_password: actual });
      if (error) return fin(errorClave(error));
      d.close(); avisar('Contraseña cambiada'); alCambiar?.(u.email, nueva);
    };
  });
}
