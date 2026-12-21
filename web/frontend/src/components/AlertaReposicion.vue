<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { normalizarCantidad, useWhatsAppOrder } from '../composables/useWhatsAppOrder.js';

const props = defineProps({
  analizando: { type: Boolean, default: false },
  alerta: { type: Object, default: null },
  error: { type: String, default: '' },
});

const emit = defineEmits(['cerrar', 'aviso']);

const pestanaIa = ref('alta');
const selectedQty = reactive(new Map());

const metaIa = computed(() => {
  const alerta = props.alerta;
  if (!alerta) return '';
  const segundos = (Number(alerta.duracion_ms || 0) / 1000).toFixed(1).replace('.', ',');
  const general = Number(alerta.totales?.general ?? 0);
  return `${alerta.modelo} · ${general} productos con stock bajo · ${segundos} s`;
});

const prioridadIa = computed(() =>
  String(props.alerta?.prioridad || 'baja').toLowerCase(),
);

const seccionesIa = computed(() => {
  const vacias = { alta: [], media: [], baja: [] };
  const alerta = props.alerta;
  if (!alerta) return vacias;

  if (alerta.secciones) {
    return {
      alta: Array.isArray(alerta.secciones.alta) ? alerta.secciones.alta : [],
      media: Array.isArray(alerta.secciones.media) ? alerta.secciones.media : [],
      baja: Array.isArray(alerta.secciones.baja) ? alerta.secciones.baja : [],
    };
  }

  // Compatibilidad con respuestas antiguas que solo traían productos_criticos.
  const antiguos = Array.isArray(alerta.productos_criticos) ? alerta.productos_criticos : [];
  for (const producto of antiguos) {
    const stock = Number(producto.stock) || 0;
    if (stock === 0) vacias.alta.push(producto);
    else if (stock <= 2) vacias.media.push(producto);
    else if (stock <= 4) vacias.baja.push(producto);
  }
  return vacias;
});

const totalesIa = computed(() => {
  const totales = props.alerta?.totales ?? {};
  const secciones = seccionesIa.value;
  return {
    alta: Number(totales.alta ?? secciones.alta.length) || 0,
    media: Number(totales.media ?? secciones.media.length) || 0,
    baja: Number(totales.baja ?? secciones.baja.length) || 0,
    general:
      Number(
        totales.general ??
          secciones.alta.length + secciones.media.length + secciones.baja.length,
      ) || 0,
  };
});

const pestanasIa = computed(() => [
  { clave: 'alta', etiqueta: 'Alta · Agotados', tono: 'alta', total: totalesIa.value.alta },
  { clave: 'media', etiqueta: 'Media · Críticos', tono: 'media', total: totalesIa.value.media },
  { clave: 'baja', etiqueta: 'Baja · Preventivos', tono: 'baja', total: totalesIa.value.baja },
]);

const pestanaActiva = computed(
  () =>
    pestanasIa.value.find((pestana) => pestana.clave === pestanaIa.value) ??
    pestanasIa.value[0],
);

const productosPestana = computed(() => seccionesIa.value[pestanaIa.value] ?? []);

function cantidadSugerida(producto) {
  const stock = Number(producto?.stock) || 0;
  return Math.max(1, 5 - stock);
}

const productosSeleccionados = computed(() => {
  if (selectedQty.size === 0) return [];

  const seleccionados = [];
  for (const clave of ['alta', 'media', 'baja']) {
    for (const producto of seccionesIa.value[clave] ?? []) {
      if (selectedQty.has(producto.id)) {
        seleccionados.push({
          ...producto,
          cantidad: normalizarCantidad(selectedQty.get(producto.id)),
        });
      }
    }
  }
  return seleccionados;
});

const productosPedido = computed(() => {
  if (selectedQty.size > 0) return productosSeleccionados.value;

  return productosPestana.value.map((producto) => ({
    ...producto,
    cantidad: cantidadSugerida(producto),
  }));
});

const textoBotonWhatsApp = computed(() => {
  const cantidad = selectedQty.size > 0 ? selectedQty.size : productosPestana.value.length;
  return `Enviar por WhatsApp (${cantidad})`;
});

const textoPedidoIa = computed(() =>
  selectedQty.size > 0
    ? `Pedido: ${selectedQty.size} seleccionado(s) en todas las pestañas`
    : `Pedido: ${pestanaActiva.value.etiqueta} · ${productosPestana.value.length} producto(s)`,
);

const { copiandoPedido, enviandoPedido, copiarPedido, enviarPorWhatsApp } =
  useWhatsAppOrder({
    productosPedido,
    hayAlerta: () => Boolean(props.alerta),
    notificar: (texto, tipo) => emit('aviso', texto, tipo),
  });

function elegirPestanaInicial(alerta) {
  const secciones = alerta?.secciones;
  if (secciones?.alta?.length) return 'alta';
  if (secciones?.media?.length) return 'media';
  if (secciones?.baja?.length) return 'baja';
  return 'alta';
}

