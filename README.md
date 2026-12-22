# Catálogo de repuestos de motos con IA local

Sistema de gestión de inventario para un taller de motos, pensado para equipos con pocos recursos (VM sin GPU). Permite administrar un catálogo de **400 repuestos**, detectar el stock crítico clasificado por prioridad, generar un resumen de reposición con una **IA local (Ollama)** y armar pedidos para enviar por **WhatsApp**, todo desde una red local o sin conexión a internet.

## Descripción y stack técnico

### Alcance real

- **CRUD paginado de 400 repuestos de motos**: alta, edición, eliminación y ajuste rápido de stock (`-` / `+`) desde la tabla; búsqueda por nombre o SKU, filtro por categoría y paginación de 24 registros por página (máximo 48 por API). El catálogo inicial lo genera `seed.js` con datos deterministas.
- **Clasificación de stock crítico por prioridad**: se consideran productos con stock bajo los que tienen menos de 5 unidades, repartidos en tres pestañas:
  - **Alta · Agotados**: stock `0` (prioridad general `ALTA` si existe al menos uno).
  - **Media · Críticos**: stock `1–2` (prioridad `MEDIA` si no hay agotados).
  - **Baja · Preventivos**: stock `3–4` (prioridad `BAJA` si solo hay preventivos).
- **Resumen generado por IA local**: `POST /api/ai/resumir` envía a Ollama únicamente un resumen numérico (totales por prioridad y top 3 de categorías afectadas, sin nombres ni SKUs), recibe una alerta corta en texto plano y la devuelve en JSON junto con los totales y las secciones. Si Ollama falla, tarda demasiado o responde algo inutilizable, se usa un texto de respaldo generado con los mismos números.
- **Exportación de pedidos a WhatsApp**: las tarjetas de la alerta se seleccionan con clic, permiten ajustar unidades (`-` / `+` o campo numérico, de 1 a 999) y se exportan mediante `wa.me/?text=...`. Si el mensaje no cabe en la URL (límite de 3500 caracteres) o el navegador bloquea el portapapeles, se copia al portapapeles como respaldo.
- **Imágenes locales**: dos variantes `.webp` por categoría en `web/frontend/public/img/`; Nginx las sirve en `/img/...` sin depender de internet.

### Stack técnico

| Componente | Versión / imagen | Detalle |
| --- | --- | --- |
| Frontend | Vue `3.5` + Vite `8` (`@vitejs/plugin-vue` `6`) | CSS puro, tema claro/oscuro, compilado en build multi-etapa |
| Backend | Node.js `22` (`>=22.12`) + Express `5.3` + `pg` `8.23` | API REST en ESM |
| Base de datos | PostgreSQL `16` (`postgres:16-alpine`) | Tabla `productos` + índices, volumen `pgdata` |
| Proxy / Web | Nginx (`nginx:alpine`) | Sirve el build de Vue y hace proxy de `/api/` al backend |
| Orquestación | Docker Compose (`web/docker-compose.yml`) | Proyecto `crud-ia-local`, red interna `app_net` |
| IA local | Ollama en el host Linux (MiniOS) con `qwen2.5:1.5b` | Se invoca desde el contenedor vía `host.docker.internal:11434` |
| Entorno de pruebas | VM VirtualBox con MiniOS (sin GPU) | Acceso dual: NAT (sin Wi-Fi) y Adaptador Puente (LAN) |

## Arquitectura y flujo de datos

```text
Navegador (http://localhost:8080  o  http://<IP_LAN>:8080)
   │
   ▼
Nginx :8080  (contenedor "nginx", escucha en :80 interno)
   ├── /        → /usr/share/nginx/html        (Vue 3 compilado)
   └── /api/    → Backend Express :3000        (quita el prefijo /api/)
                     ├── PostgreSQL :5432      (contenedor "db", volumen pgdata, red app_net)
                     └── Ollama Host :11434    (vía host.docker.internal → host-gateway)
```

- Solo se publica el puerto **8080** del host; `db` y `backend` quedan en la red interna `app_net` y no se exponen.
- **Ollama corre fuera de Docker, en el host Linux (MiniOS)**, para aprovechar mejor la memoria de la VM: el modelo no compite con los límites de memoria de los contenedores (`db` 128 MB, `backend` 128 MB, `nginx` 32 MB) y se mantiene cargado en la RAM del host entre peticiones.
- El backend resuelve el host con `extra_hosts: ["host.docker.internal:host-gateway"]` y llama a `OLLAMA_URL` (por defecto `http://host.docker.internal:11434`).
- El frontend usa únicamente rutas relativas (`/api/...` y `/img/...`), por lo que funciona igual desde `localhost` o desde la IP de la LAN.
- Tiempos: Ollama corta a los 90 s por defecto (`OLLAMA_TIMEOUT_MS`), Nginx corta a los 120 s (`proxy_read_timeout`).

