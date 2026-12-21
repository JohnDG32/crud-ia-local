<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { aiApi, productosApi } from './api.js';
import AlertaReposicion from './components/AlertaReposicion.vue';

const CATEGORIAS = ['Motor', 'Frenos', 'Transmisión', 'Eléctrico', 'Suspensión', 'Carrocería'];

const COMPATIBILIDADES = [
  'Honda CG 150',
  'Yamaha YBR 125',
  'Bajaj Boxer 150',
  'Bajaj Boxer 100',
  'Motos Chinas 150cc',
  'Motos Chinas 200cc',
  'Honda XR 150',
  'Yamaha FZ 16',
  'Suzuki AX 100',
  'Honda CB 190R',
  'Bajaj Pulsar 180',
  'Universal 150/200cc',
  'Honda CG 125',
  'Yamaha Crypton 110',
];

const LIMITE = 24;
const UMBRAL_STOCK_BAJO = 5;
const IMAGENES_POR_CATEGORIA = {
  Motor: ['/img/motor-1.webp', '/img/motor-2.webp'],
  Frenos: ['/img/frenos-1.webp', '/img/frenos-2.webp'],
  Transmisión: ['/img/transmision-1.webp', '/img/transmision-2.webp'],
  Eléctrico: ['/img/electrico-1.webp', '/img/electrico-2.webp'],
  Suspensión: ['/img/suspension-1.webp', '/img/suspension-2.webp'],
  Carrocería: ['/img/carroceria-1.webp', '/img/carroceria-2.webp'],
};

const IMAGENES_POOL = Object.entries(IMAGENES_POR_CATEGORIA).flatMap(
  ([nombreCategoria, urls]) =>
    urls.map((url, indice) => ({ url, etiqueta: `${nombreCategoria} · variante ${indice + 1}` })),
);

const IMAGENES_VALIDAS = new Set(IMAGENES_POOL.map((imagen) => imagen.url));

