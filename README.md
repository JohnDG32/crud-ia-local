# Catálogo de repuestos de moto con IA local

CRUD de componentes y repuestos de motos optimizado para equipos de bajos recursos. Funciona en local sin Wi-Fi (`http://localhost:8080`) y en la red local (LAN) mediante la IP del equipo anfitrión:

- **Frontend:** Vue 3 + Vite, CSS puro (sin frameworks CSS), tema claro/oscuro. Incluye panel de alerta de reposición, selección de productos, botón para copiar el pedido a WhatsApp y ajuste rápido de stock ±1.
- **Backend:** Node.js 22 + Express 5 + `pg`.
- **Base de datos:** PostgreSQL 16 Alpine en Docker, tabla `productos`.
- **Proxy/Web:** Nginx Alpine en Docker, publicado en el puerto **8080**.
- **IA local:** Ollama en el host (`host.docker.internal:11434` desde el contenedor) con `qwen2.5:1.5b`.
- **Catálogo inicial:** 400 repuestos realistas insertados en un solo batch por `web/backend/src/scripts/seed.js`.

## Árbol de directorios

```text
proyectos/
├── .gitignore
├── README.md
└── web/
    ├── .env.example
    ├── docker-compose.yml
    ├── backend/
    │   ├── .dockerignore
    │   ├── Dockerfile
    │   ├── package.json
    │   ├── package-lock.json
    │   └── src/
    │       ├── app.js
    │       ├── index.js
    │       ├── config/
    │       │   └── db.js              # pool de PostgreSQL y reintentos de arranque
    │       ├── routes/
    │       │   ├── ai.js              # alerta de stock bajo
    │       │   └── productos.js       # CRUD + paginación obligatoria
    │       ├── scripts/
    │       │   └── seed.js            # 400 productos en un único INSERT
    │       └── services/
    │           ├── imagenes.js        # rutas locales /img/<categoria>-<1|2>.webp
    │           └── ollama.js          # llamada a Ollama, prompt y respaldo
    ├── db/
    │   └── init/
    │       └── 01-schema.sql          # tabla productos + índices
    └── frontend/
        ├── .dockerignore
        ├── Dockerfile
        ├── index.html
        ├── nginx.conf
        ├── package.json
        ├── package-lock.json
        ├── vite.config.js             # 0.0.0.0:5173 + proxy /api
        ├── public/
        │   └── img/                   # 12 imágenes locales (2 por categoría)
        └── src/
            ├── App.vue
            ├── api.js                 # solo rutas relativas /api/...
            ├── main.js
            ├── styles.css
            ├── components/
            │   └── AlertaReposicion.vue
            └── composables/
                └── useWhatsAppOrder.js
```

`node_modules/` y `dist/` son artefactos locales ignorados por `.gitignore`.

## Flujo de red

```text
Navegador (localhost o LAN) ──► http://localhost:8080 o http://<IP_LAN>:8080
                                              │
                                              ▼
                                        nginx:80 (contenedor)
                                          ├── /       ──► /usr/share/nginx/html (Vue compilado)
                                          └── /api/   ──► http://backend:3000/ (elimina el prefijo /api/)
                                                             ├── db:5432 (postgres:16-alpine + volumen pgdata)
                                                             └── host.docker.internal:11434 ──► Ollama del host
```

Solo se publica el puerto `8080`. `db` y `backend` quedan en la red interna `app_net`. El frontend usa únicamente rutas relativas (`/api/...` y `/img/...`), por lo que no depende de una IP fija ni de internet.

## 1. Preparar Ollama en el host

```bash
ollama pull qwen2.5:1.5b

sudo systemctl edit ollama
```

Contenido del override:

```ini
[Service]
Environment="OLLAMA_HOST=0.0.0.0:11434"
Environment="OLLAMA_KEEP_ALIVE=15m"
```

```bash
sudo systemctl daemon-reload
sudo systemctl restart ollama
curl -s http://127.0.0.1:11434/api/tags
```

Si Ollama no corre con systemd: `OLLAMA_HOST=0.0.0.0:11434 OLLAMA_KEEP_ALIVE=15m ollama serve`.

## 2. Arranque con Docker Compose

> **Importante si ya existía la versión de `tareas`:** los scripts de `db/init/` solo se ejecutan cuando el volumen `pgdata` está vacío. Para crear la tabla `productos` desde cero ejecuta `docker compose down -v` antes de levantar (borra los datos anteriores).

```bash
cd web
cp .env.example .env          # En PowerShell: Copy-Item .env.example .env
nano .env                     # cambia POSTGRES_PASSWORD antes del primer arranque
docker compose up -d --build
docker compose ps
```

### Uso sin Wi-Fi (mismo equipo)

Abre **http://localhost:8080** (o `http://127.0.0.1:8080`). El catálogo, las imágenes y la API se sirven desde el propio equipo; no hace falta conexión a internet. Si Ollama no está disponible, la alerta de IA usa el texto de respaldo local.

