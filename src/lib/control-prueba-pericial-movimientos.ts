import type {
  ControlPruebaItem,
  SubprocesoRol,
  SubprocesoVinculo,
  TipoTramitePericial,
} from '@/types/control-prueba';
import {
  ACEPTACION_CARGO_ESTADOS,
  ACLARACION_DICTAMEN_ESTADOS,
  IMPUGNACION_INFORME_ESTADOS,
  NO_ACEPTA_CARGO_ESTADOS,
  PEDIDO_REMOCION_ESTADOS,
  PERICIAL_ESTADOS,
  REMOCION_PERITO_ESTADOS,
  TIPOS_TRAMITE_PERICIAL,
  TRASLADO_PUNTOS_ESTADOS,
} from '@/types/control-prueba';
import { resolveCategoria, type EstadoStyle } from '@/lib/control-prueba';
import { esCierreInformativa, esCierrePrueba } from '@/lib/control-prueba-cierre';
import { itemCuentaComoAudienciaFijadaEnFiltro } from '@/lib/control-prueba-audiencia-prueba';
import { hijosDePadre } from '@/lib/control-prueba-subprocesos';

export const PERICIAL_MOVIMIENTO_LABELS: Record<TipoTramitePericial, string> = {
  aceptacion_cargo: 'Aceptado el cargo',
  no_acepta_cargo: 'Perito no acepta cargo',
  pedido_remocion: 'Pedido de remoción',
  remocion_perito: 'Perito removido',
  impugnacion_informe: 'Impugnación al informe',
  aclaracion_perito: 'Aclaraciones del perito',
  dictamen_complementario: 'Dictamen complementario',
  dictamen_pericial: 'Dictamen pericial',
  traslado_puntos: 'Traslado de puntos periciales',
};

/** Roles que el usuario puede agregar manualmente en v1 */
export const ROLES_MOVIMIENTO_MANUAL: TipoTramitePericial[] = [
  'aceptacion_cargo',
  'no_acepta_cargo',
  'pedido_remocion',
  'remocion_perito',
  'impugnacion_informe',
  'aclaracion_perito',
  'dictamen_complementario',
];

/** Fases del ciclo de cargo / remoción (antes de puntos y dictamen). */
export const FASES_CARGO_PERICIAL = new Set([
  'pendiente_produccion',
  'perito_designado',
  'cargo_aceptado',
  'cargo_no_aceptado',
  'pedido_remocion',
  'perito_removido',
]);

export function esPericialPadre(item: Pick<ControlPruebaItem, 'categoria' | 'tipo'>): boolean {
  return resolveCategoria(item as ControlPruebaItem) === 'prueba' && item.tipo === 'pericial';
}

export function esMovimientoPericial(item: Pick<ControlPruebaItem, 'categoria' | 'tipo' | 'vinculo'>): boolean {
  if (resolveCategoria(item as ControlPruebaItem) !== 'tramite') return false;
  if (!(TIPOS_TRAMITE_PERICIAL as readonly string[]).includes(item.tipo)) return false;
  return item.vinculo?.parentTipo === 'pericial';
}

export function movimientosPericialesDePadre(parentId: string, items: ControlPruebaItem[]): ControlPruebaItem[] {
  return hijosDePadre(parentId, items)
    .filter(esMovimientoPericial)
    .sort((a, b) => a.orden - b.orden);
}

export function estadosParaMovimientoPericial(
  item: Pick<ControlPruebaItem, 'tipo' | 'vinculo'>,
): readonly string[] {
  const rol = (item.vinculo?.rol ?? item.tipo) as string;
  switch (rol) {
    case 'aceptacion_cargo':
      return ACEPTACION_CARGO_ESTADOS;
    case 'no_acepta_cargo':
      return NO_ACEPTA_CARGO_ESTADOS;
    case 'pedido_remocion':
      return PEDIDO_REMOCION_ESTADOS;
    case 'remocion_perito':
      return REMOCION_PERITO_ESTADOS;
    case 'impugnacion_informe':
      return IMPUGNACION_INFORME_ESTADOS;
    case 'traslado_puntos':
      return TRASLADO_PUNTOS_ESTADOS;
    case 'aclaracion_perito':
    case 'dictamen_complementario':
    case 'dictamen_pericial':
      return ACLARACION_DICTAMEN_ESTADOS;
    default:
      return ACLARACION_DICTAMEN_ESTADOS;
  }
}

