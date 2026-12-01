import type { ControlPruebaItem } from '@/types/control-prueba';

export type MotivoPedidoOficio = 'inicial' | 'reiteracion' | 'aclaracion' | 'nueva_fecha';

export function esOficio(item: Pick<ControlPruebaItem, 'categoria' | 'tipo'>): boolean {
  return item.categoria === 'diligencia' && (item.tipo === 'oficio' || item.tipo === 'oficio_electronico');
}

/** Prueba informativa originaria (apartado Prueba) con ciclo de oficio. */
export function esPruebaInformativa(item: Pick<ControlPruebaItem, 'categoria' | 'tipo'>): boolean {
  return item.tipo === 'informativa' && (item.categoria === 'prueba' || !item.categoria);
}

/** Oficio en Comunicaciones o informativa en Prueba — mismo tracking. */
export function usaFlujoOficio(item: Pick<ControlPruebaItem, 'categoria' | 'tipo'>): boolean {
  return esOficio(item) || esPruebaInformativa(item);
}

export function esEstadoOficioSinRespuesta(estado: string): boolean {
  return estado === 'no_contestado' || estado === 'vencido';
}

export function esIntentoOficioCerrado(estado: string): boolean {
  return (
    esEstadoOficioSinRespuesta(estado) ||
    estado === 'contestacion_parcial' ||
    estado === 'contestado' ||
    estado === 'cumplido' ||
    estado === 'producida'
  );
}

export function esOficioActivoImportado(estado: string): boolean {
  return [
    'pendiente',
    'presentado',
    'observado',
    'librado',
    'diligenciado',
    'pendiente_realizacion',
    'presentada',
    'observada',
    'librada_notificada',
  ].includes(estado);
}

/** Legacy `vencido` → `no_contestado` en oficios / informativa. */
export function coerceEstadoFlujoOficio(item: ControlPruebaItem): ControlPruebaItem {
  if (!usaFlujoOficio(item)) return item;
  if (String(item.estado) !== 'vencido') return item;
  return { ...item, estado: 'no_contestado' };
}

export function hoyIso(ahora = new Date()): string {
  return ahora.toISOString().slice(0, 10);
}

export function oficioPlazoVencido(item: ControlPruebaItem, ahora = new Date()): boolean {
  if (item.diligencia?.plazoVencido) return true;
  const fecha = item.fechaLimite || item.diligencia?.plazoContestacion;
  if (!fecha) return false;
  return fecha < hoyIso(ahora);
}

export function mencionaReiteracionOficio(texto: string): boolean {
  return /\b(reiteraci[oó]n|reiteratorio|nuevo oficio|oficio aclarator|aclaraci[oó]n(?:es)?|se oficia nuevamente|vuelve a oficiar|pedido nuevo)\b/i.test(
    texto,
  );
}

function estadoInicialOficio(tipo: string): string {
  return tipo === 'oficio_electronico' ? 'pendiente_realizacion' : 'pendiente';
}

function tipoOficioHijo(padre: Pick<ControlPruebaItem, 'tipo'>): string {
  if (padre.tipo === 'oficio_electronico') return 'oficio_electronico';
  return 'oficio';
}

function patchPadreConSucesor(
  padre: ControlPruebaItem,
  sucesorId: string,
  marcarPlazoVencido: boolean,
): ControlPruebaItem {
  return {
    ...padre,
    diligencia: {
      ...padre.diligencia,
      oficioSucesorId: sucesorId,
      plazoVencido: Boolean(padre.diligencia?.plazoVencido) || marcarPlazoVencido,
    },
  };
}

function crearOficioHijo(
  items: ControlPruebaItem[],
  padre: ControlPruebaItem,
  opts: {
    motivo: MotivoPedidoOficio;
    descripcion: string;
    objeto?: string;
    observaciones: string;
  },
): { items: ControlPruebaItem[]; creado: ControlPruebaItem } {
  const tipo = tipoOficioHijo(padre);
  const creado: ControlPruebaItem = {
    id: crypto.randomUUID(),
    orden: items.length + 1,
    categoria: 'diligencia',
    tipo,
    descripcion: opts.descripcion.slice(0, 240),
    ofrecidaPor: padre.ofrecidaPor ?? 'tribunal',
    estado: estadoInicialOficio(tipo),
    fechaLimite: null,
    fechaProduccion: null,
    actuacionUrl: null,
    observaciones: opts.observaciones,
    diligencia: {
      destinatario: padre.diligencia?.destinatario,
      objeto: opts.objeto,
      oficioOrigenId: padre.id,
      motivoPedido: opts.motivo,
      pruebaVinculadaId: esPruebaInformativa(padre)
        ? padre.id
        : (padre.diligencia?.pruebaVinculadaId ?? null),
    },
  };

  const marcarPlazo = opts.motivo === 'reiteracion' && oficioPlazoVencido(padre);
  const itemsActualizados = items.map((i) =>
    i.id === padre.id ? patchPadreConSucesor(i, creado.id, marcarPlazo) : i,
  );

  return { items: [...itemsActualizados, creado], creado };
}