```bash
curl -s http://localhost:8080/api/health
curl -s "http://localhost:8080/api/productos?page=1&limit=24&search=&categoria="
```

### Uso en la LAN

Averigua la IP local del equipo anfitrión:

```bash
# Linux
hostname -I
# Windows (PowerShell)
ipconfig
```

Abre desde cualquier dispositivo de la misma red: **`http://<IP_LAN>:8080`** (por ejemplo `http://192.168.1.50:8080`).

```bash
curl -s http://<IP_LAN>:8080/api/health
```

Si el firewall está activo (UFW en Linux):

```bash
sudo ufw allow 8080/tcp

SUBRED=$(docker network inspect crud-ia-local_app_net --format '{{(index .IPAM.Config 0).Subnet}}')
sudo ufw allow from "$SUBRED" to any port 11434 proto tcp
```

Al arrancar, el backend ejecuta `seedProductos()`: si `productos` está vacía inserta los 400 repuestos en un único `INSERT`; si ya hay datos no hace nada. También se puede ejecutar manualmente:

```bash
docker compose exec backend npm run seed
```

Comprobaciones rápidas:

```bash
curl -s "http://localhost:8080/api/productos?page=1&limit=24&search=&categoria="
docker compose exec backend node -e "fetch(process.env.OLLAMA_URL + '/api/tags').then(r => r.text()).then(console.log).catch(console.error)"
```

## 3. API REST

Base a través de Nginx (funciona igual con `localhost` o con la IP de la LAN): `http://<host>:8080/api`

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/productos?page=1&limit=24&search=&categoria=` | Listado paginado. Devuelve `{ data, total, page, totalPages }`. |
| `GET` | `/api/productos/:id` | Obtiene un producto. |
| `POST` | `/api/productos` | Crea un producto (`201`). |
| `PUT` / `PATCH` | `/api/productos/:id` | Actualiza un producto (total o parcialmente). |
| `DELETE` | `/api/productos/:id` | Elimina un producto (`204`). |
| `POST` | `/api/ai/resumir` | Alerta corta de reposición con Ollama en JSON. |
| `GET` | `/api/health` | Estado del backend y de PostgreSQL. |

Campos de `productos`:

- `sku`: texto único obligatorio, máx. 40 caracteres, sin espacios (se guarda en mayúsculas).
- `nombre`: texto obligatorio, máx. 160 caracteres.
- `categoria`: `Motor`, `Frenos`, `Transmisión`, `Eléctrico`, `Suspensión` o `Carrocería`.
- `compatibilidad`: texto opcional, máx. 160 (ej. `Honda CG 150`, `Yamaha YBR 125`, `Bajaj Boxer`, `Motos Chinas 150/200cc`).
- `precio`: `NUMERIC(12,2)` mayor o igual a 0.
- `stock`: entero mayor o igual a 0.
- `imagen_url`: una de las 12 rutas locales (`/img/motor-1.webp` … `/img/carroceria-2.webp`). Si se envía vacía, el backend asigna una según la categoría y el SKU; cualquier URL externa se rechaza con `400`.
- `descripcion`: texto opcional, máx. 2000 caracteres.

Paginación:

- `page` por defecto `1`; si queda fuera de rango se ajusta a la última página válida.
- `limit` por defecto `24`, máximo `48`. El frontend siempre pide 24 y nunca se devuelven los 400 registros juntos.
- `search` busca por `nombre` o `sku` sin distinguir mayúsculas (`ILIKE`).
- `categoria` filtra por categoría exacta.

Pool de imágenes local: dos variantes por categoría en `frontend/public/img/` (`motor-1.webp`, `motor-2.webp`, `frenos-1.webp`, …, `carroceria-2.webp`). Nginx las sirve en `/img/...` sin depender de internet.

Ejemplos:

```bash
# Listado paginado y filtrado
curl -s "http://localhost:8080/api/productos?page=1&limit=24&search=kit&categoria=Transmisión"

# Crear
curl -s -X POST http://localhost:8080/api/productos \
  -H 'Content-Type: application/json' \
  -d '{"sku":"MOT-9001","nombre":"Kit de arrastre reforzado","categoria":"Transmisión","compatibilidad":"Honda CG 150","precio":185.5,"stock":8,"descripcion":"Cadena, piñón y corona."}'

# Actualizar solo el stock
curl -s -X PATCH http://localhost:8080/api/productos/4 \
  -H 'Content-Type: application/json' \
  -d '{"stock":12}'

# Eliminar
curl -i -X DELETE http://localhost:8080/api/productos/4

