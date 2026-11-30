import { NextResponse } from 'next/server';

export type GoogleGenAiErrorCode =
  | 'AI_NOT_CONFIGURED'
  | 'AI_BILLING'
  | 'AI_RATE_LIMIT'
  | 'AI_PROVIDER'
  | 'INTERNAL';

export type MappedGoogleGenAiError = {
  status: number;
  error: string;
  code: GoogleGenAiErrorCode;
};

const MSG_UNAVAILABLE =
  'El análisis con IA no está disponible en este momento. Reintentá en unos minutos. Si el problema continúa, contactá a LegalMev.';
const MSG_RATE_LIMIT = 'El servicio de IA está saturado. Esperá unos segundos y reintentá.';
const MSG_PROVIDER = 'No se pudo completar el análisis con IA. Reintentá en unos segundos.';
const MSG_NOT_CONFIGURED = 'El servicio de IA no está configurado. Contactá a LegalMev.';

function haystackFrom(err: unknown): string {
  if (err instanceof Error) {
    return `${err.name}\n${err.message}`.toLowerCase();
  }
  return String(err ?? '').toLowerCase();
}

/** Mapea errores de Gemini/Genkit a un mensaje usable por el abogado. */
export function mapGoogleGenAiError(err: unknown): MappedGoogleGenAiError {
  const message = err instanceof Error ? err.message : String(err ?? 'Error interno');
  const haystack = haystackFrom(err);

  if (message.includes('GOOGLE_GENAI_API_KEY')) {
    return { status: 503, code: 'AI_NOT_CONFIGURED', error: MSG_NOT_CONFIGURED };
  }

  if (
    /\b402\b/.test(message) ||
    haystack.includes('payment required') ||
    haystack.includes('prepayment') ||
    haystack.includes('credits are depleted') ||
    haystack.includes('billing details') ||
    haystack.includes('ai.studio/projects')
  ) {
    return { status: 503, code: 'AI_BILLING', error: MSG_UNAVAILABLE };
  }

  if (
    /\b429\b/.test(message) ||
    haystack.includes('resource_exhausted') ||
    haystack.includes('resource exhausted') ||
    haystack.includes('rate limit') ||
    haystack.includes('too many requests')
  ) {
    return { status: 429, code: 'AI_RATE_LIMIT', error: MSG_RATE_LIMIT };
  }

  if (
    haystack.includes('googlegenerativeai') ||
    haystack.includes('generativelanguage.googleapis.com') ||
    (haystack.includes('quota') && haystack.includes('exceeded'))
  ) {
    return { status: 502, code: 'AI_PROVIDER', error: MSG_PROVIDER };
  }

  return { status: 500, code: 'INTERNAL', error: message || 'Error interno' };
}

export function googleGenAiErrorJson(err: unknown): NextResponse {
  const mapped = mapGoogleGenAiError(err);
  if (mapped.code === 'AI_BILLING') {
    void import('@/lib/gemini-credit-ledger')
      .then((m) => m.markGeminiCreditsDepletedBestEffort())
      .catch(() => {});
  }
  return NextResponse.json(
    { ok: false as const, error: mapped.error, code: mapped.code },
    { status: mapped.status }
  );
}
