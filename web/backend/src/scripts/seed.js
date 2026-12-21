import { pathToFileURL } from 'node:url';
import { pool } from '../config/db.js';
import { imagenDeCategoria } from '../services/imagenes.js';

/**
 * Semilla del catálogo: 400 repuestos de moto realistas insertados en un
 * único INSERT multi-fila. Si la tabla ya tiene datos no hace nada.
 *
 * Uso:  npm run seed   (o automáticamente al arrancar el backend si está vacía)
 */

export const TOTAL_PRODUCTOS = 400;

const COMPATIBILIDADES = [
  'Honda CG 150',
  'Yamaha YBR 125',
  'Bajaj Boxer 150',
  'Bajaj Boxer 100',
  'Motos Chinas 150cc',
  'Motos Chinas 200cc',
  'Honda XR 150',
  'Yamaha FZ 16',
  'Suzuki AX 100',
  'Honda CB 190R',
  'Bajaj Pulsar 180',
  'Yamaha Crypton 110',
  'Honda Biz 125',
  'Yamaha XTZ 125',
  'Universal 150/200cc',
  'Honda CG 125',
];

const VARIANTES = [
  '',
  'estándar',
  'reforzado',
  'de alto rendimiento',
  'económico',
  'premium',
  'tipo OEM',
  'para uso severo',
  'de competición',
  'original',
  'heavy duty',
  'de reposición',
];

const CALIDAD = [
  'Fabricado con materiales resistentes a la fatiga y verificado en taller.',
  'Repuesto nuevo, balanceado y probado para uso urbano y caminos de tierra.',
  'Acabado de fábrica con control de calidad y tolerancias precisas para montaje directo.',
  'Opción duradera para mantenimiento preventivo, ideal para talleres de alto volumen.',
  'Producto sellado en empaque original, listo para instalar sin modificaciones.',
  'Diseñado para soportar el uso diario en motos de trabajo y reparto.',
];

const CATALOGO = {
  Motor: {
    codigo: 'MOT',
    base: 55,
    rango: 760,
    partes: [
      'Cilindro de motor',
      'Pistón con anillos',
      'Árbol de levas',
      'Válvula de admisión',
      'Válvula de escape',
      'Carburador',
      'Filtro de aceite',
      'Bomba de aceite',
      'Culata de motor',
      'Biela de motor',
      'Cigüeñal',
      'Empaque de culata',
      'Bujía de encendido',
      'Embrague centrífugo',
      'Piñón de arranque',
      'Cadena de distribución',
      'Tapa de válvulas',
      'Múltiple de admisión',
      'Retén de cigüeñal',
      'Kit de juntas de motor',
    ],
  },
  Frenos: {
    codigo: 'FRE',
    base: 25,
    rango: 380,
    partes: [
      'Pastillas de freno',
      'Zapatas de freno',
      'Disco de freno',
      'Tambor de freno',
      'Bomba de freno',
      'Cilindro maestro de freno',
      'Manguera de freno',
      'Líquido de frenos DOT 4',
      'Cable de freno',
      'Maneta de freno',
      'Pinza de freno',
      'Kit de reparación de bomba',
      'Sensor de freno ABS',
      'Pastillas sinterizadas',
    ],
  },
  Transmisión: {
    codigo: 'TRA',
    base: 35,
    rango: 420,
    partes: [
      'Kit de arrastre',
      'Cadena de transmisión',
      'Piñón de salida',
      'Corona trasera',
      'Kit de embrague',
      'Discos de embrague',
      'Resortes de embrague',
      'Cable de embrague',
      'Eje de transmisión',
      'Tensor de cadena',
      'Guía de cadena',
      'Aceite de transmisión',
      'Retén de eje',
      'Horquilla selectora',
    ],
  },
  Eléctrico: {
    codigo: 'ELE',
    base: 20,
    rango: 450,
    partes: [
      'Batería 12V 5Ah',
      'CDI de encendido',
      'Regulador de voltaje',
      'Bobina de encendido',
      'Estator',
      'Motor de arranque',
      'Relé de arranque',
      'Bujía iridium',
      'Faro delantero LED',
      'Bombilla de repuesto',
      'Intermitente',
      'Switch de encendido',
      'Fusible',
      'Cable de bujía',
      'Sensor de posición TPS',
      'Bocina',
    ],
  },
  Suspensión: {
    codigo: 'SUS',
    base: 45,
    rango: 620,
    partes: [
      'Amortiguadores traseros',
      'Horquilla delantera',
      'Retenes de horquilla',
      'Aceite de horquilla',
      'Resortes de suspensión',
      'Buje de amortiguador',
      'Rodamiento de dirección',
      'Barra de dirección',
      'Guardapolvo de horquilla',
      'Muelle de suspensión',
      'Sello de horquilla',
    ],
  },
  Carrocería: {
    codigo: 'CAR',
    base: 18,
    rango: 300,
    partes: [
      'Guardabarros delantero',
      'Guardabarros trasero',
      'Tanque de combustible',
      'Asiento de moto',
      'Manubrio',
      'Espejo retrovisor',
      'Faro trasero',
      'Cubierta lateral',
      'Careta frontal',
      'Parrilla trasera',
      'Tapizado de asiento',
      'Cubre cadena',
      'Manija de pasajero',
      'Portaequipaje',
      'Faro auxiliar',
      'Kit de calcomanías',
    ],
  },
};