/** Crea oficio de aclaración vinculado al oficio/informativa con contestación parcial. */
export function crearOficioAclaracion(
  items: ControlPruebaItem[],
  parentId: string,
): { items: ControlPruebaItem[]; creado: ControlPruebaItem | null } {
  const padre = items.find((i) => i.id === parentId);
  if (!padre || !usaFlujoOficio(padre)) return { items, creado: null };
  if (String(padre.estado) !== 'contestacion_parcial') return { items, creado: null };
  if (padre.diligencia?.oficioSucesorId) return { items, creado: null };

  const objetoBase = padre.diligencia?.objeto?.trim() || padre.descripcion.trim();
  return crearOficioHijo(items, padre, {
    motivo: 'aclaracion',
    descripcion: objetoBase
      ? `Oficio aclaratorio — ${objetoBase}`
      : 'Oficio aclaratorio (contestación parcial)',
    objeto: objetoBase ? `${objetoBase} (aclaraciones)` : undefined,
    observaciones: 'Pedido por contestación parcial del oficio anterior — reiteración / aclaraciones.',
  });
}

/** Crea oficio de reiteración cuando el anterior no fue contestado. */
export function crearOficioReiteracion(
  items: ControlPruebaItem[],
  parentId: string,
): { items: ControlPruebaItem[]; creado: ControlPruebaItem | null } {
  const padre = items.find((i) => i.id === parentId);
  if (!padre || !usaFlujoOficio(padre)) return { items, creado: null };
  if (!esEstadoOficioSinRespuesta(String(padre.estado))) return { items, creado: null };
  if (padre.diligencia?.oficioSucesorId) return { items, creado: null };

  const objetoBase = padre.diligencia?.objeto?.trim() || padre.descripcion.trim();
  return crearOficioHijo(items, padre, {
    motivo: 'reiteracion',
    descripcion: objetoBase
      ? `Oficio de reiteración — ${objetoBase}`
      : 'Oficio de reiteración (no contestado)',
    objeto: objetoBase ? `${objetoBase} (reiteración)` : undefined,
    observaciones: 'Pedido por falta de contestación del oficio anterior — reiteración / conminatoria.',
  });
}

export function oficioRelacionadoLabel(item: ControlPruebaItem, otro: ControlPruebaItem): string {
  return `#${otro.orden} ${otro.descripcion.slice(0, 50) || otro.tipo}`;
}

/** Cadena origen → sucesor que contiene a este ítem (incluye informativa madre). */
export function cadenaOficios(items: ControlPruebaItem[], itemId: string): ControlPruebaItem[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const start = byId.get(itemId);
  if (!start) return [];

  const visited = new Set<string>();
  let root = start;
  while (root.diligencia?.oficioOrigenId && !visited.has(root.id)) {
    visited.add(root.id);
    const prev = byId.get(root.diligencia.oficioOrigenId);
    if (!prev) break;
    root = prev;
  }

  const chain: ControlPruebaItem[] = [];
  visited.clear();
  let cur: ControlPruebaItem | undefined = root;
  while (cur && !visited.has(cur.id)) {
    visited.add(cur.id);
    chain.push(cur);
    const nextId: string | null | undefined = cur.diligencia?.oficioSucesorId;
    cur = nextId ? byId.get(nextId) : undefined;
  }
  return chain;
}

export function etiquetaPedidoCadena(chain: ControlPruebaItem[], itemId: string): string | null {
  if (chain.length < 2) return null;
  const idx = chain.findIndex((i) => i.id === itemId);
  if (idx < 0) return null;
  return `Pedido ${idx + 1}/${chain.length}`;
}

export function esPuntaCadenaOficio(item: ControlPruebaItem): boolean {
  return !item.diligencia?.oficioSucesorId;
}

/** Enlaza un oficio nuevo como sucesor de un intento cerrado sin sucesor. */
export function enlazarOficioComoSucesor(
  items: ControlPruebaItem[],
  padreId: string,
  sucesorId: string,
  motivo: MotivoPedidoOficio,
): ControlPruebaItem[] {
  const padre = items.find((i) => i.id === padreId);
  const sucesor = items.find((i) => i.id === sucesorId);
  if (!padre || !sucesor || padre.id === sucesor.id) return items;
  if (padre.diligencia?.oficioSucesorId) return items;

  return items.map((i) => {
    if (i.id === padreId) {
      return patchPadreConSucesor(i, sucesorId, oficioPlazoVencido(i));
    }
    if (i.id === sucesorId) {
      return {
        ...i,
        diligencia: {
          ...i.diligencia,
          oficioOrigenId: padreId,
          motivoPedido: i.diligencia?.motivoPedido ?? motivo,
          destinatario: i.diligencia?.destinatario || padre.diligencia?.destinatario,
          pruebaVinculadaId:
            i.diligencia?.pruebaVinculadaId ??
            (esPruebaInformativa(padre) ? padre.id : (padre.diligencia?.pruebaVinculadaId ?? null)),
        },
      };
    }
    return i;
  });
}