watch(
  () => props.alerta,
  (alerta) => {
    selectedQty.clear();
    pestanaIa.value = elegirPestanaInicial(alerta);
  },
  { immediate: true },
);

function toggleSelect(producto) {
  const id = producto?.id;
  if (id === undefined || id === null) return;

  if (selectedQty.has(id)) selectedQty.delete(id);
  else selectedQty.set(id, cantidadSugerida(producto));
}

function seleccionarSeccion() {
  for (const producto of productosPestana.value) {
    const id = producto.id;
    if (id === undefined || id === null) continue;
    if (!selectedQty.has(id)) selectedQty.set(id, cantidadSugerida(producto));
  }
}

function limpiarSeleccion() {
  selectedQty.clear();
}

function cambiarCantidad(id, delta) {
  if (!selectedQty.has(id)) return;
  const actual = normalizarCantidad(selectedQty.get(id));
  selectedQty.set(id, normalizarCantidad(actual + delta));
}

function alCambiarCantidad(id, evento) {
  if (!selectedQty.has(id)) return;

  const texto = String(evento.target.value ?? '').trim();
  if (texto === '') return;

  const numero = Number(texto);
  if (!Number.isFinite(numero)) return;
  selectedQty.set(id, normalizarCantidad(numero));
}

function alPerderFocoCantidad(id, evento) {
  if (!selectedQty.has(id)) return;

  const texto = String(evento.target.value ?? '').trim();
  const numero = Number(texto);
  const cantidad =
    texto === '' || !Number.isFinite(numero) ? 1 : normalizarCantidad(numero);
  selectedQty.set(id, cantidad);
  evento.target.value = String(cantidad);
}

function claseStockSeccion(stock) {
  const cantidad = Number(stock) || 0;
  if (cantidad === 0) return 'stock--bajo';
  if (cantidad <= 2) return 'stock--medio';
  return 'stock--info';
}

function cerrarAlerta() {
  emit('cerrar');
}
</script>

