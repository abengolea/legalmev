'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { getEstadoConfig, resolveCategoria } from '@/lib/control-prueba';
import {
  cadenaOficios,
  esEstadoOficioSinRespuesta,
  etiquetaPedidoCadena,
  oficioPlazoVencido,
  oficioRelacionadoLabel,
} from '@/lib/control-prueba-oficio';
import type { ControlPruebaItem } from '@/types/control-prueba';
import { History, Plus } from 'lucide-react';

type Props = {
  item: ControlPruebaItem;
  allItems: ControlPruebaItem[];
  onFocusItem?: (itemId: string) => void;
  onCrearOficioAclaracion?: (parentId: string) => void;
  onCrearOficioReiteracion?: (parentId: string) => void;
};

function motivoLabel(item: ControlPruebaItem, index: number): string {
  const motivo = item.diligencia?.motivoPedido;
  if (motivo === 'reiteracion') return 'Reiteración';
  if (motivo === 'aclaracion') return 'Aclaratorio';
  if (motivo === 'nueva_fecha') return 'Nueva fecha';
  return index === 0 ? 'Pedido inicial' : 'Pedido';
}

export function ControlPruebaOficioCadena({
  item,
  allItems,
  onFocusItem,
  onCrearOficioAclaracion,
  onCrearOficioReiteracion,
}: Props) {
  const chain = cadenaOficios(allItems, item.id);
  const etiqueta = etiquetaPedidoCadena(chain, item.id);
  const sucesor = item.diligencia?.oficioSucesorId
    ? allItems.find((i) => i.id === item.diligencia?.oficioSucesorId)
    : undefined;
  const origen = item.diligencia?.oficioOrigenId
    ? allItems.find((i) => i.id === item.diligencia?.oficioOrigenId)
    : undefined;
  const plazoVencido = oficioPlazoVencido(item);
  const estado = String(item.estado);
  const parcial = estado === 'contestacion_parcial';
  const sinRespuesta = esEstadoOficioSinRespuesta(estado);

  return (
    <div className="sm:col-span-2 space-y-2">
      {chain.length >= 2 && (
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 space-y-2">
          <Label className="text-xs font-medium flex items-center gap-1.5">
            <History className="h-3.5 w-3.5" />
            Historial de pedidos
            {etiqueta ? <span className="font-normal text-muted-foreground">· {etiqueta}</span> : null}
          </Label>
          <ol className="space-y-1.5">
            {chain.map((nodo, idx) => {
              const activo = nodo.id === item.id;
              const cfg = getEstadoConfig(resolveCategoria(nodo), String(nodo.estado), nodo);
              return (
                <li
                  key={nodo.id}
                  className={`flex items-start gap-2 text-[11px] ${activo ? 'text-foreground' : 'text-muted-foreground'}`}
                >
                  <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/70" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{motivoLabel(nodo, idx)}</span>
                      <Badge variant="outline" className={`text-[10px] font-normal px-1.5 py-0 ${cfg.badgeClass}`}>
                        {cfg.label}
                      </Badge>
                      {nodo.diligencia?.plazoVencido || (activo && plazoVencido) ? (
                        <span className="text-[10px] text-red-800">plazo vencido</span>
                      ) : null}
                      {activo ? <span className="text-[10px] text-primary">este pedido</span> : null}
                    </div>
                    {nodo.id !== item.id && onFocusItem ? (
                      <button
                        type="button"
                        className="text-primary underline text-[10px]"
                        onClick={() => onFocusItem(nodo.id)}
                      >
                        {oficioRelacionadoLabel(item, nodo)}
                      </button>
                    ) : (
                      <p className="text-[10px] truncate">{nodo.descripcion}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {chain.length < 2 && origen && (
        <p className="text-[10px] text-muted-foreground">
          {item.diligencia?.motivoPedido === 'reiteracion' ? 'Reiteración de' : 'Aclaración de'}{' '}
          {onFocusItem ? (
            <button type="button" className="text-primary underline" onClick={() => onFocusItem(origen.id)}>
              {oficioRelacionadoLabel(item, origen)}
            </button>
          ) : (
            'oficio anterior'
          )}
        </p>
      )}

      {parcial && (
        <div className="rounded-lg border border-fuchsia-200 bg-fuchsia-50/50 p-3 space-y-2">
          <p className="text-[10px] text-fuchsia-900">
            Contestación parcial registrada. El pedido anterior queda en el historial.
            {sucesor
              ? ' El oficio de aclaración vinculado está en Comunicaciones.'
              : ' Al marcar este estado se crea el oficio de aclaración automáticamente.'}
          </p>
          {sucesor && onFocusItem ? (
            <p className="text-[10px]">
              Oficio de aclaración:{' '}
              <button
                type="button"
                className="text-primary underline font-medium"
                onClick={() => onFocusItem(sucesor.id)}
              >
                {oficioRelacionadoLabel(item, sucesor)}
              </button>
            </p>
          ) : !sucesor && onCrearOficioAclaracion ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs border-fuchsia-300"
              onClick={() => onCrearOficioAclaracion(item.id)}
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Crear oficio con aclaraciones
            </Button>
          ) : null}
        </div>
      )}

      {sinRespuesta && (
        <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-3 space-y-2">
          <p className="text-[10px] text-orange-950">
            Sin contestación{plazoVencido ? ' (el plazo corrió)' : ''}. La prueba sigue pendiente de producción.
            {sucesor
              ? ' El oficio de reiteración vinculado está en Comunicaciones.'
              : ' Podés reiterar el oficio; el pedido anterior queda en el historial.'}{' '}
            Cuando el nuevo pedido esté en el expediente, actualizá con el PDF (reconciliar).
          </p>
          {sucesor && onFocusItem ? (
            <p className="text-[10px]">
              Oficio de reiteración:{' '}
              <button
                type="button"
                className="text-primary underline font-medium"
                onClick={() => onFocusItem(sucesor.id)}
              >
                {oficioRelacionadoLabel(item, sucesor)}
              </button>
            </p>
          ) : !sucesor && onCrearOficioReiteracion ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs border-orange-300"
              onClick={() => onCrearOficioReiteracion(item.id)}
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Crear oficio de reiteración
            </Button>
          ) : null}
        </div>
      )}

    </div>
  );
}
