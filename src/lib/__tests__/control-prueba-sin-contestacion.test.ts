import assert from 'node:assert/strict';
import type { ControlPruebaItem } from '../../types/control-prueba';
import { INFORMATIVA_ESTADOS } from '../../types/control-prueba';
import {
  estadosParaItem,
  getEstadoConfig,
  itemPendienteDeControl,
  pasaFiltroEstadoProduccion,
} from '../control-prueba';
import { esCierreInformativa } from '../control-prueba-cierre';
import { coerceEstadoFlujoOficio } from '../control-prueba-oficio';
import { estadoAgregadoPruebaChip } from '../control-prueba-pericial-movimientos';
import { resolucionEtiqueta, resolucionVisual } from '../control-prueba-resolucion';

function oficio(estado: string): ControlPruebaItem {
  return {
    id: 'of-1',
    orden: 1,
    categoria: 'diligencia',
    tipo: 'oficio',
    descripcion: 'Oficio Banco Galicia',
    ofrecidaPor: 'actor',
    estado,
    diligencia: { destinatario: 'Banco Galicia' },
  };
}

function informativa(estado: string): ControlPruebaItem {
  return {
    id: 'inf-1',
    orden: 1,
    categoria: 'prueba',
    tipo: 'informativa',
    descripcion: 'Informe DPPJ',
    ofrecidaPor: 'actor',
    estado,
    diligencia: { destinatario: 'DPPJ' },
  };
}

{
  assert.equal(esCierreInformativa('no_contestado'), false);
  assert.equal(esCierreInformativa('vencido'), false);
  assert.equal(esCierreInformativa('producida'), true);
}

{
  const item = informativa('no_contestado');
  assert.equal(estadoAgregadoPruebaChip(item), 'pendiente_produccion');
  assert.equal(resolucionVisual(item), null);
  assert.equal(pasaFiltroEstadoProduccion(item, 'pendiente_produccion'), true);
  assert.equal(pasaFiltroEstadoProduccion(item, 'producida'), false);
  assert.equal(getEstadoConfig('prueba', 'no_contestado', item).label, 'Sin contestación');
  assert.ok(estadosParaItem(item).includes('no_contestado'));
  assert.equal(estadosParaItem(item).includes('vencido'), false);
  assert.ok((INFORMATIVA_ESTADOS as readonly string[]).includes('no_contestado'));
  assert.equal((INFORMATIVA_ESTADOS as readonly string[]).includes('vencido'), false);
  assert.equal(resolucionEtiqueta(item, [item]), 'Sin contestación');
}

{
  const item = oficio('no_contestado');
  assert.equal(itemPendienteDeControl(item), true);
  assert.equal(pasaFiltroEstadoProduccion(item, 'pendiente_produccion'), true);
  assert.equal(pasaFiltroEstadoProduccion(item, 'producida'), false);
  assert.equal(estadoAgregadoPruebaChip(item), 'pendiente_produccion');
  assert.equal(getEstadoConfig('diligencia', 'no_contestado', item).label, 'Sin contestación');
  assert.ok(estadosParaItem(item).includes('no_contestado'));
  assert.equal(estadosParaItem(item).includes('vencido'), false);
  assert.equal(resolucionVisual(item), null);
}

{
  const migrado = coerceEstadoFlujoOficio(oficio('vencido'));
  assert.equal(migrado.estado, 'no_contestado');
  const inf = coerceEstadoFlujoOficio(informativa('vencido'));
  assert.equal(inf.estado, 'no_contestado');
}

console.log('ok: sin contestación no cierra oficio ni informativa');
