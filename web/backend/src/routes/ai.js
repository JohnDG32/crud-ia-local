import { Router } from 'express';
import { pool } from '../db.js';

function enteroEnRango(valor, porDefecto, min, max) {
  const numero = Number.parseInt(valor ?? '', 10);
  if (!Number.isFinite(numero)) return porDefecto;
  return Math.min(Math.max(numero, min), max);
}

const OLLAMA_URL = (process.env.OLLAMA_URL ?? 'http://host.docker.internal:11434').replace(/\/+$/, '');
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? 'qwen2.5:1.5b';
const OLLAMA_KEEP_ALIVE = process.env.OLLAMA_KEEP_ALIVE ?? '5m';
const TIMEOUT_MS = enteroEnRango(process.env.OLLAMA_TIMEOUT_MS, 90_000, 1_000, 600_000);

// Umbral de stock bajo. La consulta no limita la cantidad de productos.
const STOCK_BAJO = 5;

export const aiRouter = Router();

function limpiarTexto(valor, maximo) {
  const texto = String(valor ?? '').replace(/\s+/g, ' ').trim();
  if (maximo <= 0) return '';
  if (texto.length <= maximo) return texto;
  return `${texto.slice(0, maximo).trimEnd()}…`;
}

/**
 * Los modelos pequeños suelen ignorar la instrucción de texto plano.
 * Se limpian restos de markdown para dejar una alerta legible.
 */
function aTextoPlano(texto) {
  return String(texto ?? '')
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\*\*(.+?)\*\*/gs, '$1')
    .replace(/__(.+?)__/gs, '$1')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^([ \t]*)[-*][ \t]+/gm, '$1• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Deja solo texto mostrable: quita restos de JSON, markdown y comillas.
 * Devuelve cadena vacía si el resultado todavía parece JSON crudo.
 */
function limpiarAlerta(valor, maximo = 400) {
  const texto = aTextoPlano(
    String(valor ?? '')
      .replace(/^\s*\{?\s*"alerta"\s*:\s*/i, '')
      .replace(/\\n/g, ' ')
      .replace(/\\"/g, '"')
      .replace(/\\[rt]/g, ' '),
  )
    .replace(/^"+|"+$/g, '')
    .trim();

  if (!texto || texto.includes('{') || texto.includes('}') || /"alerta"\s*:/i.test(texto)) {
    return '';
  }

  return limpiarTexto(texto, maximo);
}

/**
 * Limpia la respuesta de Ollama. Si el modelo devuelve JSON, extrae solo el
 * texto de la alerta e ignora cualquier otro campo (como "prioridad").
 */
function extraerAlerta(bruto) {
  const texto = String(bruto ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  if (!texto) return '';

  try {
    const json = JSON.parse(texto);
    if (typeof json?.alerta !== 'string') return '';
    return limpiarAlerta(json.alerta);
  } catch {
    // No es JSON válido. Solo se acepta texto plano legible, nunca restos
    // de un JSON truncado o malformado (llaves o la clave "alerta").
    if (texto.includes('{') || texto.includes('}') || /"alerta"\s*:/i.test(texto)) {
      return '';
    }
    return limpiarAlerta(texto);
  }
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

function construirPrompt(resumen) {
  // Solo un resumen numérico: sin productos individuales, nombres ni SKUs.
  const categorias = resumen.categorias.length
    ? resumen.categorias
        .map((item) => `${item.categoria} (${item.cantidad})`)
        .join(', ')
    : 'sin categorías afectadas';

  return [
    'Eres un asistente de inventario de un taller de motos.',
    'Recibes SOLO un resumen numérico de productos con stock bajo (menos de 5 unidades); no tienes nombres, SKUs ni detalles individuales.',
    'Escribe en español una recomendación ejecutiva de máximo 2 oraciones, en texto plano.',
    'No uses JSON, markdown, listas, viñetas ni comillas.',
    'No inventes nombres de productos ni cifras distintas a las del resumen.',
    '',
    'Resumen numérico:',
    `- Total de productos con stock bajo: ${resumen.general}`,
    `- Total agotados (stock 0): ${resumen.agotados}`,
    `- Total críticos (stock 1-2): ${resumen.criticos}`,
    `- Total preventivos (stock 3-4): ${resumen.preventivos}`,
    `- Top 3 categorías con más faltantes: ${categorias}`,
    '',
    'Responde únicamente con la recomendación en texto plano.',
  ].join('\n');
}

/**
 * Texto de respaldo generado con los mismos números del resumen cuando la IA
 * falla, tarda demasiado o devuelve una respuesta no utilizable.
 */
function generarAlertaRespaldo(resumen) {
  if (resumen.general === 0) {
    return `No hay repuestos con stock bajo (menos de ${STOCK_BAJO} unidades). El inventario está en orden.`;
  }

  const detalle =
    `${resumen.agotados} agotados, ` +
    `${resumen.criticos} críticos (1-2 u.) y ` +
    `${resumen.preventivos} preventivos (3-4 u.)`;
  const categorias = resumen.categorias.length
    ? ` Las categorías con más faltantes son ${resumen.categorias
        .map((item) => `${item.categoria} (${item.cantidad})`)
        .join(', ')}.`
    : '';

  return `Hay ${resumen.general} repuestos con stock bajo: ${detalle}.${categorias}`;
}

async function consultarOllama(prompt, respaldo) {
  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), TIMEOUT_MS);
  const inicio = Date.now();

  try {
    const respuesta = await fetch(`${OLLAMA_URL}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controlador.signal,
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        prompt,
        stream: false,
        keep_alive: OLLAMA_KEEP_ALIVE,
        options: {
          num_ctx: 1024,
          num_predict: 100,
          temperature: 0.2,
          repeat_penalty: 1.25,
        },
      }),
    });

    const texto = await respuesta.text();
    let datos = null;
    try {
      datos = JSON.parse(texto);
    } catch {
      datos = null;
    }

    if (!respuesta.ok) {
      const detalle = datos?.error ?? limpiarTexto(texto, 300);
      throw new Error(`Ollama respondió ${respuesta.status}${detalle ? `: ${detalle}` : ''}`);
    }

    let bruto = typeof datos?.response === 'string' ? datos.response.trim() : '';

    // Si el JSON externo llegó truncado, intenta rescatar el campo "response".
    if (!bruto) {
      const coincidencia = texto.match(/"response"\s*:\s*"((?:[^"\\]|\\.)*)/);
      if (coincidencia) {
        try {
          bruto = JSON.parse(`"${coincidencia[1]}"`);
        } catch {
          bruto = coincidencia[1];
        }
        bruto = String(bruto ?? '').trim();
      }
    }

    const alerta = extraerAlerta(bruto);
    if (!alerta) {
      console.warn('[ia] Respuesta de Ollama no utilizable; se usa el texto de respaldo.');
    }

    return {
      // Nunca se devuelve JSON crudo: si el parseo falla, va el respaldo real.
      alerta: alerta || respaldo,
      modelo: datos?.model || OLLAMA_MODEL,
      duracion_ms: Date.now() - inicio,
    };
  } catch (error) {
    const motivo = controlador.signal.aborted
      ? `Ollama no respondió en ${Math.round(TIMEOUT_MS / 1000)} s`
      : error.message;
    console.warn(`[ia] ${motivo}; se usa el texto de respaldo.`);

    return {
      alerta: respaldo,
      modelo: 'respaldo',
      duracion_ms: Date.now() - inicio,
    };
  } finally {
    clearTimeout(temporizador);
  }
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