// SVG inline liviano (data URI) que sustituye la imagen si falta el archivo local.
const IMAGEN_FALLBACK = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120" viewBox="0 0 160 120">' +
    '<rect width="160" height="120" fill="#e4e8ee"/>' +
    '<g fill="none" stroke="#8c98a8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="48" cy="80" r="19"/><circle cx="114" cy="80" r="19"/>' +
    '<path d="M48 80 72 48h24l18 32M72 48h16M64 96h34"/></g>' +
    '<text x="80" y="113" text-anchor="middle" font-family="Arial,sans-serif" font-size="9" fill="#6b7686">SIN IMAGEN</text>' +
    '</svg>',
)}`;

const formatoNumero = new Intl.NumberFormat('es-BO', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// ---------------------------------------------------------------------------
// Estado del catálogo
// ---------------------------------------------------------------------------

const productos = ref([]);
const total = ref(0);
const pagina = ref(1);
const totalPaginas = ref(1);
const busqueda = ref('');
const categoria = ref('');
const cargando = ref(true);
const errorCarga = ref('');
const eliminandoId = ref(null);
const stockEnCurso = reactive({});
const aviso = ref(null);
const solicitudActual = ref(0);

const oscuro = ref(false);

// ---------------------------------------------------------------------------
// Estado del modal Crear / Editar
// ---------------------------------------------------------------------------

const modalAbierto = ref(false);
const guardando = ref(false);
const errorFormulario = ref('');
const skuInput = ref(null);
const formulario = reactive({
  id: null,
  sku: '',
  nombre: '',
  categoria: 'Motor',
  compatibilidad: '',
  precio: '',
  stock: '',
  imagen_url: '',
  descripcion: '',
});
const editando = computed(() => formulario.id !== null);

// ---------------------------------------------------------------------------
// Estado de la IA
// ---------------------------------------------------------------------------

const analizando = ref(false);
const alertaIa = ref(null);
const errorIa = ref('');

let temporizadorBusqueda;
let temporizadorAviso;

const hayFiltros = computed(() => busqueda.value.trim() !== '' || categoria.value !== '');

const rangoTexto = computed(() => {
  if (total.value === 0) return 'Sin resultados';
  const desde = (pagina.value - 1) * LIMITE + 1;
  const hasta = Math.min(pagina.value * LIMITE, total.value);
  return `Mostrando ${desde}–${hasta} de ${total.value} repuestos`;
});

function formatearPrecio(valor) {
  return `Bs ${formatoNumero.format(Number(valor) || 0)}`;
}

function claseStock(stock) {
  const cantidad = Number(stock) || 0;
  if (cantidad < UMBRAL_STOCK_BAJO) return 'stock--bajo';
  if (cantidad < 15) return 'stock--medio';
  return 'stock--ok';
}

function usarFallback(evento) {
  const imagen = evento.target;
  if (imagen.dataset.fallback === '1') return;
  imagen.dataset.fallback = '1';
  imagen.src = IMAGEN_FALLBACK;
}

// ---------------------------------------------------------------------------
// Carga paginada
// ---------------------------------------------------------------------------

async function cargarProductos() {
  const idSolicitud = ++solicitudActual.value;
  cargando.value = true;
  errorCarga.value = '';

  try {
    const datos = await productosApi.listar({
      page: pagina.value,
      limit: LIMITE,
      search: busqueda.value.trim(),
      categoria: categoria.value,
    });

    if (idSolicitud !== solicitudActual.value) return;

    productos.value = datos.data;
    total.value = datos.total;
    totalPaginas.value = Math.max(1, datos.totalPages);
    if (datos.page !== pagina.value) pagina.value = datos.page;
  } catch (error) {
    if (idSolicitud !== solicitudActual.value) return;
    productos.value = [];
    errorCarga.value = error.message;
  } finally {
    if (idSolicitud === solicitudActual.value) cargando.value = false;
  }
}

function cambiarPagina(delta) {
  const destino = pagina.value + delta;
  if (destino < 1 || destino > totalPaginas.value) return;
  pagina.value = destino;
  cargarProductos();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function limpiarFiltros() {
  busqueda.value = '';
  categoria.value = '';
}

watch(busqueda, () => {
  clearTimeout(temporizadorBusqueda);
  temporizadorBusqueda = setTimeout(() => {
    pagina.value = 1;
    cargarProductos();
  }, 300);
});

watch(categoria, () => {
  pagina.value = 1;
  cargarProductos();
});

// ---------------------------------------------------------------------------
// Avisos y tema
// ---------------------------------------------------------------------------

function mostrarAviso(texto, tipo = 'ok') {
  aviso.value = { texto, tipo };
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => {
    aviso.value = null;
  }, 4000);
}

function aplicarTema(valor) {
  oscuro.value = valor;
  document.documentElement.dataset.theme = valor ? 'dark' : 'light';
}

function alternarTema() {
  const nuevo = !oscuro.value;
  aplicarTema(nuevo);
  try {
    localStorage.setItem('taller-tema', nuevo ? 'dark' : 'light');
  } catch {
    /* almacenamiento no disponible: el tema solo dura la sesión */
  }
}

// ---------------------------------------------------------------------------
// Modal Crear / Editar
// ---------------------------------------------------------------------------

function bloquearScroll(bloquear) {
  document.body.style.overflow = bloquear ? 'hidden' : '';
}

function abrirNuevo() {
  Object.assign(formulario, {
    id: null,
    sku: '',
    nombre: '',
    categoria: categoria.value || 'Motor',
    compatibilidad: '',
    precio: '',
    stock: '',
    imagen_url: '',
    descripcion: '',
  });
  errorFormulario.value = '';
  modalAbierto.value = true;
  bloquearScroll(true);
  nextTick(() => skuInput.value?.focus());
}

function abrirEditar(producto) {
  const imagenActual = producto.imagen_url ?? '';
  Object.assign(formulario, {
    id: producto.id,
    sku: producto.sku ?? '',
    nombre: producto.nombre ?? '',
    categoria: producto.categoria ?? 'Motor',
    compatibilidad: producto.compatibilidad ?? '',
    precio: producto.precio !== null && producto.precio !== undefined ? String(producto.precio) : '',
    stock: producto.stock !== null && producto.stock !== undefined ? String(producto.stock) : '',
    // Las imágenes antiguas externas se reemplazan al guardar por una ruta local.
    imagen_url: IMAGENES_VALIDAS.has(imagenActual) ? imagenActual : '',
    descripcion: producto.descripcion ?? '',
  });
  errorFormulario.value = '';
  modalAbierto.value = true;
  bloquearScroll(true);
  nextTick(() => skuInput.value?.focus());
}

function cerrarModal() {
  if (guardando.value) return;
  modalAbierto.value = false;
  errorFormulario.value = '';
  bloquearScroll(false);
}

async function guardarProducto() {
  if (guardando.value) return;

  const sku = formulario.sku.trim().toUpperCase();
  const nombre = formulario.nombre.replace(/\s+/g, ' ').trim();
  const compatibilidad = formulario.compatibilidad.replace(/\s+/g, ' ').trim();
  const imagenUrl = formulario.imagen_url.trim();
  const descripcion = formulario.descripcion.trim();
  const precioTexto = String(formulario.precio ?? '').trim().replace(',', '.');
  const precio = Number(precioTexto);
  const stockTexto = String(formulario.stock ?? '').trim();
  const stock = Number(stockTexto);

  if (!sku) {
    errorFormulario.value = 'El SKU es obligatorio.';
    skuInput.value?.focus();
    return;
  }
  if (sku.length > 40) {
    errorFormulario.value = 'El SKU no puede superar los 40 caracteres.';
    return;
  }
  if (/\s/.test(sku)) {
    errorFormulario.value = 'El SKU no puede contener espacios.';
    return;
  }
  if (!nombre) {
    errorFormulario.value = 'El nombre es obligatorio.';
    return;
  }
  if (nombre.length > 160) {
    errorFormulario.value = 'El nombre no puede superar los 160 caracteres.';
    return;
  }
  if (!CATEGORIAS.includes(formulario.categoria)) {
    errorFormulario.value = 'Selecciona una categoría válida.';
    return;
  }
  if (compatibilidad.length > 160) {
    errorFormulario.value = 'La compatibilidad no puede superar los 160 caracteres.';
    return;
  }
  if (precioTexto === '' || !Number.isFinite(precio) || precio < 0) {
    errorFormulario.value = 'El precio debe ser un número mayor o igual a 0.';
    return;
  }
  if (precio > 99_999_999.99) {
    errorFormulario.value = 'El precio es demasiado alto.';
    return;
  }
  if (stockTexto === '' || !Number.isInteger(stock) || stock < 0) {
    errorFormulario.value = 'El stock debe ser un número entero mayor o igual a 0.';
    return;
  }
  if (stock > 1_000_000) {
    errorFormulario.value = 'El stock es demasiado alto.';
    return;
  }
  if (imagenUrl && !IMAGENES_VALIDAS.has(imagenUrl)) {
    errorFormulario.value = 'Selecciona una imagen local válida del catálogo.';
    return;
  }
  if (descripcion.length > 2000) {
    errorFormulario.value = 'La descripción no puede superar los 2000 caracteres.';
    return;
  }

  const payload = {
    sku,
    nombre,
    categoria: formulario.categoria,
    compatibilidad,
    precio: Math.round(precio * 100) / 100,
    stock,
    imagen_url: imagenUrl,
    descripcion,
  };

  const idEditado = formulario.id;
  guardando.value = true;
  errorFormulario.value = '';

  try {
    if (idEditado !== null) {
      await productosApi.actualizar(idEditado, payload);
    } else {
      await productosApi.crear(payload);
    }

    guardando.value = false;
    modalAbierto.value = false;
    bloquearScroll(false);

    if (idEditado === null) pagina.value = 1;
    mostrarAviso(idEditado === null ? 'Repuesto creado correctamente.' : 'Cambios guardados.');
    await cargarProductos();
  } catch (error) {
    errorFormulario.value = error.message;
  } finally {
    guardando.value = false;
  }
}

async function eliminarProducto(producto) {
  if (eliminandoId.value !== null) return;

  const confirmado = window.confirm(
    `¿Eliminar «${producto.nombre}» (${producto.sku})? Esta acción no se puede deshacer.`,
  );
  if (!confirmado) return;

  eliminandoId.value = producto.id;

  try {
    await productosApi.eliminar(producto.id);
    mostrarAviso('Repuesto eliminado.');
    if (productos.value.length === 1 && pagina.value > 1) pagina.value -= 1;
    await cargarProductos();
  } catch (error) {
    mostrarAviso(error.message, 'error');
  } finally {
    eliminandoId.value = null;
  }
}

async function cambiarStock(producto, delta) {
  if (stockEnCurso[producto.id]) return;

  const nuevoStock = Number(producto.stock) + delta;
  if (!Number.isInteger(nuevoStock) || nuevoStock < 0) return;

  stockEnCurso[producto.id] = true;

  try {
    const actualizado = await productosApi.actualizarStock(producto.id, nuevoStock);
    const indice = productos.value.findIndex((item) => item.id === producto.id);
    if (indice !== -1) {
      productos.value[indice] = { ...productos.value[indice], ...actualizado };
    }

    // Mantén sincronizadas las secciones de la alerta si está visible.
    const secciones = alertaIa.value?.secciones;
    if (secciones) {
      for (const lista of Object.values(secciones)) {
        const item = Array.isArray(lista)
          ? lista.find((productoLista) => productoLista.sku === producto.sku)
          : null;
        if (item) {
          item.stock = actualizado.stock;
          break;
        }
      }
    }
    const critico = alertaIa.value?.productos_criticos?.find((item) => item.sku === producto.sku);
    if (critico) critico.stock = actualizado.stock;

    mostrarAviso(`Stock de ${producto.sku} actualizado a ${actualizado.stock}.`);
  } catch (error) {
    mostrarAviso(error.message, 'error');
  } finally {
    delete stockEnCurso[producto.id];
  }
}

// ---------------------------------------------------------------------------
// Alerta de stock con IA local
// ---------------------------------------------------------------------------

/**
 * El endpoint no siempre envía el id del producto; se usa el SKU como
 * identificador estable para poder seleccionar tarjetas entre pestañas.
 */
function normalizarAlerta(datos) {
  if (!datos) return datos;

  if (datos.secciones) {
    for (const clave of ['alta', 'media', 'baja']) {
      const lista = Array.isArray(datos.secciones[clave]) ? datos.secciones[clave] : [];
      datos.secciones[clave] = lista.map((producto) => ({
        ...producto,
        id: producto.id ?? producto.sku,
      }));
    }
  }

  if (Array.isArray(datos.productos_criticos)) {
    datos.productos_criticos = datos.productos_criticos.map((producto) => ({
      ...producto,
      id: producto.id ?? producto.sku,
    }));
  }

  return datos;
}

async function analizarStock() {
  if (analizando.value) return;
  analizando.value = true;
  errorIa.value = '';
  alertaIa.value = null;

  try {
    const datos = normalizarAlerta(await aiApi.analizarStock());
    alertaIa.value = datos;
  } catch (error) {
    errorIa.value = error.message;
  } finally {
    analizando.value = false;
  }
}

function cerrarIa() {
  alertaIa.value = null;
  errorIa.value = '';
}

// ---------------------------------------------------------------------------
// Ciclo de vida
// ---------------------------------------------------------------------------

function alPulsarTecla(evento) {
  if (evento.key === 'Escape' && modalAbierto.value) cerrarModal();
}

onMounted(() => {
  let temaGuardado = null;
  try {
    temaGuardado = localStorage.getItem('taller-tema');
  } catch {
    temaGuardado = null;
  }
  const prefiereOscuro =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  aplicarTema(temaGuardado ? temaGuardado === 'dark' : prefiereOscuro);

  window.addEventListener('keydown', alPulsarTecla);
  cargarProductos();
});

onBeforeUnmount(() => {
  clearTimeout(temporizadorBusqueda);
  clearTimeout(temporizadorAviso);
  window.removeEventListener('keydown', alPulsarTecla);
  bloquearScroll(false);
});
</script>

<template>
  <div class="app">
    <header class="topbar">
      <div class="brand">
        <span class="brand__mark" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            width="24"
            height="24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <circle cx="5.5" cy="17" r="3.5" />
            <circle cx="18.5" cy="17" r="3.5" />
            <path d="M5.5 17 9 9h5l3 8M9 9h3M14 9l1.5-4H18" />
          </svg>
        </span>
        <div>
          <p class="eyebrow">Taller · Inventario LAN</p>
          <h1>Repuestos de Moto</h1>
        </div>
      </div>

      <div class="topbar__actions">
        <button
          class="btn btn--ghost-invert"
          type="button"
          :aria-pressed="oscuro"
          @click="alternarTema"
        >
          {{ oscuro ? 'Modo claro' : 'Modo oscuro' }}
        </button>
        <button class="btn btn--ai" type="button" :disabled="analizando" @click="analizarStock">
          <span v-if="analizando" class="spinner" aria-hidden="true"></span>
          {{ analizando ? 'Analizando…' : 'Analizar Stock con IA' }}
        </button>
        <button class="btn btn--primary" type="button" @click="abrirNuevo">
          + Nuevo Repuesto
        </button>
      </div>
    </header>

    <section class="toolbar" aria-label="Búsqueda y filtros">
      <div class="search-box">
        <svg
          class="search-box__icon"
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4.5 4.5" />
        </svg>
        <input
          v-model="busqueda"
          class="search-box__input"
          type="search"
          placeholder="Buscar por nombre o SKU…"
          aria-label="Buscar repuesto por nombre o SKU"
          autocomplete="off"
          spellcheck="false"
        />
        <button
          v-if="busqueda"
          class="search-box__clear"
          type="button"
          aria-label="Limpiar búsqueda"
          @click="busqueda = ''"
        >
          ×
        </button>
      </div>

      <select v-model="categoria" class="category-select" aria-label="Filtrar por categoría">
        <option value="">Todas las categorías</option>
        <option v-for="item in CATEGORIAS" :key="item" :value="item">{{ item }}</option>
      </select>

      <p class="toolbar__count" aria-live="polite">
        {{ cargando ? 'Cargando catálogo…' : rangoTexto }}
      </p>
    </section>

    <AlertaReposicion
      v-if="analizando || alertaIa || errorIa"
      :analizando="analizando"
      :alerta="alertaIa"
      :error="errorIa"
      @cerrar="cerrarIa"
      @aviso="mostrarAviso"
    />

    <p v-if="aviso" class="toast" :class="`toast--${aviso.tipo}`" role="status">
      {{ aviso.texto }}
    </p>

    <main class="catalog" aria-label="Catálogo de repuestos">
      <div v-if="errorCarga" class="state state--error" role="alert">
        <p class="state__title">No se pudo cargar el catálogo</p>
        <p class="state__text">{{ errorCarga }}</p>
        <button class="btn btn--primary" type="button" @click="cargarProductos">
          Reintentar
        </button>
      </div>

      <div v-else-if="cargando" class="grid" aria-busy="true" aria-label="Cargando repuestos">
        <div v-for="n in 8" :key="n" class="card card--skeleton" aria-hidden="true">
          <div class="skeleton skeleton--media"></div>
          <div class="card__body">
            <div class="skeleton skeleton--line skeleton--short"></div>
            <div class="skeleton skeleton--line"></div>
            <div class="skeleton skeleton--line skeleton--mid"></div>
            <div class="skeleton skeleton--line skeleton--price"></div>
          </div>
        </div>
      </div>

      <div v-else-if="productos.length === 0" class="state">
        <p class="state__title">
          {{ hayFiltros ? 'Sin coincidencias' : 'El catálogo está vacío' }}
        </p>
        <p class="state__text">
          {{
            hayFiltros
              ? 'Prueba con otro nombre, SKU o categoría.'
              : 'Crea el primer repuesto con el botón «Nuevo Repuesto».'
          }}
        </p>
        <button
          v-if="hayFiltros"
          class="btn btn--ghost"
          type="button"
          @click="limpiarFiltros"
        >
          Limpiar filtros
        </button>
      </div>

      <template v-else>
        <div class="grid">
          <article v-for="producto in productos" :key="producto.id" class="card">
            <div class="card__media">
              <img
                class="card__img"
                :src="producto.imagen_url || IMAGEN_FALLBACK"
                :alt="`Imagen de ${producto.nombre}`"
                width="160"
                height="120"
                loading="lazy"
                decoding="async"
                @error="usarFallback"
              />
              <span class="stock" :class="claseStock(producto.stock)">
                {{ producto.stock }} en stock
              </span>
            </div>

            <div class="card__body">
              <div class="card__meta">
                <span class="sku">{{ producto.sku }}</span>
                <span class="cat-chip">{{ producto.categoria }}</span>
              </div>
              <h2 class="card__title" :title="producto.nombre">{{ producto.nombre }}</h2>
              <p class="card__compat" :title="producto.compatibilidad || 'Universal'">
                {{ producto.compatibilidad || 'Compatibilidad universal' }}
              </p>
              <p class="card__price">{{ formatearPrecio(producto.precio) }}</p>

              <div class="card__stock-bar">
                <span class="card__stock-label">Ajustar stock</span>
                <div class="stock-stepper" role="group" :aria-label="`Ajustar stock de ${producto.nombre}`">
                  <button
                    class="stock-stepper__btn"
                    type="button"
                    :disabled="Boolean(stockEnCurso[producto.id]) || Number(producto.stock) <= 0"
                    :aria-label="`Restar una unidad a ${producto.sku}`"
                    @click="cambiarStock(producto, -1)"
                  >
                    −1
                  </button>
                  <span class="stock-stepper__value" aria-live="polite">{{ producto.stock }}</span>
                  <button
                    class="stock-stepper__btn"
                    type="button"
                    :disabled="Boolean(stockEnCurso[producto.id])"
                    :aria-label="`Sumar una unidad a ${producto.sku}`"
                    @click="cambiarStock(producto, 1)"
                  >
                    +1
                  </button>
                </div>
              </div>
            </div>

            <div class="card__actions">
              <button class="btn btn--small" type="button" @click="abrirEditar(producto)">
                Editar
              </button>
              <button
                class="btn btn--small btn--danger"
                type="button"
                :disabled="eliminandoId === producto.id"
                @click="eliminarProducto(producto)"
              >
                {{ eliminandoId === producto.id ? 'Eliminando…' : 'Eliminar' }}
              </button>
            </div>
          </article>
        </div>

        <nav class="pagination" aria-label="Paginación del catálogo">
          <button
            class="btn btn--ghost"
            type="button"
            :disabled="pagina <= 1"
            @click="cambiarPagina(-1)"
          >
            ← Anterior
          </button>
          <span class="pagination__info">
            Página <strong>{{ pagina }}</strong> de <strong>{{ totalPaginas }}</strong>
          </span>
          <button
            class="btn btn--ghost"
            type="button"
            :disabled="pagina >= totalPaginas"
            @click="cambiarPagina(1)"
          >
            Siguiente →
          </button>
        </nav>
      </template>
    </main>

    <footer class="footer">
      <span>Vue 3 + Express + PostgreSQL 16</span>
      <span class="footer__dot" aria-hidden="true">·</span>
      <span>Alertas con Ollama <code>qwen2.5:1.5b</code></span>
      <span class="footer__dot" aria-hidden="true">·</span>
      <span>Red local · Vite <code>:5173</code></span>
    </footer>

    <Teleport to="body">
      <div
        v-if="modalAbierto"
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-titulo"
        @click.self="cerrarModal"
      >
        <div class="modal__panel">
          <header class="modal__head">
            <div>
              <p class="eyebrow eyebrow--dark">Catálogo de repuestos</p>
              <h2 id="modal-titulo">{{ editando ? 'Editar repuesto' : 'Nuevo repuesto' }}</h2>
            </div>
            <button
              class="modal__close"
              type="button"
              aria-label="Cerrar ventana"
              :disabled="guardando"
              @click="cerrarModal"
            >
              ×
            </button>
          </header>

          <form class="form" novalidate @submit.prevent="guardarProducto">
            <div class="form__grid">
              <div class="field">
                <label for="campo-sku">SKU <span aria-hidden="true">*</span></label>
                <input
                  id="campo-sku"
                  ref="skuInput"
                  v-model="formulario.sku"
                  type="text"
                  name="sku"
                  maxlength="40"
                  placeholder="Ej. MOT-1024"
                  autocomplete="off"
                  required
                />
              </div>

              <div class="field">
                <label for="campo-categoria">Categoría <span aria-hidden="true">*</span></label>
                <select id="campo-categoria" v-model="formulario.categoria" name="categoria" required>
                  <option v-for="item in CATEGORIAS" :key="item" :value="item">{{ item }}</option>
                </select>
              </div>

              <div class="field field--wide">
                <label for="campo-nombre">Nombre <span aria-hidden="true">*</span></label>
                <input
                  id="campo-nombre"
                  v-model="formulario.nombre"
                  type="text"
                  name="nombre"
                  maxlength="160"
                  placeholder="Ej. Kit de arrastre reforzado"
                  autocomplete="off"
                  required
                />
              </div>

              <div class="field field--wide">
                <label for="campo-compatibilidad">Compatibilidad</label>
                <input
                  id="campo-compatibilidad"
                  v-model="formulario.compatibilidad"
                  type="text"
                  name="compatibilidad"
                  maxlength="160"
                  list="lista-compatibilidades"
                  placeholder="Ej. Honda CG 150, Yamaha YBR 125…"
                  autocomplete="off"
                />
                <datalist id="lista-compatibilidades">
                  <option v-for="item in COMPATIBILIDADES" :key="item" :value="item"></option>
                </datalist>
              </div>

              <div class="field">
                <label for="campo-precio">Precio (Bs) <span aria-hidden="true">*</span></label>
                <input
                  id="campo-precio"
                  v-model="formulario.precio"
                  type="number"
                  name="precio"
                  min="0"
                  step="0.01"
                  inputmode="decimal"
                  placeholder="0.00"
                  required
                />
              </div>

              <div class="field">
                <label for="campo-stock">Stock <span aria-hidden="true">*</span></label>
                <input
                  id="campo-stock"
                  v-model="formulario.stock"
                  type="number"
                  name="stock"
                  min="0"
                  step="1"
                  inputmode="numeric"
                  placeholder="0"
                  required
                />
              </div>

              <div class="field field--wide">
                <label for="campo-imagen">Imagen del catálogo</label>
                <select id="campo-imagen" v-model="formulario.imagen_url" name="imagen_url">
                  <option value="">Automática (según categoría y SKU)</option>
                  <option v-for="imagen in IMAGENES_POOL" :key="imagen.url" :value="imagen.url">
                    {{ imagen.etiqueta }}
                  </option>
                </select>
                <p class="hint">
                  Se usan 12 imágenes locales (dos por categoría) servidas desde
                  <code>/img/</code> para que el catálogo funcione sin internet.
                </p>
              </div>

              <div class="field field--wide">
                <label for="campo-descripcion">Descripción</label>
                <textarea
                  id="campo-descripcion"
                  v-model="formulario.descripcion"
                  name="descripcion"
                  rows="3"
                  maxlength="2000"
                  placeholder="Detalles, medidas, garantía…"
                ></textarea>
              </div>
            </div>

            <p v-if="errorFormulario" class="alert" role="alert">{{ errorFormulario }}</p>

            <div class="form__actions">
              <button
                class="btn btn--ghost"
                type="button"
                :disabled="guardando"
                @click="cerrarModal"
              >
                Cancelar
              </button>
              <button class="btn btn--primary" type="submit" :disabled="guardando">
                {{ guardando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear repuesto' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </Teleport>
  </div>
</template>
