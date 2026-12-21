import express from 'express';
import { pool } from './config/db.js';
import { productosRouter } from './routes/productos.js';
import { aiRouter } from './routes/ai.js';

export function crearApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false, error: 'Base de datos no disponible.' });
    }
  });

  // Nginx hace proxy de /api/ a / quitando el prefijo, por eso aquí van en la raíz.
  app.use('/productos', productosRouter);
  app.use('/ai', aiRouter);

  app.use((req, res) => {
    res.status(404).json({ error: `Ruta no encontrada: ${req.method} ${req.originalUrl}` });
  });

  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);

    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'El cuerpo de la petición no es JSON válido.' });
    }
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ error: 'El cuerpo de la petición es demasiado grande.' });
    }

    console.error('[api] Error no controlado:', error);
    return res.status(500).json({ error: 'Error interno del servidor.' });
  });

  return app;
}
