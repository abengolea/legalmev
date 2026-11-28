/** 1 crédito cada 200 páginas. Fácil de explicar y cubre un PDF de ~1.000 págs con el cupo de prueba (5). */
export const CONTROL_PRUEBA_PAGES_PER_CREDIT = 200;
export const CONTROL_PRUEBA_CREDIT_MIN = 1;
export const CONTROL_PRUEBA_CREDIT_MAX = 8;
const CHARS_PER_PAGE_ESTIMATE = 2_200;

export function normalizeCreditAmount(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return CONTROL_PRUEBA_CREDIT_MIN;
  return Math.min(
    CONTROL_PRUEBA_CREDIT_MAX,
    Math.max(CONTROL_PRUEBA_CREDIT_MIN, Math.round(n)),
  );
}

export function creditsForPdfPages(numPages: number | null | undefined): number {
  const pages = Number.isFinite(numPages) ? Math.max(0, Math.round(numPages as number)) : 0;
  if (pages <= 0) return CONTROL_PRUEBA_CREDIT_MIN;
  return normalizeCreditAmount(Math.ceil(pages / CONTROL_PRUEBA_PAGES_PER_CREDIT));
}

/**
 * Combina páginas declaradas del PDF con una estimación por caracteres.
 * Si el cliente declara de menos, el texto extraído pone un piso.
 */
export function resolvePdfPageCount(opts: {
  numPages?: number | null;
  textoLength?: number | null;
}): number {
  const claimed =
    typeof opts.numPages === 'number' && Number.isFinite(opts.numPages)
      ? Math.max(0, Math.round(opts.numPages))
      : 0;
  const fromChars =
    typeof opts.textoLength === 'number' && opts.textoLength > 0
      ? Math.max(1, Math.round(opts.textoLength / CHARS_PER_PAGE_ESTIMATE))
      : 0;
  return Math.min(20_000, Math.max(claimed, fromChars, 1));
}

export function formatCreditWord(credits: number): string {
  return credits === 1 ? '1 crédito' : `${credits} créditos`;
}

export function formatPagesWord(pages: number): string {
  const n = pages.toLocaleString('es-AR');
  return pages === 1 ? '1 página' : `${n} páginas`;
}

export function formatControlPruebaInsufficientCreditsError(opts: {
  credits: number;
  remaining: number;
  numPages: number;
  estudioName?: string | null;
}): string {
  const need = formatCreditWord(opts.credits);
  const have =
    opts.remaining === 1 ? '1 crédito' : `${opts.remaining} créditos`;
  const pages = formatPagesWord(opts.numPages);
  if (opts.estudioName) {
    return `El cupo compartido de ${opts.estudioName} tiene ${have} y este PDF de ${pages} requiere ${need}. Podés analizar un expediente más corto o crear uno a mano.`;
  }
  return `Este PDF de ${pages} requiere ${need}. Te quedan ${have}. Podés analizar un expediente más corto o crear uno a mano.`;
}

export function describeControlPruebaPdfCredits(opts: {
  numPages: number;
  remaining?: number | null;
  unlimited?: boolean;
  consumesCredit?: boolean;
}): {
  credits: number;
  pages: number;
  sufficient: boolean;
  headline: string;
  detail: string;
} {
  const pages = Math.max(1, Math.round(opts.numPages) || 1);
  const credits = creditsForPdfPages(pages);
  const consumes = opts.consumesCredit !== false;

  if (!consumes) {
    return {
      credits: 0,
      pages,
      sufficient: true,
      headline: `PDF de ${formatPagesWord(pages)}. Este expediente ya fue analizado: no se descuentan créditos.`,
      detail: 'Un reanálisis no consume créditos de IA.',
    };
  }

  if (opts.unlimited) {
    return {
      credits,
      pages,
      sufficient: true,
      headline: `PDF de ${formatPagesWord(pages)}.`,
      detail: `En cuentas con créditos, este análisis usaría ${formatCreditWord(credits)} (1 cada ${CONTROL_PRUEBA_PAGES_PER_CREDIT} páginas). Tu cuenta no tiene tope.`,
    };
  }

  const remaining = opts.remaining ?? 0;
  const sufficient = remaining >= credits;
  const headline = `Este PDF de ${formatPagesWord(pages)} usa ${formatCreditWord(credits)}.`;
  const rule = `Se descuenta 1 crédito cada ${CONTROL_PRUEBA_PAGES_PER_CREDIT} páginas (máximo ${CONTROL_PRUEBA_CREDIT_MAX}).`;
  const detail = sufficient
    ? `${rule} Te quedan ${remaining}. Se descuentan al confirmar el primer análisis.`
    : `${rule} Te quedan ${remaining}: no alcanza para este expediente.`;

  return { credits, pages, sufficient, headline, detail };
}