## Árbol de archivos

```text
crud-ia-local/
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
    │       ├── app.js                     # rutas /health, /productos y /ai
    │       ├── index.js                   # arranque, espera a PostgreSQL y ejecuta la semilla
    │       ├── config/
    │       │   └── db.js                  # pool pg y reintentos de conexión
    │       ├── routes/
    │       │   ├── ai.js                  # POST /ai/resumir (secciones, totales y prioridad)
    │       │   └── productos.js           # CRUD + paginación obligatoria
    │       ├── scripts/
    │       │   └── seed.js                # 400 repuestos en un único INSERT
    │       └── services/
    │           ├── imagenes.js            # pool de rutas /img/<categoria>-<1|2>.webp
    │           └── ollama.js              # prompt, llamada a Ollama y texto de respaldo
    ├── db/
    │   └── init/
    │       └── 01-schema.sql              # tabla productos + índices
    └── frontend/
        ├── .dockerignore
        ├── Dockerfile                     # build de Vite + etapa Nginx
        ├── index.html
        ├── nginx.conf                     # estáticos, proxy /api/ y caché
        ├── package.json
        ├── package-lock.json
        ├── vite.config.js                 # dev en 0.0.0.0:5173 + proxy /api
        ├── public/
        │   └── img/                       # 2 variantes .webp por cada una de las 6 categorías
        └── src/
            ├── App.vue                    # catálogo, filtros, modal y botón de análisis IA
            ├── api.js                     # llamadas relativas a /api/...
            ├── main.js
            ├── styles.css
            ├── components/
            │   └── AlertaReposicion.vue   # panel IA: pestañas, selección y WhatsApp
            └── composables/
                └── useWhatsAppOrder.js    # mensaje, wa.me y copiado al portapapeles
```

`node_modules/`, `dist/`, `.env` y los dumps locales están ignorados por `.gitignore`.

## Requisitos previos y configuración de Ollama en el host

### 1. Instalación en MiniOS (VM VirtualBox)

Se necesita: Docker Engine + plugin de Docker Compose, Ollama, `git` y `curl` en la VM invitada (el navegador se usa en el host).

```bash
# Docker Engine + plugin docker compose
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"     # cerrar sesión en la VM y volver a entrar
docker --version && docker compose version

# Ollama (crea y habilita el servicio systemd "ollama")
curl -fsSL https://ollama.com/install.sh | sh
ollama --version
```

### 2. Descargar el modelo

```bash
ollama pull qwen2.5:1.5b
ollama list
```

### 3. Ajustar systemd para aceptar peticiones desde Docker y no descargar el modelo cada 30 s

Por defecto Ollama solo escucha en `127.0.0.1` y descarga el modelo de la memoria cuando expira el tiempo de inactividad. Para que los contenedores lo alcancen y lo mantenga caliente:

```bash
sudo systemctl edit ollama
```

Contenido del override:

```ini
[Service]
Environment="OLLAMA_HOST=0.0.0.0:11434"
Environment="OLLAMA_KEEP_ALIVE=15m"
```

> `OLLAMA_KEEP_ALIVE` también admite `-1` para no liberar el modelo nunca mientras el servicio esté activo (útil si la VM tiene RAM suficiente). Si se usa `15m`, el backend envía el mismo valor en cada petición para no contradecir al servicio.

```bash
sudo systemctl daemon-reload
sudo systemctl restart ollama
systemctl show ollama -p Environment
curl -s http://127.0.0.1:11434/api/tags
```

Si Ollama no se ejecuta con systemd: `OLLAMA_HOST=0.0.0.0:11434 OLLAMA_KEEP_ALIVE=15m ollama serve`.

Comprobar que Ollama responde desde el contenedor del backend (con el stack levantado):

```bash
docker compose exec backend node -e "fetch(process.env.OLLAMA_URL + '/api/tags').then(r => r.text()).then(console.log).catch(console.error)"
```

