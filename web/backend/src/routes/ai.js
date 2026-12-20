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

// Umbral de stock bajo y máximo de productos enviados al modelo (contexto corto en VM modesta).
const STOCK_BAJO = 5;
const MAX_PRODUCTOS = enteroEnRango(process.env.AI_MAX_REGISTROS, 20, 1, 20);

// Órdenes admitidos para la alerta de reposición.
const ORDENES = {
  mas_urgente:
    "ORDER BY stock ASC, CASE WHEN categoria IN ('Motor','Frenos','Transmisión') THEN 0 ELSE 1 END, id ASC",
  menos_urgente: 'ORDER BY stock DESC, id DESC',
};

export const aiRouter = Router();

class ErrorOllama extends Error {
  constructor(mensaje, status = 502) {
    super(mensaje);
    this.status = status;
  }
}

function limpiarTexto(valor, maximo) {
  const texto = String(valor ?? '').replace(/\s+/g, ' ').trim();
  if (maximo <= 0) return '';
  if (texto.length <= maximo) return texto;
  return `${texto.slice(0, maximo).trimEnd()}…`;
}

/**
 * Los modelos pequeños suelen ignorar la instrucción de JSON estricto.
 * Si la salida no es JSON válido, se limpia y se usa como texto de alerta.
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

function construirPrompt(resumen) {
  // Solo un resumen numérico: sin productos individuales, nombres ni SKUs.
  const categorias = resumen.categorias.length
    ? resumen.categorias
        .map((item) => `${item.categoria}: ${item.cantidad}`)
        .join(', ')
    : 'sin categorías afectadas';

  return [
    'Eres un asistente de inventario de un taller de motos.',
    'Recibes SOLO un resumen numérico de productos con stock bajo (menos de 5 unidades); no tienes nombres ni detalles individuales.',
    'Escribe en español, en texto plano, una recomendación de 2 oraciones claras.',
    'No uses JSON, markdown, listas, llaves ni comillas.',
    'No inventes nombres de productos ni cifras distintas a las del resumen.',
    '',
    'Resumen numérico:',
    `- Total agotados (stock 0): ${resumen.agotados}`,
    `- Total críticos (stock 1-4): ${resumen.criticos}`,
    `- Top 3 categorías afectadas (productos con stock bajo): ${categorias}`,
    '',
    'Responde únicamente con las 2 oraciones de recomendación en texto plano.',
  ].join('\n');
}

/**
 * La prioridad se calcula con los datos reales, nunca con la IA.
 */
function calcularPrioridad(productos, agotados = 0) {
  const hayAgotado =
    Number(agotados) > 0 || productos.some((producto) => Number(producto.stock) === 0);
  return hayAgotado ? 'ALTA' : 'MEDIA';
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
 * Limpia la respuesta en texto plano de Ollama. Si el modelo devuelve JSON,
 * extrae solo "alerta" e ignora cualquier otro campo (como "prioridad").
 * Si no hay texto utilizable devuelve cadena vacía para usar el respaldo.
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

/**
 * Texto de respaldo generado con los productos reales cuando la IA falla o
 * devuelve JSON malformado/truncado.
 */
function generarAlertaRespaldo(productos, totalBajo) {
  if (!productos.length) {
    return `No hay repuestos con stock bajo (menos de ${STOCK_BAJO} unidades). El inventario está en orden.`;
  }

  const agotados = productos.filter((producto) => Number(producto.stock) === 0);
  // El respaldo prioriza siempre por menor stock, sea cual sea el orden visible.
  const prioritarios = [...productos]
    .sort((a, b) => Number(a.stock) - Number(b.stock))
    .slice(0, 3);
  const lista = prioritarios
    .map((producto) => `${limpiarTexto(producto.nombre, 60)} (${producto.stock} u.)`)
    .join(', ');
  const accion = agotados.length
    ? 'Repón de inmediato los productos agotados, al menos 5 unidades de cada uno.'
    : 'Repón primero los de menor stock, al menos 5 unidades de cada uno.';

  return `Hay ${totalBajo} repuestos con stock bajo; prioriza ${lista}. ${accion}`;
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
          repeat_penalty: 1.25,
          temperature: 0.1,
          num_ctx: 1024,
          num_predict: 120,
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
      throw new ErrorOllama(
        `Ollama respondió ${respuesta.status}${detalle ? `: ${detalle}` : ''}`,
      );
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
    if (error instanceof ErrorOllama) throw error;

    if (controlador.signal.aborted) {
      throw new ErrorOllama(
        `Ollama no respondió en ${Math.round(TIMEOUT_MS / 1000)} s. El modelo puede estar cargándose; intenta de nuevo.`,
        504,
      );
    }

    const codigo = error.cause?.code ?? error.code ?? error.message;
    throw new ErrorOllama(
      `No se pudo conectar con Ollama en ${OLLAMA_URL} (${codigo}). ` +
        'Verifica que Ollama esté activo y escuchando en 0.0.0.0:11434 en el host.',
      502,
    );
  } finally {
    clearTimeout(temporizador);
  }
}

