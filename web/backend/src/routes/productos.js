import { Router } from 'express';
import { pool } from '../config/db.js';
import { IMAGENES_POOL, imagenPorSku } from '../services/imagenes.js';

export const CATEGORIAS = [
  'Motor',
  'Frenos',
  'Transmisión',
  'Eléctrico',
  'Suspensión',
  'Carrocería',
];

const COLUMNAS =
  'id, sku, nombre, categoria, compatibilidad, precio, stock, imagen_url, descripcion, creado_en, actualizado_en';

const LIMITE_DEFECTO = 24;
const LIMITE_MAX = 48;
const PAGINA_MAX = 1_000_000;
const ID_MAX = 2_147_483_647;

const SKU_MAX = 40;
const NOMBRE_MAX = 160;
const COMPATIBILIDAD_MAX = 160;
const DESCRIPCION_MAX = 2000;
const PRECIO_MAX = 99_999_999.99;
const STOCK_MAX = 1_000_000;

// Las imágenes se sirven localmente desde /img/<categoria>-<1|2>.webp.
const IMAGENES_POOL_SET = new Set(IMAGENES_POOL);

export const productosRouter = Router();

function parsearId(valor) {
  if (!/^\d+$/.test(valor)) return null;
  const id = Number(valor);
  return Number.isSafeInteger(id) && id > 0 && id <= ID_MAX ? id : null;
}

function enteroEnRango(valor, porDefecto, minimo, maximo) {
  if (valor === undefined || valor === null || valor === '') return porDefecto;
  const texto = String(valor).trim();
  if (!/^\d+$/.test(texto)) return null;
  const numero = Number.parseInt(texto, 10);
  if (!Number.isSafeInteger(numero) || numero < minimo || numero > maximo) return null;
  return numero;
}

function textoRecortado(valor, maximo) {
  const texto = String(valor ?? '').replace(/\s+/g, ' ').trim();
  return texto.length <= maximo ? texto : texto.slice(0, maximo).trimEnd();
}

function validarPrecio(valor, errores) {
  let numero = valor;
  if (typeof valor === 'string' && valor.trim() !== '') {
    numero = Number(valor.trim().replace(',', '.'));
  }
  if (typeof numero !== 'number' || !Number.isFinite(numero)) {
    errores.push('El precio debe ser un número válido.');
    return undefined;
  }
  if (numero < 0) {
    errores.push('El precio no puede ser negativo.');
    return undefined;
  }
  if (numero > PRECIO_MAX) {
    errores.push(`El precio no puede superar ${PRECIO_MAX}.`);
    return undefined;
  }
  return Math.round(numero * 100) / 100;
}

function validarStock(valor, errores) {
  let numero = valor;
  if (typeof valor === 'string' && valor.trim() !== '') {
    numero = Number(valor.trim());
  }
  if (typeof numero !== 'number' || !Number.isInteger(numero)) {
    errores.push('El stock debe ser un número entero.');
    return undefined;
  }
  if (numero < 0) {
    errores.push('El stock no puede ser negativo.');
    return undefined;
  }
  if (numero > STOCK_MAX) {
    errores.push(`El stock no puede superar ${STOCK_MAX}.`);
    return undefined;
  }
  return numero;
}

/**
 * Valida y normaliza los campos de un producto.
 * En creación (`requerir: true`) exige sku, nombre, categoria, precio y stock.
 * En actualización parcial solo toma los campos presentes en el body.
 */
