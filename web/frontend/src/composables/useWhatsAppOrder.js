import { computed, ref, toValue } from 'vue';

const LIMITE_URL_WHATSAPP = 3500;

export function normalizarCantidad(valor) {
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return 1;
  return Math.min(999, Math.max(1, Math.trunc(numero)));
}

function formatearFechaPedido(fecha = new Date()) {
  const dia = String(fecha.getDate()).padStart(2, '0');
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  return `${dia}/${mes}/${fecha.getFullYear()}`;
}

/**
 * Genera el mensaje de WhatsApp para el pedido de repuestos.
 */
export function generarMensajePedido(productos = [], fecha = new Date()) {
  const lineas = [
    `📦 *PEDIDO DE REPUESTOS* · ${formatearFechaPedido(fecha)}`,
    'Hola, necesito disponibilidad y precio de los siguientes repuestos:',
    '',
  ];
  let totalUnidades = 0;

  productos.forEach((producto, indice) => {
    const compatibilidad = String(producto.compatibilidad ?? '').trim() || 'Universal';
    const cantidad = normalizarCantidad(producto.cantidad);
    totalUnidades += cantidad;
    lineas.push(
      `${indice + 1}. *${producto.nombre}* — ${compatibilidad}`,
      `   SKU: ${producto.sku} | Pedir: ${cantidad} u.`,
    );
  });

  if (productos.length > 0) lineas.push('');
  lineas.push(
    `Total ítems: ${productos.length} (${totalUnidades} u.). Quedo atento, gracias.`,
  );

  return lineas.join('\n');
}

/**
 * Copia al portapapeles con navigator.clipboard y respaldo con execCommand.
 */
export async function copiarTextoAlPortapapeles(texto) {
  const copiarConTextarea = () => {
    const area = document.createElement('textarea');
    area.value = texto;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copiado = document.execCommand('copy');
    area.remove();
    if (!copiado) throw new Error('El navegador no permitió copiar.');
  };

  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(texto);
      return;
    } catch {
      copiarConTextarea();
      return;
    }
  }

  copiarConTextarea();
}

/**
 * Composable para armar, copiar y enviar el pedido por WhatsApp.
 */
export function useWhatsAppOrder({ productosPedido, hayAlerta, notificar } = {}) {
  const copiandoPedido = ref(false);
  const enviandoPedido = ref(false);

  const avisar = (texto, tipo = 'ok') => {
    if (typeof notificar === 'function') notificar(texto, tipo);
  };

  const pedidoWhatsApp = computed(() => {
    if (hayAlerta !== undefined && !toValue(hayAlerta)) return '';
    const productos = toValue(productosPedido) ?? [];
    return generarMensajePedido(productos);
  });

  async function copiarPedido() {
    const texto = pedidoWhatsApp.value;
    if (!texto || copiandoPedido.value) return;
    copiandoPedido.value = true;

    try {
      await copiarTextoAlPortapapeles(texto);
      avisar('Pedido copiado. Pégalo en WhatsApp.');
    } catch {
      avisar('No se pudo copiar. Selecciona el texto y cópialo manualmente.', 'error');
    } finally {
      copiandoPedido.value = false;
    }
  }

  async function enviarPorWhatsApp() {
    const mensaje = pedidoWhatsApp.value;
    if (!mensaje || enviandoPedido.value) return;
    enviandoPedido.value = true;

    try {
      const textoCodificado = encodeURIComponent(mensaje);
      let url = `https://wa.me/?text=${textoCodificado}`;

      if (textoCodificado.length > LIMITE_URL_WHATSAPP) {
        url = 'https://wa.me/';
        try {
          await copiarTextoAlPortapapeles(mensaje);
          avisar('Pedido muy largo para URL; se copió al portapapeles');
        } catch {
          avisar(
            'Pedido muy largo para URL y no se pudo copiar al portapapeles.',
            'error',
          );
        }
      }

      window.open(url, '_blank', 'noopener,noreferrer');
    } finally {
      enviandoPedido.value = false;
    }
  }

  return {
    pedidoWhatsApp,
    copiandoPedido,
    enviandoPedido,
    copiarPedido,
    enviarPorWhatsApp,
  };
}