// POST /ai/resumir -> alerta corta de reposición con Ollama sobre productos con stock < 5
aiRouter.post('/resumir', async (req, res) => {
  const orden = req.body?.orden === 'menos_urgente' ? 'menos_urgente' : 'mas_urgente';
  const ordenSql = ORDENES[orden];

  const [bajos, conteo, categoriasAfectadas] = await Promise.all([
    pool.query(
      `SELECT sku, nombre, categoria, stock
       FROM productos
       WHERE stock < $1
       ${ordenSql}
       LIMIT $2`,
      [STOCK_BAJO, MAX_PRODUCTOS],
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total,
              (COUNT(*) FILTER (WHERE stock = 0))::int AS agotados,
              (COUNT(*) FILTER (WHERE stock BETWEEN 1 AND 4))::int AS criticos
       FROM productos
       WHERE stock < $1`,
      [STOCK_BAJO],
    ),
    pool.query(
      `SELECT categoria, COUNT(*)::int AS cantidad
       FROM productos
       WHERE stock < $1
       GROUP BY categoria
       ORDER BY cantidad DESC, categoria ASC
       LIMIT 3`,
      [STOCK_BAJO],
    ),
  ]);

  const totalBajo = conteo.rows[0].total;
  const agotadosTotal = conteo.rows[0].agotados;
  const criticosTotal = conteo.rows[0].criticos;
  const productos = bajos.rows;
  const prioridad = calcularPrioridad(productos, agotadosTotal);

  if (totalBajo === 0) {
    return res.json({
      alerta: `No hay repuestos con stock bajo (menos de ${STOCK_BAJO} unidades). El inventario está en orden.`,
      prioridad: 'MEDIA',
      modelo: OLLAMA_MODEL,
      total_bajo_stock: 0,
      productos_enviados: 0,
      productos_criticos: [],
      truncado: false,
      orden,
      duracion_ms: 0,
    });
  }

  const resumen = {
    total: Number(totalBajo) || 0,
    agotados: Number(agotadosTotal) || 0,
    criticos: Number(criticosTotal) || 0,
    categorias: (categoriasAfectadas.rows ?? []).slice(0, 3).map((item) => ({
      categoria: limpiarTexto(item.categoria, 30),
      cantidad: Number(item.cantidad) || 0,
    })),
  };

  const prompt = construirPrompt(resumen);
  const respaldo = generarAlertaRespaldo(productos, totalBajo);

  try {
    const resultado = await consultarOllama(prompt, respaldo);
    return res.json({
      alerta: resultado.alerta,
      prioridad,
      modelo: resultado.modelo,
      total_bajo_stock: totalBajo,
      productos_enviados: productos.length,
      productos_criticos: productos.map(({ sku, nombre, categoria, stock }) => ({
        sku,
        nombre,
        categoria,
        stock,
      })),
      truncado: totalBajo > productos.length,
      orden,
      duracion_ms: resultado.duracion_ms,
    });
  } catch (error) {
    const status = error instanceof ErrorOllama ? error.status : 502;
    console.error(`[ia] ${error.message}`);
    return res.status(status).json({ error: error.message });
  }
});