function validarCampos(body, { requerir = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'El cuerpo debe ser un objeto JSON.' };
  }

  const datos = {};
  const errores = [];

  if (body.sku !== undefined) {
    if (typeof body.sku !== 'string') {
      errores.push('El SKU debe ser texto.');
    } else {
      const sku = body.sku.trim().toUpperCase();
      if (!sku) {
        errores.push('El SKU es obligatorio.');
      } else if (sku.length > SKU_MAX) {
        errores.push(`El SKU no puede superar los ${SKU_MAX} caracteres.`);
      } else if (/\s/.test(sku)) {
        errores.push('El SKU no puede contener espacios.');
      } else {
        datos.sku = sku;
      }
    }
  } else if (requerir) {
    errores.push('El SKU es obligatorio.');
  }

  if (body.nombre !== undefined) {
    if (typeof body.nombre !== 'string') {
      errores.push('El nombre debe ser texto.');
    } else {
      const nombre = body.nombre.replace(/\s+/g, ' ').trim();
      if (!nombre) {
        errores.push('El nombre es obligatorio.');
      } else if (nombre.length > NOMBRE_MAX) {
        errores.push(`El nombre no puede superar los ${NOMBRE_MAX} caracteres.`);
      } else {
        datos.nombre = nombre;
      }
    }
  } else if (requerir) {
    errores.push('El nombre es obligatorio.');
  }

  if (body.categoria !== undefined) {
    if (typeof body.categoria !== 'string' || !CATEGORIAS.includes(body.categoria.trim())) {
      errores.push(`La categoría debe ser una de: ${CATEGORIAS.join(', ')}.`);
    } else {
      datos.categoria = body.categoria.trim();
    }
  } else if (requerir) {
    errores.push('La categoría es obligatoria.');
  }

  if (body.compatibilidad !== undefined) {
    if (typeof body.compatibilidad !== 'string') {
      errores.push('La compatibilidad debe ser texto.');
    } else {
      const compatibilidad = body.compatibilidad.replace(/\s+/g, ' ').trim();
      if (compatibilidad.length > COMPATIBILIDAD_MAX) {
        errores.push(`La compatibilidad no puede superar los ${COMPATIBILIDAD_MAX} caracteres.`);
      } else {
        datos.compatibilidad = compatibilidad;
      }
    }
  }

  if (body.precio !== undefined) {
    const precio = validarPrecio(body.precio, errores);
    if (precio !== undefined) datos.precio = precio;
  } else if (requerir) {
    errores.push('El precio es obligatorio.');
  }

  if (body.stock !== undefined) {
    const stock = validarStock(body.stock, errores);
    if (stock !== undefined) datos.stock = stock;
  } else if (requerir) {
    errores.push('El stock es obligatorio.');
  }

  if (body.imagen_url !== undefined) {
    if (typeof body.imagen_url !== 'string') {
      errores.push('La URL de imagen debe ser texto.');
    } else {
      const imagenUrl = body.imagen_url.trim();
      if (imagenUrl && !IMAGENES_POOL_SET.has(imagenUrl)) {
        errores.push(
          'La imagen debe ser una ruta local válida: /img/<categoria>-<1|2>.webp (por ejemplo /img/motor-1.webp).',
        );
      } else {
        datos.imagen_url = imagenUrl;
      }
    }
  }

  if (body.descripcion !== undefined) {
    if (typeof body.descripcion !== 'string') {
      errores.push('La descripción debe ser texto.');
    } else {
      const descripcion = body.descripcion.trim();
      if (descripcion.length > DESCRIPCION_MAX) {
        errores.push(`La descripción no puede superar los ${DESCRIPCION_MAX} caracteres.`);
      } else {
        datos.descripcion = descripcion;
      }
    }
  }

  if (errores.length > 0) return { error: errores.join(' ') };
  return { datos };
}

function esSkuDuplicado(error) {
  return error?.code === '23505';
}

