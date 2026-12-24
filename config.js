// Conexión a Supabase (Project Settings > API Keys). La clave "anon / publishable" es pública por diseño:
// los datos los protegen los permisos de la base (supabase/esquema.sql). Cada clínica tiene sus datos aislados.
export const SUPABASE_URL = 'https://wpsmlroumhjwpadnlkvr.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_LpAKt3Q9kTBawWWNzMpZBQ_O-I4IWRl';

// Nombre del producto (se mostrará en la app y en los correos).
export const PRODUCTO = 'SaVetia';

// Durante la prueba con veterinarios no se muestran planes, precios ni suscripciones. Con true vuelven a aparecer.
export const MOSTRAR_PLANES = false;

// Versión de los Términos, la Política de privacidad y el Encargo de datos. Vacía mientras no estén revisados y publicados.
// Antes de llenarla, agrega esos textos en avisos.html con los id "terminos", "privacidad" y "encargo":
// al ponerla (ej. '1.0'), crear una cuenta o una clínica exige aceptarlos y se guarda la versión y la fecha.
export const VERSION_LEGAL = '';

// Ventas: a dónde llegan las clínicas que quieren un plan pagado (WhatsApp con código de país, sin +; o un correo).
export const VENTAS_WHATSAPP = '';
export const VENTAS_CORREO = 'savetia.app@gmail.com';