function estadoInicialMovimiento(rol: TipoTramitePericial): string {
  switch (rol) {
    case 'aceptacion_cargo':
      return 'aceptado';
    case 'no_acepta_cargo':
      return 'pendiente';
    case 'pedido_remocion':
      return 'presentada';
    case 'remocion_perito':
      return 'cumplida';
    case 'impugnacion_informe':
      return 'presentada';
    case 'traslado_puntos':
      return 'pendiente';
    default:
      return 'pendiente';
  }
}

export function fasePadreSugeridaPorMovimiento(
  rol: TipoTramitePericial,
  estadoMovimiento: string,
): string | null {
  switch (rol) {
    case 'aceptacion_cargo':
      return 'cargo_aceptado';
    case 'no_acepta_cargo':
      return 'cargo_no_aceptado';
    case 'pedido_remocion':
      return estadoMovimiento === 'concedida' ? 'perito_removido' : 'pedido_remocion';
    case 'remocion_perito':
      return 'perito_removido';
    default:
      return null;
  }
}

function descripcionMovimiento(padre: ControlPruebaItem, rol: TipoTramitePericial, n: number): string {
  const base = padre.descripcion.trim() || 'Pericia';
  const label = PERICIAL_MOVIMIENTO_LABELS[rol];
  return n > 1 ? `${label} (${n}) — ${base}`.slice(0, 240) : `${label} — ${base}`.slice(0, 240);
}

function triggerKeyMovimiento(parentId: string, rol: string, n: number): string {
  return `pericial_mov|${parentId}|${rol}|${n}`;
}

export function buildMovimientoPericial(
  padre: ControlPruebaItem,
  rol: TipoTramitePericial,
  opts: { orden: number; indice?: number; autoCreated?: boolean },
): ControlPruebaItem {
  const indice = opts.indice ?? 1;
  const vinculo: SubprocesoVinculo = {
    parentItemId: padre.id,
    parentTipo: 'pericial',
    parentCategoria: 'prueba',
    rol: rol as SubprocesoRol,
    autoCreated: opts.autoCreated ?? false,
    vinculoLabel: PERICIAL_MOVIMIENTO_LABELS[rol],
    triggerKey: triggerKeyMovimiento(padre.id, rol, indice),
  };

  return {
    id: crypto.randomUUID(),
    orden: opts.orden,
    categoria: 'tramite',
    tipo: rol,
    descripcion: descripcionMovimiento(padre, rol, indice),
    ofrecidaPor: padre.ofrecidaPor ?? 'actor',
    estado: estadoInicialMovimiento(rol),
    fechaLimite: null,
    fechaProduccion: null,
    actuacionUrl: null,
    observaciones: null,
    vinculo,
  };
}

const FASES_ANTES_DISCUSION = new Set([
  'perito_designado',
  'cargo_aceptado',
  'cargo_no_aceptado',
  'pedido_remocion',
  'perito_removido',
  'puntos_trasladados',
  'dictamen_presentado',
  'producida',
]);

function aplicarFaseCargoSiCorresponde(
  padre: ControlPruebaItem,
  nuevaFase: string | null,
): ControlPruebaItem {
  if (!nuevaFase) return padre;
  if (!FASES_CARGO_PERICIAL.has(String(padre.estado))) return padre;
  if (String(padre.estado) === nuevaFase) return padre;
  return { ...padre, estado: nuevaFase };
}

export function cedulasIntimacionCargoDePadre(
  items: ControlPruebaItem[],
  parentId: string,
): ControlPruebaItem[] {
  return items.filter(
    (i) => i.vinculo?.parentItemId === parentId && i.vinculo?.rol === 'cedula_intimacion_cargo',
  );
}

function triggerKeyIntimacionCargo(parentId: string, n: number): string {
  return `cedula_intimacion_cargo|${parentId}|${n}`;
}

