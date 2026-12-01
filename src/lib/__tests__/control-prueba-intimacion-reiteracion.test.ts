import assert from 'node:assert/strict';
import type { ControlPruebaItem } from '../../types/control-prueba';
import {
  buildCedulaIntimacionDocumental,
  crearCedulaReiteracionIntimacionDocumental,
  puedeReiterarIntimacionDocumental,
} from '../control-prueba-subprocesos';
import { resolucionEtiqueta } from '../control-prueba-resolucion';

function documental(): ControlPruebaItem {
  return {
    id: 'dep-1',
    orden: 1,
    categoria: 'prueba',
    tipo: 'documental_en_poder',
    descripcion: 'Extractos bancarios',
    ofrecidaPor: 'actor',
    estado: 'intimacion_ordenada',
    documentalEnPoder: {
      parteConDocumentos: 'demandado',
      documentosDetalle: 'Extractos 2022-2024',
      medioIntimacion: 'papel',
      intimacionOrdenada: true,
    },
  };
}

{
  const padre = documental();
  const cedula = buildCedulaIntimacionDocumental(padre, { orden: 2, autoCreated: true });
  const items = [padre, cedula];
  assert.equal(puedeReiterarIntimacionDocumental(padre, items), true);

  const { items: next, creado } = crearCedulaReiteracionIntimacionDocumental(items, 'dep-1');
  assert.ok(creado);
  assert.equal(creado?.diligencia?.motivoPedido, 'reiteracion');
  assert.equal(creado?.diligencia?.oficioOrigenId, cedula.id);
  assert.match(creado?.descripcion ?? '', /reiteración de intimación/i);

  const origen = next.find((i) => i.id === cedula.id);
  assert.equal(origen?.diligencia?.oficioSucesorId, creado?.id);
  assert.equal(next.find((i) => i.id === 'dep-1')?.estado, 'intimacion_ordenada');
}

{
  const padre = documental();
  assert.equal(puedeReiterarIntimacionDocumental(padre, [padre]), false);
}

{
  const padre = { ...documental(), estado: 'producida' as const };
  const cedula = buildCedulaIntimacionDocumental(padre, { orden: 2, autoCreated: true });
  assert.equal(puedeReiterarIntimacionDocumental(padre, [padre, cedula]), false);
}

{
  const padre = { ...documental(), estado: 'apercibimiento_en_contra' as const };
  const cedula = buildCedulaIntimacionDocumental(
    { ...documental(), estado: 'intimacion_ordenada' },
    { orden: 2, autoCreated: true },
  );
  const { items: next, creado } = crearCedulaReiteracionIntimacionDocumental([padre, cedula], 'dep-1');
  assert.ok(creado);
  assert.equal(next.find((i) => i.id === 'dep-1')?.estado, 'intimacion_ordenada');
}

{
  const padre = documental();
  const cedula = buildCedulaIntimacionDocumental(padre, { orden: 2, autoCreated: true });
  const { items: next, creado } = crearCedulaReiteracionIntimacionDocumental([padre, cedula], 'dep-1');
  const etiqueta = resolucionEtiqueta(creado!, next);
  assert.match(etiqueta ?? '', /reiteración de intimación/i);
  const origenEtiqueta = resolucionEtiqueta(next.find((i) => i.id === cedula.id)!, next);
  assert.match(origenEtiqueta ?? '', /reiteración en #/i);
}

{
  const padre = documental();
  const first = crearCedulaReiteracionIntimacionDocumental(
    [padre, buildCedulaIntimacionDocumental(padre, { orden: 2, autoCreated: true })],
    'dep-1',
  );
  const second = crearCedulaReiteracionIntimacionDocumental(first.items, 'dep-1');
  assert.ok(second.creado);
  assert.equal(second.creado?.diligencia?.oficioOrigenId, first.creado?.id);
}

console.log('control-prueba-intimacion-reiteracion.test.ts ok');
