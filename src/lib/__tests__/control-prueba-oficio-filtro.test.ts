import { describe, expect, it } from 'vitest';
import type { ControlPruebaItem } from '@/types/control-prueba';
import {
  completarArbolFiltroEstado,
  estadosParaItem,
  getEstadoConfig,
  itemPendienteDeControl,
  pasaFiltroEstadoProduccion,
} from '@/lib/control-prueba';
import { estadoAgregadoPruebaChip } from '@/lib/control-prueba-pericial-movimientos';
import { esHijoDeMadreCerrada } from '@/lib/control-prueba-visibilidad';
import { itemsVisiblesControlExpediente } from '@/lib/control-prueba-documental-autenticidad-consolidate';

describe('filtro: oficio diligenciado va a pendientes, no a producida', () => {
  const documentalProducida: ControlPruebaItem = {
    id: 'doc-1',
    orden: 1,
    categoria: 'prueba',
    tipo: 'documental',
    descripcion: 'Contrato',
    ofrecidaPor: 'actor',
    estado: 'producida',
  };

  const oficioDiligenciado: ControlPruebaItem = {
    id: 'of-1',
    orden: 2,
    categoria: 'diligencia',
    tipo: 'oficio',
    descripcion: 'Oficio autenticidad Registro',
    ofrecidaPor: 'actor',
    estado: 'diligenciado',
    vinculo: {
      parentItemId: 'doc-1',
      parentTipo: 'documental',
      parentCategoria: 'prueba',
      rol: 'oficio_autenticidad',
      autoCreated: true,
      vinculoLabel: 'Oficio autenticidad',
      triggerKey: 'auth',
    },
    diligencia: { destinatario: 'Registro', pruebaVinculadaId: 'doc-1' },
  };

  it('diligenciado no pasa Producida y sí Pend. producción', () => {
    expect(pasaFiltroEstadoProduccion(oficioDiligenciado, 'producida')).toBe(false);
    expect(pasaFiltroEstadoProduccion(oficioDiligenciado, 'pendiente_produccion')).toBe(true);
    expect(estadoAgregadoPruebaChip(oficioDiligenciado)).toBe('pendiente_produccion');
  });

  it('el oficio diligenciado de una prueba ya producida sigue visible y en pendientes', () => {
    const items = [documentalProducida, oficioDiligenciado];
    expect(esHijoDeMadreCerrada(oficioDiligenciado, items)).toBe(false);
    expect(itemsVisiblesControlExpediente(items).map((i) => i.id)).toEqual(['doc-1', 'of-1']);

    const pendientes = completarArbolFiltroEstado(
      items.filter((i) => pasaFiltroEstadoProduccion(i, 'pendiente_produccion')),
      items,
      'pendiente_produccion',
    );
    expect(pendientes.map((i) => i.id)).toContain('of-1');
    expect(pendientes.map((i) => i.id)).not.toContain('doc-1');

    const producidas = completarArbolFiltroEstado(
      items.filter((i) => pasaFiltroEstadoProduccion(i, 'producida')),
      items,
      'producida',
    );
    expect(producidas.map((i) => i.id)).toEqual(['doc-1']);
  });
});

describe('filtro: oficio / informativa sin contestación no cierra la prueba', () => {
  const oficioSinContestacion: ControlPruebaItem = {
    id: 'of-nc',
    orden: 1,
    categoria: 'diligencia',
    tipo: 'oficio',
    descripcion: 'Oficio Banco Galicia',
    ofrecidaPor: 'actor',
    estado: 'no_contestado',
    diligencia: { destinatario: 'Banco Galicia' },
  };

  const informativaSinContestacion: ControlPruebaItem = {
    id: 'inf-nc',
    orden: 1,
    categoria: 'prueba',
    tipo: 'informativa',
    descripcion: 'Informe DPPJ',
    ofrecidaPor: 'actor',
    estado: 'no_contestado',
    diligencia: { destinatario: 'DPPJ' },
  };

  it('oficio sin contestación sigue pendiente de control y de producción', () => {
    expect(itemPendienteDeControl(oficioSinContestacion)).toBe(true);
    expect(pasaFiltroEstadoProduccion(oficioSinContestacion, 'pendiente_produccion')).toBe(true);
    expect(pasaFiltroEstadoProduccion(oficioSinContestacion, 'producida')).toBe(false);
    expect(estadoAgregadoPruebaChip(oficioSinContestacion)).toBe('pendiente_produccion');
    expect(getEstadoConfig('diligencia', 'no_contestado', oficioSinContestacion).label).toBe(
      'Sin contestación',
    );
    expect(estadosParaItem(oficioSinContestacion)).toContain('no_contestado');
    expect(estadosParaItem(oficioSinContestacion)).not.toContain('vencido');
  });

  it('informativa sin contestación sigue en Pend. producción y no ofrece Vencido', () => {
    expect(pasaFiltroEstadoProduccion(informativaSinContestacion, 'pendiente_produccion')).toBe(true);
    expect(pasaFiltroEstadoProduccion(informativaSinContestacion, 'producida')).toBe(false);
    expect(estadoAgregadoPruebaChip(informativaSinContestacion)).toBe('pendiente_produccion');
    expect(estadosParaItem(informativaSinContestacion)).toContain('no_contestado');
    expect(estadosParaItem(informativaSinContestacion)).not.toContain('vencido');
    expect(getEstadoConfig('prueba', 'no_contestado', informativaSinContestacion).label).toBe(
      'Sin contestación',
    );
  });
});