function redondear2(valor) {
  return Math.round(valor * 100) / 100;
}

function construirPlantillas() {
  const plantillas = [];
  for (const [categoria, config] of Object.entries(CATALOGO)) {
    for (const parte of config.partes) {
      plantillas.push({ categoria, parte, codigo: config.codigo, base: config.base, rango: config.rango });
    }
  }
  return plantillas;
}

const PLANTILLAS = construirPlantillas();

/**
 * Genera el catálogo completo en memoria (determinista, sin acceso a red).
 */
export function generarProductos(total = TOTAL_PRODUCTOS) {
  const productos = [];
  const totalPlantillas = PLANTILLAS.length;

  for (let i = 0; i < total; i += 1) {
    const plantilla = PLANTILLAS[i % totalPlantillas];
    const ronda = Math.floor(i / totalPlantillas);
    const variante = VARIANTES[ronda % VARIANTES.length];
    const nombre = variante ? `${plantilla.parte} ${variante}` : plantilla.parte;
    const sku = `${plantilla.codigo}-${String(i + 1).padStart(4, '0')}`;
    const compatibilidad =
      COMPATIBILIDADES[(i * 7 + ronda * 3) % COMPATIBILIDADES.length];

    const proporcion = ((i * 37 + 11) % 100) / 99;
    const precio = redondear2(
      plantilla.base + proporcion * plantilla.rango + (i % 7) * 1.25,
    );

    // ~11% del catálogo con stock bajo (< 5) para alimentar la alerta de reposición con IA.
    const stock = i % 9 === 0 ? i % 5 : 5 + ((i * 13) % 46);

    const descripcion =
      `${plantilla.parte} para ${compatibilidad}. ${CALIDAD[i % CALIDAD.length]} ` +
      `Código de catálogo ${sku}.`;

    productos.push({
      sku,
      nombre: nombre.length > 160 ? nombre.slice(0, 160) : nombre,
      categoria: plantilla.categoria,
      compatibilidad,
      precio,
      stock,
      // Dos imágenes locales por categoría: /img/<categoria>-<1|2>.webp
      imagen_url: imagenDeCategoria(plantilla.categoria, i),
      descripcion,
    });
  }

  return productos;
}

/**
 * Inserta los 400 productos en un solo bloque (batch insert) si `productos` está vacía.
 * Devuelve { insertados, total, omitido }.
 */
export async function seedProductos() {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    // Evita que dos procesos siembren a la vez al arrancar.
    await client.query('LOCK TABLE productos IN SHARE ROW EXCLUSIVE MODE');

    const conteo = await client.query('SELECT COUNT(*)::int AS total FROM productos');
    const existentes = conteo.rows[0].total;

    if (existentes > 0) {
      await client.query('COMMIT');
      return { insertados: 0, total: existentes, omitido: true };
    }

    const productos = generarProductos(TOTAL_PRODUCTOS);
    const columnas = 8;
    const valores = [];
    const parametros = [];

    for (let i = 0; i < productos.length; i += 1) {
      const producto = productos[i];
      const base = i * columnas;
      valores.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8})`,
      );
      parametros.push(
        producto.sku,
        producto.nombre,
        producto.categoria,
        producto.compatibilidad,
        producto.precio,
        producto.stock,
        producto.imagen_url,
        producto.descripcion,
      );
    }

    // Un único INSERT con 400 filas (3,200 parámetros, muy por debajo del límite de PostgreSQL).
    await client.query(
      `INSERT INTO productos
         (sku, nombre, categoria, compatibilidad, precio, stock, imagen_url, descripcion)
       VALUES ${valores.join(', ')}`,
      parametros,
    );

    await client.query('COMMIT');
    return { insertados: productos.length, total: productos.length, omitido: false };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

const esEjecucionDirecta =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (esEjecucionDirecta) {
  try {
    const resultado = await seedProductos();
    if (resultado.omitido) {
      console.log(`[seed] La tabla productos ya tiene ${resultado.total} registros; no se insertó nada.`);
    } else {
      console.log(`[seed] ${resultado.insertados} productos insertados en un solo batch.`);
    }
  } catch (error) {
    console.error('[seed] Error al sembrar el catálogo:', error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
