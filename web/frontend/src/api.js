const API_BASE = '/api';

async function solicitud(ruta, { method = 'GET', body, headers = {} } = {}) {
  let respuesta;
  try {
    respuesta = await fetch(`${API_BASE}${ruta}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('No se pudo conectar con el servidor. Revisa tu conexión a la LAN.');
  }

  if (respuesta.status === 204) return null;

  const datos = await respuesta.json().catch(() => null);

  if (!respuesta.ok) {
    throw new Error(datos?.error || `Error inesperado del servidor (${respuesta.status}).`);
  }

  return datos;
}

export const productosApi = {
  listar: ({ page = 1, limit = 24, search = '', categoria = '' } = {}) => {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
      search,
      categoria,
    });
    return solicitud(`/productos?${params.toString()}`);
  },
  obtener: (id) => solicitud(`/productos/${id}`),
  crear: (producto) => solicitud('/productos', { method: 'POST', body: producto }),
  actualizar: (id, producto) => solicitud(`/productos/${id}`, { method: 'PUT', body: producto }),
  actualizarStock: (id, stock) => solicitud(`/productos/${id}`, { method: 'PATCH', body: { stock } }),
  eliminar: (id) => solicitud(`/productos/${id}`, { method: 'DELETE' }),
};

export const aiApi = {
  analizarStock: (orden = 'mas_urgente') =>
    solicitud('/ai/resumir', { method: 'POST', body: { orden } }),
};