export function buildCedulaIntimacionCargo(
  padre: ControlPruebaItem,
  opts: { orden: number; indice?: number; autoCreated?: boolean },
): ControlPruebaItem {
  const indice = opts.indice ?? 1;
  const perito = padre.pericial?.peritoDesignado?.trim() || 'perito designado';
  const label = `Cédula intimación a aceptar cargo — ${perito}`;
  const vinculo: SubprocesoVinculo = {
    parentItemId: padre.id,
    parentTipo: 'pericial',
    parentCategoria: 'prueba',
    rol: 'cedula_intimacion_cargo',
    autoCreated: opts.autoCreated ?? true,
    vinculoLabel: label,
    triggerKey: triggerKeyIntimacionCargo(padre.id, indice),
  };

  return {
    id: crypto.randomUUID(),
    orden: opts.orden,
    categoria: 'diligencia',
    tipo: 'cedula',
    descripcion: label,
    ofrecidaPor: padre.ofrecidaPor ?? 'tribunal',
    estado: 'pendiente_realizacion',
    fechaLimite: padre.fechaLimite ?? null,
    fechaProduccion: null,
    actuacionUrl: null,
    observaciones: 'Intimación al perito para que acepte el cargo (cédula hija de la pericia).',
    vinculo,
    diligencia: {
      destinatario: perito,
      objeto: 'Intimación a aceptar el cargo de perito',
      medioNotificacion: 'papel',
      fechaPresentacion: null,
      fechaLibramiento: null,
      fechaDiligenciamiento: null,
      pruebaVinculadaId: padre.id,
    },
  };
}

export function ensureCedulaIntimacionCargo(
  items: ControlPruebaItem[],
  parentId: string,
): { items: ControlPruebaItem[]; creado: ControlPruebaItem | null } {
  const padre = items.find((i) => i.id === parentId);
  if (!padre || !esPericialPadre(padre)) return { items, creado: null };
  if (cedulasIntimacionCargoDePadre(items, parentId).length > 0) {
    return { items, creado: null };
  }
  const creado = buildCedulaIntimacionCargo(padre, {
    orden: items.length + 1,
    indice: 1,
    autoCreated: true,
  });
  return { items: [...items, creado], creado };
}

function fasePadreTrasImpugnacion(estadoActual: string): string | null {
  if (FASES_ANTES_DISCUSION.has(estadoActual) || estadoActual === 'en_discusion') {
    return estadoActual === 'en_discusion' ? null : 'en_discusion';
  }
  return null;
}

/** Crea movimiento pericial vinculado y actualiza fase del padre si corresponde. */
export function crearMovimientoPericial(
  items: ControlPruebaItem[],
  parentId: string,
  rol: TipoTramitePericial,
): { items: ControlPruebaItem[]; creado: ControlPruebaItem | null; alertas: string[] } {
  const padre = items.find((i) => i.id === parentId);
  if (!padre || !esPericialPadre(padre)) return { items, creado: null, alertas: [] };

  const hijosPrevios = movimientosPericialesDePadre(parentId, items);
  const creado = buildMovimientoPericial(padre, rol, {
    orden: items.length + 1,
    indice: hijosPrevios.filter((h) => h.tipo === rol).length + 1,
  });

  let itemsActualizados = [...items, creado];
  const alertas: string[] = [];

  const faseCargo = fasePadreSugeridaPorMovimiento(rol, String(creado.estado));
  if (faseCargo) {
    itemsActualizados = itemsActualizados.map((i) =>
      i.id === parentId ? aplicarFaseCargoSiCorresponde(i, faseCargo) : i,
    );
  }

  if (rol === 'no_acepta_cargo') {
    const ced = ensureCedulaIntimacionCargo(itemsActualizados, parentId);
    itemsActualizados = ced.items;
    if (ced.creado) {
      alertas.push('Se creó cédula hija de intimación al perito para que acepte el cargo.');
    }
  }

  if (rol === 'impugnacion_informe') {
    const padreActual = itemsActualizados.find((i) => i.id === parentId)!;
    const nuevaFase = fasePadreTrasImpugnacion(String(padreActual.estado));
    if (nuevaFase) {
      itemsActualizados = itemsActualizados.map((i) =>
        i.id === parentId ? { ...i, estado: nuevaFase } : i,
      );
    }
  }

  if (rol === 'dictamen_complementario' || rol === 'aclaracion_perito') {
    const padreActual = itemsActualizados.find((i) => i.id === parentId)!;
    if (String(padreActual.estado) === 'en_discusion') {
      // mantiene en_discusion
    } else if (String(padreActual.estado) === 'dictamen_presentado') {
      itemsActualizados = itemsActualizados.map((i) =>
        i.id === parentId ? { ...i, estado: 'en_discusion' } : i,
      );
    }
  }

  return { items: itemsActualizados, creado, alertas };
}

