// Conexión a Supabase (Project Settings > API Keys). La clave "anon / publishable" es pública por diseño:
// los datos los protegen los permisos de la base (supabase/esquema.sql). Cada clínica tiene sus datos aislados.
export const SUPABASE_URL = 'https://wpsmlroumhjwpadnlkvr.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_LpAKt3Q9kTBawWWNzMpZBQ_O-I4IWRl';

// Nombre del producto (se mostrará en la app y en los correos).
export const PRODUCTO = 'SaVetia';

// Muestra planes y precios desde el 2 de enero de 2027. Con false se ocultan. Los botones de pago dependen de la función "pagos"; sin ella, cada plan se pide por WhatsApp.
export const MOSTRAR_PLANES = true;

// Condiciones que acepta quien paga un plan (se muestran en suscripcion.js). Si cambian, sube este número: se guarda con cada pago.
export const CONDICIONES_PAGO = '1.0';

// Versión de los Términos, la Política de privacidad y el Encargo de datos. Están en avisos.html, con los id
// "terminos", "privacidad" y "encargo". Si cambian, sube este número. Con una versión puesta, crear una cuenta o una clínica exige aceptarlos y se guarda la versión y la fecha.
export const VERSION_LEGAL = '1.0';

// Ventas: a dónde llegan las clínicas que quieren un plan pagado (WhatsApp con código de país, sin +; o un correo).
export const VENTAS_WHATSAPP = '56996782690';
export const VENTAS_CORREO = 'savetia.app@gmail.com';

// Etiqueta con el fuego en el plan Profesional. Cambiar a 'Más solicitado' cuando de verdad sea el más vendido.
export const ETIQUETA_PROFESIONAL = 'Recomendado';
