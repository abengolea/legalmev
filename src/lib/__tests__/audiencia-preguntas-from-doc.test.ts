import assert from 'node:assert/strict';
import {
  extractPreguntasFromTexto,
  mergeImportedPreguntas,
} from '../audiencia-preguntas-from-doc';

const cuestionario = `
CUESTIONARIO PARA EL TESTIGO JUAN PÉREZ

1.- Diga el declarante cómo se llama, a qué se dedica y dónde vive.
2.- Diga si conoce a las partes y por qué motivo.
3.- ¿Dónde se encontraba el día 15 de marzo de 2023
a la hora del hecho?
4) Manifieste si vio al demandado en el lugar.
5. Indique qué relación tiene con el actor.

Preguntas al perito:
- ¿Qué metodología utilizó?
- Explique las conclusiones del punto 3.
`;

const parsed = extractPreguntasFromTexto(cuestionario);
assert.ok(parsed.length >= 6, `esperaba al menos 6, got ${parsed.length}: ${parsed.join(' | ')}`);
assert.ok(parsed.some((p) => /cómo se llama/i.test(p)));
assert.ok(parsed.some((p) => /15 de marzo/i.test(p) && /hora del hecho/i.test(p)), 'une renglones de la pregunta 3');
assert.ok(!parsed.some((p) => /^cuestionario/i.test(p)), 'omite el encabezado');
assert.ok(parsed.some((p) => /metodolog/i.test(p)));

const bullets = extractPreguntasFromTexto(
  '¿Conoce al actor?\n¿Trabajaban juntos?\n¿Vio el despido?'
);
assert.equal(bullets.length, 3);

const { merged, added } = mergeImportedPreguntas(
  [{ texto: '¿Conoce al actor?', destinatario: 'testigo' }],
  bullets,
  'testigo'
);
assert.equal(added, 2);
assert.equal(merged.length, 3);

assert.deepEqual(extractPreguntasFromTexto('   '), []);

console.log('audiencia-preguntas-from-doc.test.ts ok');