> Si el firewall del host (UFW) está activo, permite el acceso al puerto 8080 y a Ollama solo desde la subred de Docker:
>
> ```bash
> sudo ufw allow 8080/tcp
> SUBRED=$(docker network inspect crud-ia-local_app_net --format '{{(index .IPAM.Config 0).Subnet}}')
> sudo ufw allow from "$SUBRED" to any port 11434 proto tcp
> ```

## Variables de entorno

`docker compose` lee el archivo `web/.env`. Cópialo desde la plantilla antes del primer arranque y cambia la contraseña:

```bash
cd web
cp .env.example .env
nano .env          # en PowerShell: Copy-Item .env.example .env
```

| Variable | Valor de plantilla | Uso |
| --- | --- | --- |
| `POSTGRES_DB` | `tareas_db` | Nombre de la base de datos PostgreSQL. |
| `POSTGRES_USER` | `tareas_user` | Usuario de PostgreSQL. |
| `POSTGRES_PASSWORD` | `cambia_esta_clave` | Contraseña; cámbiala en `.env` antes del primer arranque. |
| `OLLAMA_URL` | `http://host.docker.internal:11434` | URL de Ollama vista desde el contenedor `backend`. |
| `OLLAMA_MODEL` | `qwen2.5:1.5b` | Modelo que genera el resumen de reposición. |
| `OLLAMA_TIMEOUT_MS` | `90000` | Tiempo máximo de espera de Ollama (90 s; Nginx corta a los 120 s). |
| `OLLAMA_KEEP_ALIVE` | `15m` | Tiempo que Ollama mantiene el modelo en RAM tras cada petición (`0` lo libera al instante, `-1` no lo libera). |
| `AI_NUM_CTX` | `512` | Contexto máximo del modelo (valores altos consumen más RAM y tardan más). |
| `AI_NUM_PREDICT` | `65` | Tokens máximos de la respuesta de la IA. |

- `web/.env` está en `.gitignore` y **nunca** debe subirse al repositorio; `web/.env.example` solo contiene valores de plantilla.
- Los valores por defecto de `docker-compose.yml` coinciden con la plantilla, así que el stack arranca incluso antes de editar `.env`.

## Instalación, arranque y precalentamiento

```bash
git clone https://github.com/JohnDG32/crud-ia-local.git
cd crud-ia-local/web
cp .env.example .env
nano .env                      # cambia POSTGRES_PASSWORD
docker compose up -d --build
docker compose ps
```

`docker compose ps` debe mostrar `db`, `backend` y `nginx` en estado `Up` / `healthy`.

> Los scripts de `web/db/init/` solo se ejecutan cuando el volumen `pgdata` está vacío. Si reutilizas un volumen de una versión anterior y no aparece la tabla `productos`, ejecuta `docker compose down -v` (borra los datos) y vuelve a levantar con `docker compose up -d --build`.

Al arrancar, el backend ejecuta la semilla: si `productos` está vacía inserta los 400 repuestos en un solo `INSERT`; si ya hay datos no hace nada. También se puede lanzar a mano:

```bash
docker compose exec backend npm run seed
```

Verificación rápida:

```bash
curl -s http://localhost:8080/api/health
curl -s "http://localhost:8080/api/productos?page=1&limit=24&search=&categoria="
```

### Precalentar el modelo en RAM al iniciar la VM

El primer análisis tras encender la VM es lento porque Ollama carga `qwen2.5:1.5b` desde el disco `.vdi`. Para evitarlo, después de arrancar la VM (y antes de usar el botón de IA) precarga el modelo con `curl` y el mismo `keep_alive` del backend:

```bash
curl -s http://127.0.0.1:11434/api/generate -d '{
  "model": "qwen2.5:1.5b",
  "prompt": "Hola",
  "stream": false,
  "keep_alive": "15m",
  "options": { "num_ctx": 512, "num_predict": 8 }
}'
```

Comprobar que quedó cargado en memoria:

```bash
ollama ps
```

## Conectividad dual en VirtualBox (Online y Offline)

El stack se publica en el puerto **8080** de la VM (mapeado desde el `80` del contenedor Nginx). Según el adaptador de red de VirtualBox se accede de dos formas:

| Escenario | Adaptador VirtualBox | URL de acceso | Uso |
| --- | --- | --- | --- |
| **Sin Wi-Fi (local)** | **NAT** con reenvío de puertos TCP `8080 → 8080` (host → invitado) | `http://localhost:8080` | Operar sin red desde el mismo equipo; al ser `localhost` el navegador habilita `navigator.clipboard` |
| **En LAN (con Wi-Fi)** | **Adaptador Puente** (Bridged) | `http://172.25.4.228:8080` (o la IP DHCP que reciba `eth0`) | Acceso desde celulares y otros equipos de la misma red |

