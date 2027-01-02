// Texto sin tildes ni mayúsculas, para comparar y buscar: «Muñoz», «MUÑOZ» y «munoz» son lo mismo.
export const llano = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