# Alerta de reposición con IA local
curl -s -X POST http://localhost:8080/api/ai/resumir | python3 -m json.tool
```

Respuesta de ejemplo de `POST /api/ai/resumir`:

```json
{
  "prioridad": "ALTA",
  "alerta": "Hay 48 repuestos con stock bajo: 12 agotados, 14 críticos (1-2 u.) y 22 preventivos (3-4 u.). Las categorías con más faltantes son Motor (10), Frenos (9), Transmisión (8).",
  "modelo": "qwen2.5:1.5b",
  "duracion_ms": 3026,
  "totales": { "alta": 12, "media": 14, "baja": 22, "general": 48 },
  "secciones": {
    "alta": [{ "sku": "MOT-0001", "nombre": "Cilindro de motor", "categoria": "Motor", "compatibilidad": "Honda CG 150", "stock": 0 }],
    "media": [],
    "baja": []
  }
}
```

Si Ollama no está disponible se usa el texto de respaldo local; si falla la petición se registra en los logs del backend. La respuesta siempre es JSON.

## 4. Semilla y optimización para bajos recursos

- `web/backend/src/scripts/seed.js` genera 400 productos deterministas (SKU `MOT-0001`, `FRE-0002`, …, 12 imágenes locales repartidas por categoría, ~11% con stock `< 5`) y los inserta en **un solo `INSERT`** de 400 filas dentro de una transacción con bloqueo de tabla para evitar siembras duplicadas.
- `GET /api/productos` siempre pagina y solo selecciona las columnas necesarias.
- `POST /api/ai/resumir` consulta **solo productos con `stock < 5`**, ordenados de menor a mayor stock, y los clasifica en secciones alta/media/baja.
- El prompt enviado a Ollama contiene únicamente un resumen numérico (totales y top 3 categorías), sin nombres ni SKUs individuales.
- `web/backend/src/services/ollama.js` llama a Ollama con `stream: false`, `num_ctx`, `num_predict`, `temperature: 0.2`, `repeat_penalty: 1.25` y `keep_alive`; si la respuesta no es utilizable, devuelve el texto de respaldo generado con los mismos números.
- Si no hay productos con stock bajo, responde sin llamar a Ollama.
- Timeout por defecto de **90 s** (Nginx corta a los 120 s).

Variables disponibles en `web/.env`:

| Variable | Por defecto | Uso |
| --- | --- | --- |
| `OLLAMA_URL` | `http://host.docker.internal:11434` | URL de Ollama desde el contenedor. |
| `OLLAMA_MODEL` | `qwen2.5:1.5b` | Modelo a usar. |
| `OLLAMA_TIMEOUT_MS` | `90000` | Timeout de la petición a Ollama. |
| `OLLAMA_KEEP_ALIVE` | `15m` | Tiempo en RAM; usa `0` para liberar el modelo al terminar. |
| `AI_NUM_CTX` | `512` | Contexto máximo del modelo. |
| `AI_NUM_PREDICT` | `65` | Tokens máximos de respuesta. |

Límites de contenedores en `web/docker-compose.yml`: `db` 128 MB, `backend` 128 MB, `nginx` 32 MB. Los logs rotan a 5 MB × 3 archivos por servicio. PostgreSQL arranca con `shared_buffers=32MB` y `max_connections=20`.

## 5. Modo desarrollo con Vite (puerto 5173)

`frontend/vite.config.js` configura `server: { host: '0.0.0.0', port: 5173, strictPort: true }` y un proxy para `/api`. Por defecto el proxy apunta a Nginx en `http://127.0.0.1:8080`, que reenvía al backend Express; puedes cambiarlo con `VITE_PROXY_TARGET` (por ejemplo `http://<IP_LAN>:8080` si desarrollas desde otra máquina).

```bash
# Desde web/: mantener db, backend y nginx arriba
docker compose up -d db backend nginx

# En otra terminal
cd frontend
npm install
npm run dev
```

Abre `http://localhost:5173` en el equipo o `http://<IP_LAN>:5173` desde la LAN. Si en lugar de Nginx apuntas directo al backend publicado en `:3000`, define `VITE_PROXY_TARGET=http://127.0.0.1:3000` y descomenta la línea `rewrite` de `vite.config.js`.

## 6. Operación diaria

```bash
docker compose logs -f backend        # logs del API
docker compose logs -f nginx          # logs de accesos/errores
docker compose restart backend
docker compose up -d --build          # reconstruir tras cambios de código
docker compose down                   # detener sin borrar datos
docker compose down -v                # detener y borrar el volumen de PostgreSQL
```

Los scripts de `db/init/` solo se ejecutan cuando el volumen `pgdata` está vacío. Para cambios de esquema posteriores, aplícalos con `docker compose exec -T db psql ...` o recrea el volumen en desarrollo.

## 7. Notas de seguridad

- Esta base no incluye autenticación: está pensada para una LAN de confianza. No publiques el puerto `8080` directamente a Internet sin autenticación y TLS.
- No expongas el puerto `11434` de Ollama a la LAN ni a Internet; solo el bridge de Docker necesita alcanzarlo.
- Cambia `POSTGRES_PASSWORD` en `.env` antes del primer arranque y no subas `.env` al repositorio.
