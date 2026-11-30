import assert from 'node:assert/strict';
import { mapGoogleGenAiError } from '../google-genai-error';

const billing = mapGoogleGenAiError(
  new Error(
    '[GoogleGenerativeAI Error]: Error fetching from https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent: [402 Payment Required] You exceeded your current quota, please check your plan and billing details. Your prepayment credits are depleted. Please go to AI Studio at https://ai.studio/projects to manage your project and billing.'
  )
);
assert.equal(billing.code, 'AI_BILLING');
assert.equal(billing.status, 503);
assert.match(billing.error, /no está disponible/i);
assert.doesNotMatch(billing.error, /GoogleGenerativeAI|402|prepayment/i);

const rate = mapGoogleGenAiError(new Error('429 Too Many Requests: RESOURCE_EXHAUSTED'));
assert.equal(rate.code, 'AI_RATE_LIMIT');
assert.equal(rate.status, 429);

const provider = mapGoogleGenAiError(
  new Error('[GoogleGenerativeAI Error]: Error fetching from generativelanguage.googleapis.com')
);
assert.equal(provider.code, 'AI_PROVIDER');
assert.doesNotMatch(provider.error, /GoogleGenerativeAI/i);

const app = mapGoogleGenAiError(new Error('Datos inválidos'));
assert.equal(app.code, 'INTERNAL');
assert.equal(app.error, 'Datos inválidos');

console.log('google-genai-error.test.ts ok');