- **NAT (offline)**: en VirtualBox → *Configuración → Red → Adaptador 2 (NAT) → Reenvío de puertos*, regla TCP: puerto host `8080`, puerto invitado `8080`. Todo el catálogo, las imágenes y la API se sirven localmente; no hace falta internet. La alerta de IA usa Ollama del host, que también es local.
- **Adaptador Puente (LAN)**: la VM obtiene IP por DHCP en `eth0` (en el entorno de pruebas, `172.25.4.228`). Averíguala dentro de la VM con:

  ```bash
  ip -4 addr show eth0
  # o
  hostname -I
  ```

  Desde otro equipo o celular de la misma red abre `http://172.25.4.228:8080`. En HTTP plano por IP el navegador puede no exponer `navigator.clipboard`; la app lo maneja con el respaldo `document.execCommand('copy')`.
- En ambos casos las URLs del frontend son relativas (`/api/...`, `/img/...`), así que no hay que recompilar nada al cambiar de adaptador.

## Guía de uso y flujo de WhatsApp

1. **Catálogo**: la tabla muestra 24 repuestos por página con búsqueda por nombre/SKU, filtro por categoría, paginación, tema claro/oscuro, botón **+ Nuevo Repuesto**, edición y eliminación. Los botones `−` / `+` de la columna de stock ajustan la cantidad directamente contra la API (`PATCH /api/productos/:id`).
2. **Análisis de stock**: pulsa **Analizar Stock con IA** (`POST /api/ai/resumir`). Se abre el panel **Alerta de reposición** con la prioridad general (`ALTA`, `MEDIA` o `BAJA`), el texto generado por Ollama y tres pestañas:
   - **Alta · Agotados** (stock `0`).
   - **Media · Críticos** (stock `1–2`).
   - **Baja · Preventivos** (stock `3–4`).
3. **Selección de tarjetas**: haz clic en una tarjeta para añadirla al pedido (se marca con ✓ y una cantidad sugerida `5 − stock`, mínimo 1). **Seleccionar sección** añade todas las tarjetas de la pestaña visible; **Limpiar (n)** vacía la selección. Si no hay tarjetas seleccionadas, el pedido incluye todas las de la pestaña activa con su cantidad sugerida.
4. **Control de unidades**: en cada tarjeta seleccionada aparece `Pedir: − [n] +`; los botones y el campo numérico ajustan la cantidad entre 1 y 999.
5. **Enviar por WhatsApp**: el botón **Enviar por WhatsApp (n)** abre `https://wa.me/?text=<mensaje>` en una pestaña nueva con el pedido formateado (fecha, lista numerada con nombre, compatibilidad, SKU y unidades, y totales). Si la URL codificada supera los 3500 caracteres, abre `https://wa.me/` sin texto y copia el pedido al portapapeles con un aviso.
6. **Respaldo de copiado**: el botón **Copiar** usa `navigator.clipboard.writeText` y, si no está disponible o falla, copia con un `<textarea>` oculto y `document.execCommand('copy')`.

Ejemplo del mensaje generado:

```text
📦 *PEDIDO DE REPUESTOS* · 22/12/2026
Hola, necesito disponibilidad y precio de los siguientes repuestos:

1. *Cilindro de motor* — Honda CG 150
   SKU: MOT-0001 | Pedir: 5 u.

Total ítems: 1 (5 u.). Quedo atento, gracias.
```

## API REST