function destNorm(item: ControlPruebaItem): string {
  return (item.diligencia?.destinatario ?? '').toLowerCase().trim();
}

function parecePedidoNuevo(item: ControlPruebaItem): boolean {
  const motivo = item.diligencia?.motivoPedido;
  if (motivo === 'reiteracion' || motivo === 'aclaracion') return true;
  return mencionaReiteracionOficio(
    `${item.descripcion} ${item.observaciones ?? ''} ${item.diligencia?.objeto ?? ''}`,
  );
}

/** Si el import ya trae el pedido nuevo, lo encadena al intento cerrado en vez de crear otro. */
export function enlazarCadenasOficioDesdeImport(items: ControlPruebaItem[]): ControlPruebaItem[] {
  let result = items;
  for (const sucesor of items) {
    if (!usaFlujoOficio(sucesor) || sucesor.diligencia?.oficioOrigenId) continue;
    if (!parecePedidoNuevo(sucesor)) continue;

    const actualSucesor = result.find((i) => i.id === sucesor.id);
    if (!actualSucesor || actualSucesor.diligencia?.oficioOrigenId) continue;

    const dest = destNorm(actualSucesor);
    const padre = result.find((p) => {
      if (p.id === actualSucesor.id || !usaFlujoOficio(p)) return false;
      if (p.diligencia?.oficioSucesorId) return false;
      if (!esIntentoOficioCerrado(String(p.estado))) return false;
      if (dest && destNorm(p) && destNorm(p) === dest) return true;
      if (parecePedidoNuevo(actualSucesor) && destNorm(p) === dest) return true;
      return false;
    });
    if (!padre) continue;
    const motivo: MotivoPedidoOficio =
      String(padre.estado) === 'contestacion_parcial' ? 'aclaracion' : 'reiteracion';
    result = enlazarOficioComoSucesor(result, padre.id, actualSucesor.id, motivo);
  }
  return result;
}

export function aplicarCadenasOficioImport(items: ControlPruebaItem[]): ControlPruebaItem[] {
  return completarCadenasOficio(enlazarCadenasOficioDesdeImport(items));
}

export function completarCadenasOficio(items: ControlPruebaItem[]): ControlPruebaItem[] {
  let result = items;
  for (const item of items) {
    if (!usaFlujoOficio(item)) continue;
    const actual = result.find((i) => i.id === item.id);
    if (!actual || actual.diligencia?.oficioSucesorId) continue;
    if (String(actual.estado) === 'contestacion_parcial') {
      const r = crearOficioAclaracion(result, actual.id);
      if (r.creado) result = r.items;
    } else if (esEstadoOficioSinRespuesta(String(actual.estado))) {
      const r = crearOficioReiteracion(result, actual.id);
      if (r.creado) result = r.items;
    }
  }
  return result;
}

/** Al marcar contestación parcial → oficio aclaratorio idempotente. */
export function evaluarOficioAclaracionAutomatico(
  items: ControlPruebaItem[],
  itemId: string,
  itemAnterior: ControlPruebaItem,
  patch: Partial<ControlPruebaItem>,
): { items: ControlPruebaItem[]; creado: ControlPruebaItem | null } {
  if (patch.estado !== 'contestacion_parcial') return { items, creado: null };
  if (itemAnterior.estado === 'contestacion_parcial') return { items, creado: null };
  const padre = items.find((i) => i.id === itemId);
  if (!padre || !usaFlujoOficio(padre)) return { items, creado: null };
  return crearOficioAclaracion(items, itemId);
}

/** Al marcar no contestado → oficio de reiteración idempotente. */
export function evaluarOficioReiteracionAutomatico(
  items: ControlPruebaItem[],
  itemId: string,
  itemAnterior: ControlPruebaItem,
  patch: Partial<ControlPruebaItem>,
): { items: ControlPruebaItem[]; creado: ControlPruebaItem | null } {
  const nuevo = patch.estado ? String(patch.estado) : '';
  if (!esEstadoOficioSinRespuesta(nuevo)) return { items, creado: null };
  if (esEstadoOficioSinRespuesta(String(itemAnterior.estado))) return { items, creado: null };
  const padre = items.find((i) => i.id === itemId);
  if (!padre || !usaFlujoOficio(padre)) return { items, creado: null };
  return crearOficioReiteracion(items, itemId);
}
