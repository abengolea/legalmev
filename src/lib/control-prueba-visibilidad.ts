import type { ControlPruebaItem } from '@/types/control-prueba';
import { usaFlujoOficio } from '@/lib/control-prueba-oficio';

/**
 * Madre cerrada → sus hijos (cédulas, oficios, eventos) no se listan en el control.
 * Incluye oficios/informativa en «cumplido» (legacy) o «producida».
 */
const ESTADOS_MADRE_CERRADA = new Set([
  'producida',
  'valoracion_judicial',
  'cumplido',
  'desistida',
  'no_admitida',
]);

const ESTADOS_OFICIO_CERRADO_COMO_PRUEBA = new Set([
  'producida',
  'contestado',
  'cumplido',
  'valoracion_judicial',
  'desistida',
  'no_admitida',
]);

export function madreEstaCerrada(
  madre: Pick<ControlPruebaItem, 'estado' | 'tipo' | 'categoria'>,
): boolean {
  return ESTADOS_MADRE_CERRADA.has(String(madre.estado));
}

function padreIdDeVinculo(item: ControlPruebaItem): string | null {
  return item.vinculo?.parentItemId ?? item.diligencia?.pruebaVinculadaId ?? null;
}

/**
 * Oficio diligenciado / librado sigue pendiente de producción aunque la madre
 * (p. ej. documental) ya esté producida. Desistida / no admitida sí oculta el hijo.
 */
function oficioHijoSiguePendiente(
  item: ControlPruebaItem,
  madre: Pick<ControlPruebaItem, 'estado'>,
): boolean {
  if (!usaFlujoOficio(item)) return false;
  const estadoMadre = String(madre.estado);
  if (estadoMadre === 'desistida' || estadoMadre === 'no_admitida') return false;
  return !ESTADOS_OFICIO_CERRADO_COMO_PRUEBA.has(String(item.estado));
}

/** True si el ítem cuelga de una madre (o abuela) ya cerrada. */
export function esHijoDeMadreCerrada(
  item: ControlPruebaItem,
  allItems: ControlPruebaItem[],
): boolean {
  const padreId = padreIdDeVinculo(item);
  if (!padreId) return false;
  const byId = new Map(allItems.map((i) => [i.id, i]));
  const padre = byId.get(padreId);
  if (!padre) return false;
  if (madreEstaCerrada(padre)) {
    return !oficioHijoSiguePendiente(item, padre);
  }
  const abueloId = padreIdDeVinculo(padre);
  if (!abueloId) return false;
  const abuelo = byId.get(abueloId);
  if (!abuelo || !madreEstaCerrada(abuelo)) return false;
  return !oficioHijoSiguePendiente(item, abuelo);
}