Base a través de Nginx: `http://<host>:8080/api`

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/productos?page=1&limit=24&search=&categoria=` | Listado paginado. Devuelve `{ data, total, page, totalPages }`. |
| `GET` | `/api/productos/:id` | Obtiene un producto. |
| `POST` | `/api/productos` | Crea un producto (`201`). |
| `PUT` / `PATCH` | `/api/productos/:id` | Actualiza un producto (total o parcialmente). |
| `DELETE` | `/api/productos/:id` | Elimina un producto (`204`). |
| `POST` | `/api/ai/resumir` | Clasifica el stock bajo y genera la alerta con Ollama (JSON). |
| `GET` | `/api/health` | Estado del backend y de PostgreSQL (`{ "ok": true }`). |

- `page` por defecto `1`; si queda fuera de rango se ajusta a la última página válida. `limit` por defecto `24`, máximo `48`.
- `search` filtra por `nombre` o `sku` sin distinguir mayúsculas (`ILIKE`); `categoria` debe ser una de `Motor`, `Frenos`, `Transmisión`, `Eléctrico`, `Suspensión`, `Carrocería`.
- Campos de `productos`: `sku` (único, máx. 40, sin espacios, se guarda en mayúsculas), `nombre` (máx. 160), `categoria`, `compatibilidad` (opcional, máx. 160), `precio` (`NUMERIC(12,2) >= 0`), `stock` (entero `>= 0`), `imagen_url` (una de las rutas locales `/img/<categoria>-<1|2>.webp`; si se envía vacía el backend asigna una y cualquier URL externa se rechaza con `400`), `descripcion` (opcional, máx. 2000).

Ejemplos:

```bash
# Listado paginado y filtrado
curl -s "http://localhost:8080/api/productos?page=1&limit=24&search=kit&categoria=Transmisi%C3%B3n"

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
curl -s -X POST http://localhost:8080/api/ai/resumir
```

Respuesta ilustrativa de `POST /api/ai/resumir`:

```json
{
  "prioridad": "ALTA",
  "alerta": "Hay 48 repuestos con stock bajo: 12 agotados, 14 críticos (1-2 u.) y 22 preventivos (3-4 u.). Las categorías con más faltantes son Motor (10), Frenos (9), Transmisión (8).",
  "modelo": "qwen2.5:1.5b",
  "duracion_ms": 2100,
  "totales": { "alta": 12, "media": 14, "baja": 22, "general": 48 },
  "secciones": {
    "alta": [{ "sku": "MOT-0001", "nombre": "Cilindro de motor", "categoria": "Motor", "compatibilidad": "Honda CG 150", "stock": 0 }],
    "media": [],
    "baja": []
  }
}
```

Si Ollama no está disponible se devuelve el texto de respaldo (con `modelo: "respaldo"`); si no hay productos con stock bajo, responde sin llamar a Ollama (`duracion_ms: 0`). La respuesta siempre es JSON.

## Semilla y optimización para bajos recursos

- `web/backend/src/scripts/seed.js` genera 400 productos deterministas (SKU por categoría, 2 imágenes locales por categoría, ~11 % con stock `< 5`) y los inserta en **un solo `INSERT`** de 400 filas dentro de una transacción con bloqueo de tabla para evitar siembras duplicadas.
- Límites de contenedores en `web/docker-compose.yml`: `db` 128 MB, `backend` 128 MB, `nginx` 32 MB; `NODE_OPTIONS=--max-old-space-size=96`; PostgreSQL con `shared_buffers=32MB` y `max_connections=20`; pool de Node con máximo 10 conexiones; logs rotan a 5 MB × 3 archivos por servicio.
- `GET /api/productos` siempre pagina (24 filas) y selecciona solo las columnas necesarias.
- `POST /api/ai/resumir` consulta solo productos con `stock < 5`, ordenados de menor a mayor stock, y los clasifica en `alta` / `media` / `baja`.
- El prompt enviado a Ollama contiene únicamente un resumen numérico (totales y top 3 categorías), sin nombres ni SKUs individuales.
- `web/backend/src/services/ollama.js` llama a `/api/generate` con `stream: false`, `keep_alive`, `num_ctx`, `num_predict`, `temperature: 0.2` y `repeat_penalty: 1.25`; limpia restos de markdown/JSON y, si la respuesta no es utilizable, devuelve el texto de respaldo.

## Métricas de rendimiento reales

Medidas en la VM MiniOS de VirtualBox **sin GPU**:

| Escenario | Tiempo | Observación |
| --- | --- | --- |
| Arranque en frío (modelo fuera de RAM) | **31.08 s** | Incluye **25.57 s** de carga del modelo desde el disco `.vdi` |
| Análisis en caliente (modelo en RAM) | **2.10 s** | ~**9.59 tokens/s** tras unificar `OLLAMA_KEEP_ALIVE=15m` |

Unificar `OLLAMA_KEEP_ALIVE=15m` en `.env`, en el backend (`web/backend/src/services/ollama.js`, consumido por `ai.js`) y en `systemd` evita que Ollama descargue el modelo entre peticiones y reduce el análisis de ~30 s a ~2 s.

## Solución de problemas conocidos (Troubleshooting)

### Latencia de 20–31 s en el análisis IA

**Causa:** el modelo se descargó de la RAM (valores de `keep_alive` distintos entre `.env`, backend y `systemd`, o inactividad mayor a 5 min), por lo que cada análisis vuelve a cargar `qwen2.5:1.5b` desde el disco `.vdi` de la VM; además, IDEs pesados dentro de la VM compiten por RAM y CPU.

**Solución:**

1. Unifica `OLLAMA_KEEP_ALIVE=15m` (o `-1`) en los tres sitios: `web/.env`, backend (`web/backend/src/services/ollama.js`, que `ai.js` usa al llamar a Ollama) y el override de `systemd`. Tras cambiar `.env`, recrea el backend:

   ```bash
   docker compose up -d --force-recreate backend
   sudo systemctl restart ollama
   ```

2. Precarga el modelo tras encender la VM con el `curl` de *Precalentamiento* y verifica con `ollama ps` que figura cargado.
3. Evita ejecutar IDEs pesados (como VSCodium) dentro de la VM; edita el código desde el host.

### Timeout en `localhost:8080` tras reiniciar la VM

**Causa:** colisión de subred `10.0.3.0/24` entre `eth1` (adaptador **NAT** en Adaptador 2) y el puente `lxcbr0` creado por `lxc-net`. Tras reiniciar, las rutas se cruzan y el reenvío de puertos de VirtualBox deja de llegar a Nginx.

**Solución A — deshabilitar `lxc-net` (rápida):**

```bash
sudo systemctl disable --now lxc-net
sudo systemctl restart docker
cd web && docker compose restart nginx
ip -4 route
```

Si el equipo no usa contenedores LXC, también puedes desactivar el puente de forma permanente en `/etc/default/lxc-net` (`USE_LXC_BRIDGE="false"`) y reiniciar. Tras el reinicio de la VM, `http://localhost:8080` y `curl -s http://localhost:8080/api/health` deben responder de nuevo.

