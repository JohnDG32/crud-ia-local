import { crearApp } from './app.js';
import { pool, waitForDb } from './config/db.js';
import { seedProductos } from './scripts/seed.js';

const app = crearApp();
const PORT = Number.parseInt(process.env.PORT ?? '3000', 10);

try {
  await waitForDb();
} catch (error) {
  console.error('[api] No se pudo conectar con PostgreSQL:', error.message);
  process.exit(1);
}

try {
  const semilla = await seedProductos();
  if (semilla.insertados > 0) {
    console.log(`[seed] ${semilla.insertados} productos insertados en el catálogo.`);
  }
} catch (error) {
  console.error('[seed] No se pudo preparar el catálogo inicial:', error.message);
}

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[api] Backend escuchando en http://0.0.0.0:${PORT}`);
  console.log(
    `[api] Ollama: ${process.env.OLLAMA_URL ?? 'http://host.docker.internal:11434'} ` +
      `(modelo ${process.env.OLLAMA_MODEL ?? 'qwen2.5:1.5b'})`,
  );
});

let apagando = false;
function apagar(senal) {
  if (apagando) return;
  apagando = true;
  console.log(`[api] ${senal} recibida, cerrando...`);

  const salidaForzada = setTimeout(() => process.exit(1), 10_000);
  salidaForzada.unref();

  server.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
}

process.on('SIGTERM', () => apagar('SIGTERM'));
process.on('SIGINT', () => apagar('SIGINT'));