<template>
  <section
    v-if="analizando || alerta || error"
    class="ai-box"
    :class="{ 'ai-box--error': Boolean(error) }"
    aria-live="polite"
  >
    <header class="ai-box__head">
      <span class="ai-box__badge" aria-hidden="true">IA</span>
      <div class="ai-box__heading">
        <p class="ai-box__eyebrow">Asistente de inventario</p>
        <h2 class="ai-box__title">
          {{ error ? 'No se pudo generar la alerta' : 'Alerta de reposición' }}
        </h2>
      </div>
      <span
        v-if="alerta"
        class="prioridad"
        :class="`prioridad--${prioridadIa}`"
      >
        Prioridad {{ prioridadIa.toUpperCase() }}
      </span>
      <button
        class="ai-box__close"
        type="button"
        aria-label="Cerrar alerta de IA"
        @click="cerrarAlerta"
      >
        ×
      </button>
    </header>

    <div class="ai-box__content">
      <p v-if="analizando" class="ai-box__loading">
        <span class="spinner spinner--accent" aria-hidden="true"></span>
        Analizando productos con stock bajo usando <code>qwen2.5:1.5b</code>…
      </p>

      <template v-else-if="error">
        <p class="ai-box__text">{{ error }}</p>
      </template>

      <template v-else-if="alerta">
        <p class="ai-box__alert">{{ alerta.alerta }}</p>

        <div
          class="ai-box__tabs"
          role="tablist"
          aria-label="Secciones de la alerta de reposición"
        >
          <button
            v-for="pestana in pestanasIa"
            :id="`tab-ia-${pestana.clave}`"
            :key="pestana.clave"
            class="ai-box__tab"
            :class="[`ai-box__tab--${pestana.tono}`, { 'is-active': pestanaIa === pestana.clave }]"
            type="button"
            role="tab"
            :aria-selected="pestanaIa === pestana.clave"
            aria-controls="panel-ia"
            @click="pestanaIa = pestana.clave"
          >
            <span>{{ pestana.etiqueta }}</span>
            <span class="ai-box__tab-count">{{ pestana.total }}</span>
          </button>
        </div>

        <div
          id="panel-ia"
          class="ai-box__panel"
          role="tabpanel"
          :aria-labelledby="`tab-ia-${pestanaIa}`"
        >
          <div class="ai-box__selection">
            <p class="ai-box__hint">Haz clic en los repuestos para armar tu pedido</p>
            <div class="ai-box__selection-actions">
              <button
                class="ai-box__link"
                type="button"
                :disabled="productosPestana.length === 0"
                @click="seleccionarSeccion"
              >
                Seleccionar sección
              </button>
              <button
                v-if="selectedQty.size > 0"
                class="ai-box__link ai-box__link--clear"
                type="button"
                @click="limpiarSeleccion"
              >
                Limpiar ({{ selectedQty.size }})
              </button>
            </div>
          </div>

          <ul v-if="productosPestana.length" class="ai-box__list">
            <li
              v-for="producto in productosPestana"
              :key="producto.id"
              class="ai-box__item"
              :class="{ 'is-selected': selectedQty.has(producto.id) }"
              role="button"
              tabindex="0"
              :aria-pressed="selectedQty.has(producto.id)"
              @click="toggleSelect(producto)"
              @keydown.enter.prevent="toggleSelect(producto)"
              @keydown.space.prevent="toggleSelect(producto)"
            >
              <span class="ai-box__item-top">
                <span class="ai-box__item-main">
                  <span class="ai-box__sku">{{ producto.sku }}</span>
                  <span class="ai-box__name" :title="producto.nombre">{{ producto.nombre }}</span>
                  <span class="ai-box__cat">{{ producto.categoria }}</span>
                </span>
                <span class="ai-box__stock" :class="claseStockSeccion(producto.stock)">
                  {{ producto.stock }} u.
                </span>
              </span>

              <div
                v-if="selectedQty.has(producto.id)"
                class="ai-box__qty"
                @click.stop
                @keydown.stop
              >
                <span class="ai-box__qty-label">Pedir:</span>
                <button
                  class="ai-box__qty-btn"
                  type="button"
                  :disabled="(selectedQty.get(producto.id) ?? 1) <= 1"
                  :aria-label="`Restar una unidad a ${producto.nombre}`"
                  @click.stop="cambiarCantidad(producto.id, -1)"
                >
                  −
                </button>
                <input
                  class="ai-box__qty-input"
                  type="number"
                  min="1"
                  max="999"
                  step="1"
                  inputmode="numeric"
                  :value="selectedQty.get(producto.id) ?? 1"
                  :aria-label="`Cantidad a pedir de ${producto.nombre}`"
                  @click.stop
                  @input="alCambiarCantidad(producto.id, $event)"
                  @blur="alPerderFocoCantidad(producto.id, $event)"
                />
                <button
                  class="ai-box__qty-btn"
                  type="button"
                  :disabled="(selectedQty.get(producto.id) ?? 1) >= 999"
                  :aria-label="`Sumar una unidad a ${producto.nombre}`"
                  @click.stop="cambiarCantidad(producto.id, 1)"
                >
                  +
                </button>
              </div>

              <span
                v-if="selectedQty.has(producto.id)"
                class="ai-box__check"
                aria-hidden="true"
              >
                ✓
              </span>
            </li>
          </ul>
          <p v-else class="ai-box__empty">No hay productos en esta sección.</p>
        </div>

        <footer class="ai-box__footer">
          <div class="ai-box__footer-info">
            <p class="ai-box__meta">{{ metaIa }}</p>
            <p class="ai-box__copy-note">{{ textoPedidoIa }}</p>
          </div>
          <div class="ai-box__whatsapp-actions">
            <button
              class="btn btn--whatsapp"
              type="button"
              :disabled="enviandoPedido"
              @click="enviarPorWhatsApp"
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
                <path
                  d="M12.04 2.5a9.5 9.5 0 0 0-8.2 14.3L2.5 21.5l4.83-1.27A9.5 9.5 0 1 0 12.04 2.5Zm0 1.8a7.7 7.7 0 1 1-3.9 14.33l-.28-.16-2.86.75.77-2.8-.17-.29A7.7 7.7 0 0 1 12.04 4.3Zm-3.3 3.7c-.18 0-.47.07-.72.34-.25.27-.95.93-.95 2.27s.98 2.64 1.11 2.82c.14.18 1.92 3.06 4.75 4.17 2.35.92 2.83.74 3.34.69.51-.05 1.65-.67 1.88-1.32.23-.65.23-1.21.16-1.32-.07-.11-.25-.18-.53-.32-.27-.14-1.65-.81-1.9-.9-.25-.09-.43-.14-.61.14-.18.27-.7.9-.86 1.08-.16.18-.32.2-.59.07-.27-.14-1.15-.42-2.19-1.35-.81-.72-1.36-1.62-1.52-1.89-.16-.27-.02-.42.12-.55.12-.12.27-.32.41-.48.14-.16.18-.27.27-.45.09-.18.05-.34-.02-.48-.07-.14-.61-1.47-.84-2.01-.22-.53-.45-.46-.61-.47-.16-.01-.34-.01-.52-.01Z"
                />
              </svg>
              {{ enviandoPedido ? 'Abriendo…' : textoBotonWhatsApp }}
            </button>
            <button
              class="btn btn--ghost ai-box__copy-btn"
              type="button"
              :disabled="copiandoPedido"
              @click="copiarPedido"
            >
              {{ copiandoPedido ? 'Copiando…' : 'Copiar' }}
            </button>
          </div>
        </footer>
      </template>
    </div>
  </section>
</template>