**Solución B — mover NAT al Adaptador 1 (definitiva):**

En VirtualBox, asigna **NAT** al **Adaptador 1** (red `10.0.2.0/24`, que no choca con `lxcbr0`) con el reenvío TCP `8080 → 8080`, y deja el **Adaptador Puente** en el Adaptador 2 para la LAN. Así el conflicto con `10.0.3.0/24` desaparece aunque `lxc-net` vuelva a arrancar.

### Alerta de `blueman-applet` al arrancar MiniOS

Es un aviso inofensivo del applet de Bluetooth del escritorio; no tiene relación con la red, VirtualBox ni Docker. Puedes ignorarlo o desactivar el applet si no usas Bluetooth.

## Operación diaria y desarrollo

```bash
cd web
docker compose logs -f backend        # logs del API
docker compose logs -f nginx          # accesos/errores de Nginx
docker compose restart backend
docker compose up -d --build          # reconstruir tras cambios de código
docker compose down                   # detener sin borrar datos
docker compose down -v                # detener y borrar el volumen de PostgreSQL
```

Modo desarrollo con Vite (puerto 5173, con proxy `/api` hacia Nginx en `127.0.0.1:8080`, configurable con `VITE_PROXY_TARGET`):

```bash
# Desde web/: mantener db, backend y nginx arriba
docker compose up -d db backend nginx

# En otra terminal
cd frontend
npm install
npm run dev
```

## Notas de seguridad

- Esta base no incluye autenticación: está pensada para una LAN de confianza. No publiques el puerto `8080` a internet sin autenticación y TLS.
- No expongas el puerto `11434` de Ollama a la LAN ni a internet; solo el bridge de Docker necesita alcanzarlo.
- Cambia `POSTGRES_PASSWORD` en `web/.env` antes del primer arranque y no subas `.env` al repositorio.

## Flujo de trabajo y uso de IA

- **Gemini**: definición de la arquitectura, diseño de endpoints y redacción de prompts.
- **OpenCode**: implementación del código (backend, frontend, configuración Docker) y refactor del repositorio.
- **GitHub**: control de versiones y despliegue de la rama `main`.
- **MiniOS VM (VirtualBox)**: pruebas de integración y medición de rendimiento sin GPU.
- **Ollama (`qwen2.5:1.5b`)**: único modelo de IA usado en tiempo de ejecución; corre en el host y recibe solo totales numéricos para generar el resumen de reposición, sin enviar datos a servicios externos.
