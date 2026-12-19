import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// El bloque `server` SOLO se usa en desarrollo (`npm run dev`).
// En producción Nginx sirve `dist/` y hace proxy de `/api/` al backend.
//
// Proxy /api: por defecto apunta a Nginx en el puerto 8080 de la VM
// (http://172.25.4.228:8080), que reenvía al backend Express en :3000
// quitando el prefijo /api/. Si ejecutas Vite en otra máquina o el backend
// está publicado directamente en :3000, define VITE_PROXY_TARGET y, en ese
// último caso, descomenta `rewrite`.
const destinoApi = process.env.VITE_PROXY_TARGET ?? 'http://127.0.0.1:8080';

export default defineConfig({
  plugins: [vue()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: destinoApi,
        changeOrigin: true,
        // rewrite: (ruta) => ruta.replace(/^\/api/, ''),
      },
    },
  },
  build: {
    target: 'es2020',
    sourcemap: false,
  },
});