export function aplicarFasePadreDesdeMovimiento(
  items: ControlPruebaItem[],
  movimiento: ControlPruebaItem,
): ControlPruebaItem[] {
  const parentId = movimiento.vinculo?.parentItemId;
  if (!parentId || !esMovimientoPericial(movimiento)) return items;
  const rol = (movimiento.vinculo?.rol ?? movimiento.tipo) as TipoTramitePericial;
  const fase = fasePadreSugeridaPorMovimiento(rol, String(movimiento.estado));
  if (!fase) return items;
  return items.map((i) => (i.id === parentId ? aplicarFaseCargoSiCorresponde(i, fase) : i));
}

export function evaluarSubProcesosPericial(ctx: {
  items: ControlPruebaItem[];
  itemId: string;
  itemAnterior: ControlPruebaItem;
  patch: Partial<ControlPruebaItem>;
}): { items: ControlPruebaItem[]; creados: ControlPruebaItem[]; alertas: string[] } {
  const alertas: string[] = [];
  const creados: ControlPruebaItem[] = [];
  let items = [...ctx.items];
  const actual = items.find((i) => i.id === ctx.itemId);
  if (!actual) return { items, creados, alertas };

  if (esPericialPadre(actual)) {
    const pasoANoAcepta =
      String(actual.estado) === 'cargo_no_aceptado' &&
      String(ctx.itemAnterior.estado) !== 'cargo_no_aceptado';
    if (pasoANoAcepta || (String(actual.estado) === 'cargo_no_aceptado' && ctx.patch.estado !== undefined)) {
      const ced = ensureCedulaIntimacionCargo(items, actual.id);
      items = ced.items;
      if (ced.creado) {
        creados.push(ced.creado);
        alertas.push('Se creó cédula hija de intimación al perito para que acepte el cargo.');
      }
    }
    return { items, creados, alertas };
  }

  if (esMovimientoPericial(actual)) {
    items = aplicarFasePadreDesdeMovimiento(items, actual);
    const rol = (actual.vinculo?.rol ?? actual.tipo) as TipoTramitePericial;
    if (rol === 'no_acepta_cargo' && actual.vinculo?.parentItemId) {
      const ced = ensureCedulaIntimacionCargo(items, actual.vinculo.parentItemId);
      items = ced.items;
      if (ced.creado) {
        creados.push(ced.creado);
        alertas.push('Se creó cédula hija de intimación al perito para que acepte el cargo.');
      }
    }
  }

  return { items, creados, alertas };
}

export function estadosPericialPadre(): readonly string[] {
  return PERICIAL_ESTADOS;
}

/** Fases periciales intermedias — se agrupan con «Pend. producción» en filtros y chips. */
export const PERICIAL_FASES_EN_TRAMITE = [
  'perito_designado',
  'cargo_aceptado',
  'cargo_no_aceptado',
  'pedido_remocion',
  'perito_removido',
  'puntos_trasladados',
  'dictamen_presentado',
  'en_discusion',
] as const;

