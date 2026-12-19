import pg from 'pg';

const { Pool } = pg;

function entero(valor, porDefecto) {
  const numero = Number.parseInt(valor ?? '', 10);
  return Number.isFinite(numero) ? numero : porDefecto;
}

export const pool = new Pool({
  host: process.env.DB_HOST ?? 'db',
  port: entero(process.env.DB_PORT, 5432),
  user: process.env.DB_USER ?? 'tareas_user',
  password: process.env.DB_PASSWORD ?? 'tareas_pass',
  database: process.env.DB_NAME ?? 'tareas_db',
  max: entero(process.env.DB_POOL_MAX, 5),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on('error', (error) => {
  console.error('[db] Error en un cliente inactivo del pool:', error.message);
});

const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reintenta la conexión al arrancar para tolerar el tiempo de inicialización
 * de PostgreSQL (por ejemplo, mientras se ejecuta db/init/01-schema.sql).
 */
export async function waitForDb({ retries = 30, delayMs = 1000 } = {}) {
  let ultimoError;

  for (let intento = 1; intento <= retries; intento += 1) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (error) {
      ultimoError = error;
      console.warn(`[db] Esperando a PostgreSQL (intento ${intento}/${retries})...`);
      if (intento < retries) await esperar(delayMs);
    }
  }

  throw ultimoError ?? new Error('No se pudo conectar con PostgreSQL.');
}
