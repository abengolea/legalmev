import assert from 'node:assert/strict';
import { isWordDocument } from '../audiencia-document-extract';

assert.equal(isWordDocument('cuestionario.docx', ''), true);
assert.equal(isWordDocument('preguntas.doc', 'application/msword'), true);
assert.equal(isWordDocument('notas.txt', 'text/plain'), false);
assert.equal(isWordDocument('expediente.pdf', 'application/pdf'), false);
assert.equal(
  isWordDocument(
    'a.docx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ),
  true
);

console.log('audiencia-document-extract.test.ts ok');