/** Mapea estado pericial / informativa → chip/filtro de PRUEBA_ESTADOS. */
export function estadoAgregadoPruebaChip(item: Pick<ControlPruebaItem, 'tipo' | 'estado'>): string {
  const estado = String(item.estado);
  if (item.tipo === 'pericial') {
    if (
      estado === 'producida' ||
      estado === 'valoracion_judicial' ||
      estado === 'desistida' ||
      estado === 'no_admitida'
    ) {
      return estado;
    }
    return 'pendiente_produccion';
  }
  if (
    item.tipo === 'informativa' ||
    item.tipo === 'oficio' ||
    item.tipo === 'oficio_electronico'
  ) {
    if (estado === 'valoracion_judicial') return 'valoracion_judicial';
    if (estado === 'desistida' || estado === 'no_admitida') return estado;
    if (esCierreInformativa(estado)) return 'producida';
    return 'pendiente_produccion';
  }
  if (item.tipo === 'constatacion_judicial') {
    if (
      estado === 'producida' ||
      estado === 'valoracion_judicial' ||
      estado === 'desistida' ||
      estado === 'no_admitida'
    ) {
      return estado;
    }
    return 'pendiente_produccion';
  }
  return estado;
}

/** Estados abiertos de la prueba ofrecida → también visibles en filtro Pend. producción. */
function incluyeEnFiltroPendienteProduccion(item: ControlPruebaItem): boolean {
  if (esCierrePrueba(String(item.estado))) return false;
  const estado = String(item.estado);
  return (
    estado === 'autenticidad_impugnada' ||
    estado === 'intimacion_ordenada' ||
    estado === 'reiteracion_intimacion' ||
    estado === 'exhibicion_parcial' ||
    estado === 'apercibimiento_en_contra' ||
    estado === 'postpuesta_juez' ||
    estado === 'audiencia_fijada' ||
    estado === 'dictamen_presentado' ||
    estado === 'en_discusion' ||
    estado === 'perito_designado' ||
    estado === 'cargo_aceptado' ||
    estado === 'cargo_no_aceptado' ||
    estado === 'pedido_remocion' ||
    estado === 'perito_removido' ||
    estado === 'puntos_trasladados' ||
    estado === 'diligenciado' ||
    estado === 'librado' ||
    estado === 'no_contestado' ||
    estado === 'contestacion_parcial' ||
    estado === 'ordenada' ||
    estado === 'fecha_fijada' ||
    estado === 'realizada' ||
    estado === 'acta_agregada'
  );
}

export function itemVisibleConFiltroEstado(
  item: ControlPruebaItem,
  filtro: string,
): boolean {
  if (filtro === 'all') return true;
  if (filtro === 'audiencia_fijada' && itemCuentaComoAudienciaFijadaEnFiltro(item)) return true;
  const chip = estadoAgregadoPruebaChip(item);
  if (chip === filtro) return true;
  if (filtro === 'pendiente_produccion' && incluyeEnFiltroPendienteProduccion(item)) return true;
  return false;
}

export const PERICIAL_ESTADO_STYLE: Record<string, EstadoStyle> = {
  pendiente_produccion: {
    label: 'Pend. producción',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    rowClass: 'border-l-amber-500',
    dotClass: 'bg-amber-500',
  },
  perito_designado: {
    label: 'Perito designado',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-300',
    rowClass: 'border-l-sky-500',
    dotClass: 'bg-sky-500',
  },
  cargo_aceptado: {
    label: 'Aceptado el cargo',
    badgeClass: 'bg-cyan-100 text-cyan-900 border-cyan-300',
    rowClass: 'border-l-cyan-500',
    dotClass: 'bg-cyan-500',
  },
  cargo_no_aceptado: {
    label: 'No acepta el cargo',
    badgeClass: 'bg-orange-100 text-orange-900 border-orange-300',
    rowClass: 'border-l-orange-500',
    dotClass: 'bg-orange-500',
  },
  pedido_remocion: {
    label: 'Pedido de remoción',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
    rowClass: 'border-l-rose-500',
    dotClass: 'bg-rose-500',
  },
  perito_removido: {
    label: 'Perito removido',
    badgeClass: 'bg-red-100 text-red-800 border-red-300',
    rowClass: 'border-l-red-500',
    dotClass: 'bg-red-500',
  },
  puntos_trasladados: {
    label: 'Puntos trasladados',
    badgeClass: 'bg-violet-100 text-violet-800 border-violet-300',
    rowClass: 'border-l-violet-500',
    dotClass: 'bg-violet-500',
  },
  dictamen_presentado: {
    label: 'Dictamen presentado',
    badgeClass: 'bg-teal-100 text-teal-900 border-teal-300',
    rowClass: 'border-l-teal-500',
    dotClass: 'bg-teal-500',
  },
  en_discusion: {
    label: 'En discusión',
    badgeClass: 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-300',
    rowClass: 'border-l-fuchsia-500 bg-fuchsia-50/40',
    dotClass: 'bg-fuchsia-500',
  },
  valoracion_judicial: {
    label: 'A valoración judicial',
    badgeClass: 'bg-indigo-100 text-indigo-900 border-indigo-400',
    rowClass: 'border-l-indigo-500 bg-indigo-50/40',
    dotClass: 'bg-indigo-500',
  },
  producida: {
    label: 'Producida',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    rowClass: 'border-l-emerald-500 bg-emerald-50/50',
    dotClass: 'bg-emerald-500',
  },
  desistida: {
    label: 'Desistida',
    badgeClass: 'bg-gray-100 text-gray-600 border-gray-300 line-through',
    rowClass: 'border-l-gray-400 opacity-70',
    dotClass: 'bg-gray-400',
  },
  no_admitida: {
    label: 'No admitida',
    badgeClass: 'bg-red-100 text-red-800 border-red-300',
    rowClass: 'border-l-red-500',
    dotClass: 'bg-red-500',
  },
};

