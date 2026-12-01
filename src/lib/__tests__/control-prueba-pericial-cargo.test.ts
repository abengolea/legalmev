import assert from 'node:assert/strict';
import type { ControlPruebaItem } from '../../types/control-prueba';
import { PERICIAL_ESTADOS } from '../../types/control-prueba';
import {
  cedulasIntimacionCargoDePadre,
  crearMovimientoPericial,
  estadoAgregadoPruebaChip,
  estadosPericialPadre,
  evaluarSubProcesosPericial,
} from '../control-prueba-pericial-movimientos';

function pericia(partial?: Partial<ControlPruebaItem>): ControlPruebaItem {
  return {
    id: 'per-1',
    orden: 1,
    categoria: 'prueba',
    tipo: 'pericial',
    descripcion: 'Pericia contable',
    ofrecidaPor: 'actor',
    estado: 'perito_designado',
    pericial: { especialidad: 'contable', peritoDesignado: 'Juan Pérez' },
    ...partial,
  };
}

{
  const fases = estadosPericialPadre();
  for (const fase of [
    'cargo_aceptado',
    'cargo_no_aceptado',
    'pedido_remocion',
    'perito_removido',
  ] as const) {
    assert.ok(fases.includes(fase), `falta fase ${fase} en el selector de pericia`);
    assert.ok((PERICIAL_ESTADOS as readonly string[]).includes(fase));
  }
}

{
  const { items, creado } = crearMovimientoPericial([pericia()], 'per-1', 'aceptacion_cargo');
  assert.equal(creado?.tipo, 'aceptacion_cargo');
  assert.equal(creado?.estado, 'aceptado');
  assert.equal(items.find((i) => i.id === 'per-1')?.estado, 'cargo_aceptado');
  assert.equal(cedulasIntimacionCargoDePadre(items, 'per-1').length, 0);
}

{
  const { items, creado, alertas } = crearMovimientoPericial([pericia()], 'per-1', 'no_acepta_cargo');
  assert.equal(creado?.tipo, 'no_acepta_cargo');
  assert.equal(items.find((i) => i.id === 'per-1')?.estado, 'cargo_no_aceptado');
  const cedulas = cedulasIntimacionCargoDePadre(items, 'per-1');
  assert.equal(cedulas.length, 1);
  assert.equal(cedulas[0].categoria, 'diligencia');
  assert.equal(cedulas[0].tipo, 'cedula');
  assert.match(cedulas[0].diligencia?.destinatario ?? '', /Juan Pérez/);
  assert.ok(alertas.some((a) => /cédula/i.test(a)));
}

{
  const first = crearMovimientoPericial([pericia()], 'per-1', 'no_acepta_cargo');
  const second = crearMovimientoPericial(first.items, 'per-1', 'no_acepta_cargo');
  assert.equal(cedulasIntimacionCargoDePadre(second.items, 'per-1').length, 1);
}

{
  const { items, creado } = crearMovimientoPericial([pericia()], 'per-1', 'pedido_remocion');
  assert.equal(creado?.estado, 'presentada');
  assert.equal(items.find((i) => i.id === 'per-1')?.estado, 'pedido_remocion');
  const mov = creado!;
  const patched = items.map((i) => (i.id === mov.id ? { ...i, estado: 'concedida' } : i));
  const evaled = evaluarSubProcesosPericial({
    items: patched,
    itemId: mov.id,
    itemAnterior: mov,
    patch: { estado: 'concedida' },
  });
  assert.equal(evaled.items.find((i) => i.id === 'per-1')?.estado, 'perito_removido');
}

{
  const { items } = crearMovimientoPericial([pericia()], 'per-1', 'remocion_perito');
  assert.equal(items.find((i) => i.id === 'per-1')?.estado, 'perito_removido');
}

{
  const { items } = crearMovimientoPericial(
    [pericia({ estado: 'dictamen_presentado' })],
    'per-1',
    'aceptacion_cargo',
  );
  assert.equal(items.find((i) => i.id === 'per-1')?.estado, 'dictamen_presentado');
}

assert.equal(estadoAgregadoPruebaChip({ tipo: 'pericial', estado: 'cargo_aceptado' }), 'pendiente_produccion');
assert.equal(estadoAgregadoPruebaChip({ tipo: 'pericial', estado: 'cargo_no_aceptado' }), 'pendiente_produccion');
assert.equal(estadoAgregadoPruebaChip({ tipo: 'pericial', estado: 'perito_removido' }), 'pendiente_produccion');
assert.equal(estadoAgregadoPruebaChip({ tipo: 'pericial', estado: 'perito_designado' }), 'pendiente_produccion');

{
  const evaled = evaluarSubProcesosPericial({
    items: [pericia()],
    itemId: 'per-1',
    itemAnterior: pericia(),
    patch: { estado: 'cargo_no_aceptado' },
  });
  assert.equal(evaled.items.find((i) => i.id === 'per-1')?.estado, 'perito_designado');
}

{
  const padre = pericia({ estado: 'cargo_no_aceptado' });
  const evaled = evaluarSubProcesosPericial({
    items: [padre],
    itemId: 'per-1',
    itemAnterior: pericia(),
    patch: { estado: 'cargo_no_aceptado' },
  });
  assert.equal(cedulasIntimacionCargoDePadre(evaled.items, 'per-1').length, 1);
}

console.log('control-prueba-pericial-cargo.test.ts ok');