// GET /productos?page=1&limit=24&search=&categoria= -> listado paginado obligatorio
productosRouter.get('/', async (req, res) => {
  const page = enteroEnRango(req.query.page, 1, 1, PAGINA_MAX);
  if (page === null) return res.status(400).json({ error: 'El parámetro page debe ser un entero positivo.' });

  const limit = enteroEnRango(req.query.limit, LIMITE_DEFECTO, 1, LIMITE_MAX);
  if (limit === null) {
    return res.status(400).json({ error: `El parámetro limit debe ser un entero entre 1 y ${LIMITE_MAX}.` });
  }

  const search = textoRecortado(req.query.search, 80);
  const categoria = textoRecortado(req.query.categoria, 30);

  if (categoria && !CATEGORIAS.includes(categoria)) {
    return res.status(400).json({ error: `Categoría inválida. Usa una de: ${CATEGORIAS.join(', ')}.` });
  }

  const condiciones = [];
  const valores = [];

  if (search) {
    const patron = `%${search.replace(/[\\%_]/g, (caracter) => `\\${caracter}`)}%`;
    valores.push(patron);
    condiciones.push(
      `(nombre ILIKE $${valores.length} ESCAPE '\\' OR sku ILIKE $${valores.length} ESCAPE '\\')`,
    );
  }

  if (categoria) {
    valores.push(categoria);
    condiciones.push(`categoria = $${valores.length}`);
  }

  const where = condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : '';

  const conteo = await pool.query(
    `SELECT COUNT(*)::int AS total FROM productos ${where}`,
    valores,
  );
  const total = conteo.rows[0].total;
  const totalPages = Math.ceil(total / limit);
  // Si la página pedida quedó fuera de rango (por filtros o borrados), se ajusta a la última válida.
  const pagina = totalPages === 0 ? 1 : Math.min(page, totalPages);
  const offset = (pagina - 1) * limit;

  const { rows } = await pool.query(
    `SELECT ${COLUMNAS}
     FROM productos
     ${where}
     ORDER BY id DESC
     LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );

  return res.json({ data: rows, total, page: pagina, totalPages });
});

// GET /productos/:id -> un producto
productosRouter.get('/:id', async (req, res) => {
  const id = parsearId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });

  const { rows } = await pool.query(`SELECT ${COLUMNAS} FROM productos WHERE id = $1`, [id]);
  if (rows.length === 0) return res.status(404).json({ error: 'Producto no encontrado.' });

  return res.json(rows[0]);
});

// POST /productos -> crear producto
productosRouter.post('/', async (req, res) => {
  const { datos, error } = validarCampos(req.body, { requerir: true });
  if (error) return res.status(400).json({ error });

  const imagenUrl = datos.imagen_url || imagenPorSku(datos.categoria, datos.sku);

  try {
    const { rows } = await pool.query(
      `INSERT INTO productos
         (sku, nombre, categoria, compatibilidad, precio, stock, imagen_url, descripcion)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${COLUMNAS}`,
      [
        datos.sku,
        datos.nombre,
        datos.categoria,
        datos.compatibilidad ?? '',
        datos.precio,
        datos.stock,
        imagenUrl,
        datos.descripcion ?? '',
      ],
    );

    return res.status(201).json(rows[0]);
  } catch (err) {
    if (esSkuDuplicado(err)) {
      return res.status(409).json({ error: `Ya existe un producto con el SKU «${datos.sku}».` });
    }
    throw err;
  }
});

async function actualizarProducto(req, res) {
  const id = parsearId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });

  const { datos, error } = validarCampos(req.body);
  if (error) return res.status(400).json({ error });

  const campos = Object.keys(datos);
  if (campos.length === 0) {
    return res.status(400).json({
      error:
        'Debes enviar al menos un campo: sku, nombre, categoria, compatibilidad, precio, stock, imagen_url o descripcion.',
    });
  }

  // Si se envía imagen_url vacía en una actualización, se asigna una imagen local según categoría y SKU.
  if (datos.imagen_url === '') {
    const actual = await pool.query('SELECT sku, categoria FROM productos WHERE id = $1', [id]);
    if (actual.rows.length === 0) return res.status(404).json({ error: 'Producto no encontrado.' });
    datos.imagen_url = imagenPorSku(
      datos.categoria ?? actual.rows[0].categoria,
      datos.sku ?? actual.rows[0].sku,
    );
  }

  const asignaciones = [];
  const valores = [];

  for (const campo of campos) {
    valores.push(datos[campo]);
    asignaciones.push(`${campo} = $${valores.length}`);
  }
  asignaciones.push('actualizado_en = NOW()');
  valores.push(id);

  try {
    const { rows } = await pool.query(
      `UPDATE productos
       SET ${asignaciones.join(', ')}
       WHERE id = $${valores.length}
       RETURNING ${COLUMNAS}`,
      valores,
    );

    if (rows.length === 0) return res.status(404).json({ error: 'Producto no encontrado.' });
    return res.json(rows[0]);
  } catch (err) {
    if (esSkuDuplicado(err)) {
      return res.status(409).json({ error: `Ya existe otro producto con el SKU «${datos.sku}».` });
    }
    throw err;
  }
}

// PUT/PATCH /productos/:id -> actualizar (total o parcialmente)
productosRouter.put('/:id', actualizarProducto);
productosRouter.patch('/:id', actualizarProducto);

// DELETE /productos/:id -> eliminar
productosRouter.delete('/:id', async (req, res) => {
  const id = parsearId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });

  const { rowCount } = await pool.query('DELETE FROM productos WHERE id = $1', [id]);
  if (rowCount === 0) return res.status(404).json({ error: 'Producto no encontrado.' });

  return res.status(204).send();
});
