// Rutas locales de las imágenes del catálogo. Vite copia `frontend/public/img`
// a `dist/img`, por lo que Nginx las sirve directamente en `/img/...`.

export const CATEGORIA_SLUGS = {
  Motor: 'motor',
  Frenos: 'frenos',
  Transmisión: 'transmision',
  Eléctrico: 'electrico',
  Suspensión: 'suspension',
  Carrocería: 'carroceria',
};

export const IMAGENES_POR_CATEGORIA = Object.fromEntries(
  Object.entries(CATEGORIA_SLUGS).map(([categoria, slug]) => [
    categoria,
    [`/img/${slug}-1.webp`, `/img/${slug}-2.webp`],
  ]),
);

export const IMAGENES_POOL = Object.values(IMAGENES_POR_CATEGORIA).flat();

/**
 * Devuelve una de las dos imágenes locales de la categoría de forma determinista.
 * `indice` suele ser el índice del producto en la semilla.
 */
export function imagenDeCategoria(categoria, indice = 0) {
  const imagenes = IMAGENES_POR_CATEGORIA[categoria];
  if (!imagenes) return IMAGENES_POOL[0];
  const posicion = Math.abs(Number(indice) || 0) % imagenes.length;
  return imagenes[posicion];
}

/** Elige la variante 1 o 2 a partir del SKU (para altas y ediciones). */
export function imagenPorSku(categoria, sku) {
  let hash = 0;
  for (const caracter of String(sku ?? '')) {
    hash = (hash * 31 + caracter.charCodeAt(0)) >>> 0;
  }
  return imagenDeCategoria(categoria, hash);
}
