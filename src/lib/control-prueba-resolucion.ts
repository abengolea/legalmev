import type { ControlPruebaItem } from '@/types/control-prueba';
import { resolveCategoria } from '@/lib/control-prueba';
import { usaFlujoOficio } from '@/lib/control-prueba-oficio';
import { esCedulaNotificacionAudiencia } from '@/lib/control-prueba-cedula-notif';
import { esCedulaIntimacionDocumental } from '@/lib/control-prueba-subprocesos';

export type ResolucionVisual = 'completa' | 'parcial' | 'vencida' | null;

const ESTADOS_CUMPLIDO: readonly string[] = [
  'cumplido',
  'contestado',
  'notificada',
  'librada_notificada',
  'producida',
  'realizada',
];

const ESTADOS_VENCIDO: readonly string[] = ['vencido', 'resultado_negativo'];

/** Cumplido total, cumplido parcial (contestación parcial) o vencido — para color de fila. */
export function resolucionVisual(item: ControlPruebaItem): ResolucionVisual {
  const estado = String(item.estado);
  if (estado === 'contestacion_parcial') return 'parcial';
  if (ESTADOS_VENCIDO.includes(estado)) return 'vencida';

  const esPrueba = resolveCategoria(item) === 'prueba';
  if (esPrueba) {
    return estado === 'producida' ? 'completa' : null;
  }

  if (
    usaFlujoOficio(item) &&
    (estado === 'diligenciado' || estado === 'librada_notificada')
  ) {
    return null;
  }
  if (
    esCedulaNotificacionAudiencia(item) &&
    (estado === 'notificada' || estado === 'librada_notificada')
  ) {
    return null;
  }
  if (ESTADOS_CUMPLIDO.includes(estado)) return 'completa';
  return null;
}

function sucesorDePedido(item: ControlPruebaItem, allItems: ControlPruebaItem[]) {
  return item.diligencia?.oficioSucesorId
    ? allItems.find((i) => i.id === item.diligencia?.oficioSucesorId)
    : undefined;
}

function etiquetaSinContestacion(item: ControlPruebaItem, allItems: ControlPruebaItem[]): string {
  const sucesor = sucesorDePedido(item, allItems);
  const plazo = item.diligencia?.plazoVencido ? ' · plazo vencido' : '';
  return sucesor
    ? `Sin contestación — reiteración en #${sucesor.orden}${plazo}`
    : `Sin contestación${plazo}`;
}

export function resolucionFilaClass(item: ControlPruebaItem): string {
  switch (resolucionVisual(item)) {
    case 'completa':
      return 'bg-emerald-50/60 dark:bg-emerald-950/25';
    case 'parcial':
      return 'bg-fuchsia-50/70 dark:bg-fuchsia-950/25';
    case 'vencida':
      return 'bg-red-50/50 dark:bg-red-950/20';
    default:
      return '';
  }
}

export function resolucionEtiqueta(item: ControlPruebaItem, allItems: ControlPruebaItem[]): string | null {
  const r = resolucionVisual(item);
  if (r === 'completa') return 'Cumplido';
  if (r === 'vencida') {
    const sucesor = item.diligencia?.oficioSucesorId
      ? allItems.find((i) => i.id === item.diligencia?.oficioSucesorId)
      : null;
    if (esCedulaIntimacionDocumental(item)) {
      return sucesor
        ? `Sin producción — reiteración en #${sucesor.orden}`
        : 'Sin producción — pendiente reiteración de intimación';
    }
    if (esCedulaNotificacionAudiencia(item)) {
      return sucesor
        ? `Resultado negativo — reiterar en #${sucesor.orden}`
        : 'Resultado negativo — pendiente nueva cédula';
    }
    return etiquetaSinContestacion(item, allItems);
  }
    if (r === 'parcial') {
    const sucesor = item.diligencia?.oficioSucesorId
      ? allItems.find((i) => i.id === item.diligencia?.oficioSucesorId)
      : null;
    if (esCedulaIntimacionDocumental(item)) {
      return sucesor
        ? `Documentación incompleta — nueva intimación en #${sucesor.orden}`
        : 'Documentación incompleta — pendiente nueva intimación';
    }
    return sucesor
      ? `Cumplido parcial — reiterar en #${sucesor.orden}`
      : 'Cumplido parcial — pendiente oficio de aclaración';
  }
  if (esCedulaIntimacionDocumental(item) && item.diligencia?.oficioSucesorId) {
    const sucesor = allItems.find((i) => i.id === item.diligencia?.oficioSucesorId);
    return sucesor
      ? `Sin producción — reiteración en #${sucesor.orden}`
      : 'Sin producción — reiteración de intimación';
  }
  if (esCedulaNotificacionAudiencia(item)) {
    const sucesorCed = item.diligencia?.oficioSucesorId
      ? allItems.find((i) => i.id === item.diligencia?.oficioSucesorId)
      : null;
    if (sucesorCed) {
      return `Notificada — nueva cédula #${sucesorCed.orden}`;
    }
    if (item.diligencia?.oficioOrigenId) {
      const origen = allItems.find((i) => i.id === item.diligencia?.oficioOrigenId);
      const motivo = item.diligencia?.motivoPedido;
      if (motivo === 'nueva_fecha') {
        return origen ? `Nueva fecha — continúa #${origen.orden}` : 'Cédula por nueva fecha de audiencia';
      }
      return origen ? `Reiteración de #${origen.orden}` : 'Cédula de reiteración';
    }
    if (String(item.estado) === 'notificada' || String(item.estado) === 'librada_notificada') {
      return 'Notificada — audiencia pendiente de realización';
    }
  }
  if (usaFlujoOficio(item) && (String(item.estado) === 'no_contestado' || String(item.estado) === 'vencido')) {
    return etiquetaSinContestacion(item, allItems);
  }
  if (item.diligencia?.oficioOrigenId) {
    const origen = allItems.find((i) => i.id === item.diligencia?.oficioOrigenId);
    const motivo = item.diligencia?.motivoPedido;
    if (esCedulaIntimacionDocumental(item) && motivo === 'nueva_intimacion') {
      return origen
        ? `Nueva intimación (documentación incompleta) — continúa #${origen.orden}`
        : 'Nueva intimación — documentación incompleta';
    }
    if (esCedulaIntimacionDocumental(item) && motivo === 'reiteracion') {
      return origen ? `Reiteración de intimación — continúa #${origen.orden}` : 'Reiteración de intimación';
    }
    if (motivo === 'reiteracion') {
      return origen ? `Reiteración de #${origen.orden}` : 'Oficio de reiteración';
    }
    return origen ? `Oficio aclaratorio de #${origen.orden}` : 'Oficio aclaratorio';
  }
  return null;
}

export function resolucionBadgeClass(item: ControlPruebaItem): string {
  switch (resolucionVisual(item)) {
    case 'completa':
      return 'bg-emerald-100 text-emerald-900 border-emerald-300';
    case 'parcial':
      return 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-300';
    case 'vencida':
      return 'bg-red-100 text-red-900 border-red-300';
    default:
      if (esCedulaNotificacionAudiencia(item)) {
        return 'bg-sky-100 text-sky-900 border-sky-300';
      }
      if (usaFlujoOficio(item) && (String(item.estado) === 'no_contestado' || String(item.estado) === 'vencido')) {
        return 'bg-orange-100 text-orange-900 border-orange-400';
      }
      if (item.diligencia?.oficioOrigenId) {
        return 'bg-sky-100 text-sky-900 border-sky-300';
      }
      return '';
  }
}