export const TRAMITE_ESTADO_STYLE: Record<string, EstadoStyle> = {
  pendiente: {
    label: 'Pendiente',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    rowClass: 'border-l-amber-500',
    dotClass: 'bg-amber-500',
  },
  en_tramite: {
    label: 'En trámite (sede)',
    badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
    rowClass: 'border-l-sky-500',
    dotClass: 'bg-sky-500',
  },
  remitido: {
    label: 'Remitido a origen',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    rowClass: 'border-l-emerald-500 bg-emerald-50/50',
    dotClass: 'bg-emerald-500',
  },
  presentada: {
    label: 'Presentada',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-300',
    rowClass: 'border-l-sky-500',
    dotClass: 'bg-sky-500',
  },
  aceptado: {
    label: 'Aceptado',
    badgeClass: 'bg-cyan-100 text-cyan-900 border-cyan-300',
    rowClass: 'border-l-cyan-500',
    dotClass: 'bg-cyan-500',
  },
  intimado: {
    label: 'Intimado (cédula)',
    badgeClass: 'bg-orange-100 text-orange-900 border-orange-300',
    rowClass: 'border-l-orange-500',
    dotClass: 'bg-orange-500',
  },
  concedida: {
    label: 'Concedida',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    rowClass: 'border-l-emerald-500',
    dotClass: 'bg-emerald-500',
  },
  rechazada: {
    label: 'Rechazada',
    badgeClass: 'bg-red-100 text-red-800 border-red-300',
    rowClass: 'border-l-red-500',
    dotClass: 'bg-red-500',
  },
  traslado_concedido: {
    label: 'Traslado concedido',
    badgeClass: 'bg-violet-100 text-violet-800 border-violet-300',
    rowClass: 'border-l-violet-500',
    dotClass: 'bg-violet-500',
  },
  aclaraciones_ordenadas: {
    label: 'Aclaraciones ordenadas',
    badgeClass: 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-300',
    rowClass: 'border-l-fuchsia-500',
    dotClass: 'bg-fuchsia-500',
  },
  resuelta_admitida: {
    label: 'Resuelta (admitida)',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    rowClass: 'border-l-emerald-500',
    dotClass: 'bg-emerald-500',
  },
  resuelta_rechazada: {
    label: 'Resuelta (rechazada)',
    badgeClass: 'bg-red-100 text-red-800 border-red-300',
    rowClass: 'border-l-red-500',
    dotClass: 'bg-red-500',
  },
  impugnada: {
    label: 'Impugnada',
    badgeClass: 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-300',
    rowClass: 'border-l-fuchsia-500',
    dotClass: 'bg-fuchsia-500',
  },
  cumplida: {
    label: 'Cumplida',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    rowClass: 'border-l-emerald-500',
    dotClass: 'bg-emerald-500',
  },
};
