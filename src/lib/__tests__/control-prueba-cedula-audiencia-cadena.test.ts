import { describe, expect, it } from 'vitest';
import type { ControlPruebaItem } from '@/types/control-prueba';
import { resolucionEtiqueta, resolucionVisual } from '@/lib/control-prueba-resolucion';
import {
  crearCedulaSucesoraAudiencia,
  evaluarSubProcesosAutomaticos,
} from '@/lib/control-prueba-subprocesos';
import { eventoAudienciaActivoDePrueba } from '@/lib/control-prueba-audiencia-evento';

function pruebaConfesional(partial: Partial<ControlPruebaItem> = {}): ControlPruebaItem {
  return {
    id: 'prueba',
    orden: 1,
    categoria: 'prueba',
    tipo: 'confesional',
    descripcion: 'Confesional del demandado',
    ofrecidaPor: 'actor',
    estado: 'audiencia_fijada',
    audienciaPrueba: { audienciaFijada: true, fechaAudiencia: '2026-04-10', horaAudiencia: '10:00' },
    fechaLimite: '2026-04-10',
    ...partial,
  };
}

function evento(partial: Partial<ControlPruebaItem> = {}): ControlPruebaItem {
  return {
    id: 'evt',
    orden: 2,
    categoria: 'audiencia',
    tipo: 'confesional',
    descripcion: 'Audiencia confesional — 2026-04-10 10:00',
    ofrecidaPor: 'actor',
    estado: 'programada',
    fechaLimite: '2026-04-10',
    vinculo: {
      parentItemId: 'prueba',
      parentTipo: 'confesional',
      parentCategoria: 'prueba',
      rol: 'audiencia_prueba',
      autoCreated: true,
      vinculoLabel: 'Audiencia',
      triggerKey: 'audiencia_prueba|prueba|1',
    },
    audiencia: { hora: '10:00' },
    ...partial,
  };
}

function cedula(partial: Partial<ControlPruebaItem> = {}): ControlPruebaItem {
  return {
    id: 'ced',
    orden: 3,
    categoria: 'diligencia',
    tipo: 'cedula',
    descripcion: 'Cédula de notificación de audiencia confesional — 2026-04-10 10:00',
    ofrecidaPor: 'actor',
    estado: 'notificada',
    vinculo: {
      parentItemId: 'evt',
      parentTipo: 'confesional',
      parentCategoria: 'audiencia',
      rol: 'cedula_audiencia',
      autoCreated: false,
      vinculoLabel: 'Cédula audiencia',
      triggerKey: 'cedula_audiencia|evt|demandado|2026-04-10|10:00',
    },
    diligencia: {
      destinatario: 'demandado',
      medioNotificacion: 'papel',
      pruebaVinculadaId: 'prueba',
    },
    ...partial,
  };
}

describe('cédula de audiencia: notificada no es producida', () => {
  it('la cédula notificada no se pinta como cumplido/producida', () => {
    const item = cedula();
    expect(resolucionVisual(item)).toBeNull();
    expect(resolucionEtiqueta(item, [item])).toMatch(/audiencia pendiente/i);
  });

  it('crea cédula sucesora y conserva la notificada', () => {
    const items = [pruebaConfesional(), evento(), cedula()];
    const { items: next, creado } = crearCedulaSucesoraAudiencia(items, 'ced');
    expect(creado).toBeTruthy();
    expect(creado?.estado).toBe('pendiente_realizacion');
    expect(creado?.diligencia?.oficioOrigenId).toBe('ced');
    expect(creado?.diligencia?.motivoPedido).toBe('nueva_fecha');
    const origen = next.find((i) => i.id === 'ced');
    expect(origen?.estado).toBe('notificada');
    expect(origen?.diligencia?.oficioSucesorId).toBe(creado?.id);
  });

  it('postergar suspende el evento y no borra la cédula notificada', () => {
    const anterior = pruebaConfesional();
    const items = [anterior, evento(), cedula()];
    const patched = { ...anterior, estado: 'postpuesta_juez' };
    const r = evaluarSubProcesosAutomaticos({
      items: items.map((i) => (i.id === 'prueba' ? patched : i)),
      itemId: 'prueba',
      itemAnterior: anterior,
      patch: { estado: 'postpuesta_juez' },
    });
    expect(r.items.find((i) => i.id === 'ced')?.estado).toBe('notificada');
    expect(r.items.find((i) => i.id === 'evt')?.estado).toBe('suspendida');
    expect(eventoAudienciaActivoDePrueba(r.items, 'prueba')).toBeUndefined();
  });
});
