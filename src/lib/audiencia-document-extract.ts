import {
  EMPTY_PDF_USER_MESSAGE,
  extractTextFromPdfBuffer,
  PdfExtractError,
  SCANNED_PDF_USER_MESSAGE,
} from '@/lib/pdf-text-extract';

const TEXT_EXTENSIONS = new Set(['.txt', '.md', '.csv', '.json']);
const WORD_DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export type ExtractAudienciaDocumentResult = {
  texto: string;
  mimeType: string;
};

function extensionOf(fileName: string): string {
  const i = fileName.lastIndexOf('.');
  return i >= 0 ? fileName.slice(i).toLowerCase() : '';
}

function isPdf(fileName: string, mimeType: string): boolean {
  return mimeType === 'application/pdf' || extensionOf(fileName) === '.pdf';
}

function isPlainText(fileName: string, mimeType: string): boolean {
  if (mimeType.startsWith('text/')) return true;
  return TEXT_EXTENSIONS.has(extensionOf(fileName));
}

function looksLikeZip(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

function looksLikeOle(buffer: Buffer): boolean {
  return buffer.length >= 8 && buffer[0] === 0xd0 && buffer[1] === 0xcf;
}

export function isWordDocument(fileName: string, mimeType: string, buffer?: Buffer): boolean {
  const ext = extensionOf(fileName);
  if (ext === '.doc' || ext === '.docx') return true;
  if (mimeType === 'application/msword' || mimeType === WORD_DOCX_MIME) return true;
  if (buffer && (looksLikeZip(buffer) || looksLikeOle(buffer)) && /\.do[ct]/i.test(fileName)) {
    return true;
  }
  return false;
}

async function extractTextFromDocx(buffer: Buffer): Promise<string> {
  const mammothMod = await import('mammoth');
  const mammoth = mammothMod.default ?? mammothMod;
  const result = await mammoth.extractRawText({ buffer });
  return (result.value ?? '').replace(/\n{3,}/g, '\n\n').trim();
}

async function extractTextFromLegacyDoc(buffer: Buffer): Promise<string> {
  const mod = await import('word-extractor');
  const WordExtractor = mod.default ?? mod;
  const extractor = new WordExtractor();
  const doc = await extractor.extract(buffer);
  const body = typeof doc?.getBody === 'function' ? doc.getBody() : '';
  return String(body ?? '').replace(/\n{3,}/g, '\n\n').trim();
}

async function extractTextFromWord(
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<ExtractAudienciaDocumentResult> {
  const ext = extensionOf(fileName);
  const preferDocx =
    ext === '.docx' || mimeType === WORD_DOCX_MIME || looksLikeZip(buffer);

  try {
    const texto = preferDocx
      ? await extractTextFromDocx(buffer)
      : await extractTextFromLegacyDoc(buffer);
    if (!texto) {
      throw new PdfExtractError(
        'El documento de Word no tiene texto para leer. Si es un escaneo, no se puede usar.',
        'EMPTY_PDF'
      );
    }
    return {
      texto,
      mimeType: preferDocx ? WORD_DOCX_MIME : 'application/msword',
    };
  } catch (err) {
    if (err instanceof PdfExtractError) throw err;
    if (preferDocx) {
      try {
        const texto = await extractTextFromLegacyDoc(buffer);
        if (texto) return { texto, mimeType: WORD_DOCX_MIME };
      } catch {
        /* cae al error de abajo */
      }
    }
    const message = err instanceof Error ? err.message : '';
    throw new PdfExtractError(
      message.includes('Unable to read')
        ? 'No se pudo leer este Word. Guardalo como .docx o PDF y volvé a subirlo.'
        : 'No se pudo leer el Word. Probá guardarlo como .docx o PDF.',
      'EMPTY_PDF'
    );
  }
}

/** Extrae texto de PDF, Word (.doc/.docx) o archivos de texto plano. */
export async function extractTextFromAudienciaDocument(
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<ExtractAudienciaDocumentResult> {
  if (isPlainText(fileName, mimeType)) {
    const texto = buffer.toString('utf-8').trim();
    if (!texto) throw new PdfExtractError(EMPTY_PDF_USER_MESSAGE, 'EMPTY_PDF');
    return { texto, mimeType: mimeType || 'text/plain' };
  }

  if (isPdf(fileName, mimeType)) {
    const { texto } = await extractTextFromPdfBuffer(buffer);
    return { texto, mimeType: 'application/pdf' };
  }

  if (isWordDocument(fileName, mimeType, buffer) || looksLikeOle(buffer) || looksLikeZip(buffer)) {
    return extractTextFromWord(buffer, fileName, mimeType);
  }

  throw new PdfExtractError(
    'Formato no soportado. Subí PDF, Word (.doc o .docx) o texto (.txt, .md).',
    'EMPTY_PDF'
  );
}

export { PdfExtractError, PDF_EXTRACT_CODES, SCANNED_PDF_USER_MESSAGE } from '@/lib/pdf-text-extract';
