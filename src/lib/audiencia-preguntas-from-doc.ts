import { unionRepreguntas, type DestinatarioPregunta, type RepreguntaItem } from '@/lib/audiencia-session-types';

export const MAX_PREGUNTAS_IMPORT = 80;
export const MIN_PREGUNTA_CHARS = 12;
export const MAX_PREGUNTA_CHARS = 600;

const ITEM_START =
  /^(?:(?:pregunta\s*)?(?:\d{1,3}|[ivxlcdm]{1,6}|[a-hj-z])[.)\-º°]\s*|p(?:regunta)?\s*\d{1,3}\s*[:.)\-]\s*|[-•●▪◦*]\s+)/i;

const HEADER_LINE =
  /^(cuestionario|interrogatorio|preguntas(?:\s+(?:para|al|a|del|de))?\b|testigo\s*:|declarante\s*:|expediente|car[aá]tula|parte\s*:|audiencia\b)/i;

function stripItemPrefix(line: string): string {
  return line.replace(ITEM_START, '').replace(/^[:.\-–—]\s*/, '').trim();
}

function isHeader(line: string): boolean {
  const cleaned = stripItemPrefix(line);
  if (cleaned.length >= 80) return false;
  if (cleaned.includes('?')) return false;
  if (HEADER_LINE.test(cleaned) && cleaned.length < 70) return true;
  if (/^(preguntas|cuestionario|interrogatorio)\b/i.test(cleaned) && !/[?]/.test(cleaned)) {
    return cleaned.length < 80;
  }
  return false;
}

function looksLikeQuestion(text: string): boolean {
  if (text.length < MIN_PREGUNTA_CHARS) return false;
  if (text.length > MAX_PREGUNTA_CHARS) return false;
  if (/\?/.test(text)) return true;
  return /^(diga|d[ií]game|indique|manifieste|explique|relat[eé]|describa|confirme|aclare|precise|se[nñ]ale|determine|identifique|reconozca|conteste|refiera|exponga)\b/i.test(
    text
  );
}

function normalizePregunta(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\s+\?/g, '?')
    .replace(/\?{2,}/g, '?')
    .trim();
}

function splitByQuestionMarks(texto: string): string[] {
  const parts = texto
    .replace(/\s+/g, ' ')
    .split(/(?<=\?)\s+/)
    .map((p) => normalizePregunta(p))
    .filter((p) => looksLikeQuestion(p));
  return parts;
}

/** Extrae preguntas de un cuestionario del abogado (PDF/texto). Sin IA. */
export function extractPreguntasFromTexto(texto: string): string[] {
  const raw = texto.replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ').trim();
  if (!raw) return [];

  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  const items: string[] = [];
  let current: string | null = null;
  let numberedCount = 0;

  const flush = () => {
    if (!current) return;
    const cleaned = normalizePregunta(stripItemPrefix(current));
    current = null;
    if (!cleaned || isHeader(cleaned) || !looksLikeQuestion(cleaned) && cleaned.length < 20) return;
    if (cleaned.length < MIN_PREGUNTA_CHARS || cleaned.length > MAX_PREGUNTA_CHARS) return;
    if (isHeader(cleaned)) return;
    items.push(cleaned);
  };

  for (const line of lines) {
    if (isHeader(line) && !ITEM_START.test(line)) {
      flush();
      continue;
    }
    if (ITEM_START.test(line)) {
      flush();
      numberedCount += 1;
      current = stripItemPrefix(line);
      continue;
    }
    if (current) {
      current = `${current} ${line}`;
      continue;
    }
    if (line.endsWith('?') || looksLikeQuestion(line)) {
      current = line;
      flush();
    }
  }
  flush();

  const fromItems = dedupePreguntas(items);
  if (numberedCount >= 2 && fromItems.length >= 2) {
    return fromItems.slice(0, MAX_PREGUNTAS_IMPORT);
  }
  if (fromItems.length >= 2) {
    return fromItems.slice(0, MAX_PREGUNTAS_IMPORT);
  }

  const fromMarks = dedupePreguntas(splitByQuestionMarks(raw));
  if (fromMarks.length > fromItems.length) {
    return fromMarks.slice(0, MAX_PREGUNTAS_IMPORT);
  }
  return fromItems.slice(0, MAX_PREGUNTAS_IMPORT);
}

export function dedupePreguntas(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const key = item.trim().toLowerCase().replace(/[¿?]+/g, '').replace(/\s+/g, ' ');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item.trim());
  }
  return out;
}

export function preguntasToRepreguntas(
  preguntas: string[],
  destinatario: DestinatarioPregunta
): RepreguntaItem[] {
  return dedupePreguntas(preguntas)
    .slice(0, MAX_PREGUNTAS_IMPORT)
    .map((texto) => ({ texto, destinatario }));
}

export function mergeImportedPreguntas(
  existing: RepreguntaItem[],
  incomingTextos: string[],
  destinatario: DestinatarioPregunta
): { merged: RepreguntaItem[]; added: number } {
  const incoming = preguntasToRepreguntas(incomingTextos, destinatario);
  const merged = unionRepreguntas(existing, incoming);
  return { merged, added: merged.length - existing.length };
}
