import { Router } from 'express';
import { pool } from '../config/db.js';
import {
  OLLAMA_MODEL,
  STOCK_BAJO,
  construirPrompt,
  generarAlertaRespaldo,
  consultarOllama,
} from '../services/ollama.js';

export const aiRouter = Router();

function limpiarTexto(valor, maximo) {
  const texto = String(valor ?? '').replace(/\s+/g, ' ').trim();
  if (maximo <= 0) return '';
  if (texto.length <= maximo) return texto;
  return `${texto.slice(0, maximo).trimEnd()}…`;
}

function clasificarProductos(filas) {
  const secciones = { alta: [], media: [], baja: [] };

  for (const fila of filas) {
    const stock = Number(fila.stock);
    const producto = {
      sku: fila.sku,
      nombre: fila.nombre,
      categoria: fila.categoria,
      compatibilidad: fila.compatibilidad ?? '',
      stock,
    };

    if (stock === 0) {
      secciones.alta.push(producto);
    } else if (stock >= 1 && stock <= 2) {
      secciones.media.push(producto);
    } else if (stock >= 3 && stock <= 4) {
      secciones.baja.push(producto);
    }
  }

  return secciones;
}

function calcularPrioridad(secciones) {
  if (secciones.alta.length > 0) return 'ALTA';
  if (secciones.media.length > 0) return 'MEDIA';
  return 'BAJA';
}

function contarCategorias(filas) {
  const conteo = new Map();

  for (const fila of filas) {
    const categoria = limpiarTexto(fila.categoria, 60) || 'Sin categoría';
    conteo.set(categoria, (conteo.get(categoria) ?? 0) + 1);
  }

  return [...conteo.entries()]
    .map(([categoria, cantidad]) => ({ categoria, cantidad }))
    .sort((a, b) => b.cantidad - a.cantidad || a.categoria.localeCompare(b.categoria, 'es'))
    .slice(0, 3);
}

// POST /ai/resumir -> alerta de reposición con todos los productos con stock < 5
aiRouter.post('/resumir', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT sku, nombre, categoria, compatibilidad, stock
     FROM productos
     WHERE stock < $1
     ORDER BY stock ASC, categoria ASC, nombre ASC`,
    [STOCK_BAJO],
  );

  const secciones = clasificarProductos(rows);
  const totales = {
    alta: secciones.alta.length,
    media: secciones.media.length,
    baja: secciones.baja.length,
    general: rows.length,
  };
  const prioridad = calcularPrioridad(secciones);

  const resumen = {
    general: totales.general,
    agotados: totales.alta,
    criticos: totales.media,
    preventivos: totales.baja,
    categorias: contarCategorias(rows),
  };

  if (totales.general === 0) {
    return res.json({
      prioridad,
      alerta: `No hay repuestos con stock bajo (menos de ${STOCK_BAJO} unidades). El inventario está en orden.`,
      modelo: OLLAMA_MODEL,
      duracion_ms: 0,
      totales,
      secciones,
    });
  }

  const respaldo = generarAlertaRespaldo(resumen);
  const resultado = await consultarOllama(construirPrompt(resumen), respaldo);

  return res.json({
    prioridad,
    alerta: resultado.alerta,
    modelo: resultado.modelo,
    duracion_ms: resultado.duracion_ms,
    totales,
    secciones,
  });
});
