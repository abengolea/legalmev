import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authorizeAudienciaCopilot } from '@/lib/audiencia-copilot-api-auth';
import { assertAudienciaSessionAccess } from '@/lib/audiencia-session-access';
import {
  extractTextFromAudienciaDocument,
  PdfExtractError,
} from '@/lib/audiencia-document-extract';
import { extractPreguntasFromTexto } from '@/lib/audiencia-preguntas-from-doc';

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_TEXTO = 80_000;

export const maxDuration = 60;

async function readUploadFile(file: FormDataEntryValue | null): Promise<{
  buffer: Buffer;
  name: string;
  mimeType: string;
} | null> {
  if (!file || typeof file === 'string') return null;
  const name = 'name' in file && typeof file.name === 'string' ? file.name : 'cuestionario.pdf';
  const mimeType = 'type' in file && typeof file.type === 'string' ? file.type : '';
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length === 0) return null;
  return { buffer, name, mimeType };
}

/**
 * POST /api/admin/audiencia-copilot/sessions/[id]/import-preguntas
 * Extrae preguntas de un PDF/texto del abogado (sin IA).
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authorizeAudienciaCopilot(request);
    if (auth instanceof NextResponse) return auth;

    const { id: sessionId } = await params;
    const adminDb = getAdminDb();
    const accessResult = await assertAudienciaSessionAccess(adminDb, sessionId, auth.uid, 'edit');
    if (!accessResult.ok) {
      return NextResponse.json(
        { ok: false, error: accessResult.error },
        { status: accessResult.status }
      );
    }

    const contentType = request.headers.get('content-type') ?? '';
    let texto = '';
    let fileName: string | undefined;

    if (contentType.includes('application/json')) {
      const body = (await request.json()) as { texto?: unknown };
      texto = typeof body.texto === 'string' ? body.texto : '';
    } else {
      const form = await request.formData();
      const pasted = form.get('texto');
      if (typeof pasted === 'string' && pasted.trim()) {
        texto = pasted;
      } else {
        const upload = await readUploadFile(form.get('file'));
        if (!upload) {
          return NextResponse.json(
            { ok: false, error: 'Subí un PDF o .txt, o pegá el cuestionario.' },
            { status: 400 }
          );
        }
        if (upload.buffer.length > MAX_FILE_BYTES) {
          return NextResponse.json(
            { ok: false, error: 'Archivo demasiado grande (máx. 8 MB)' },
            { status: 400 }
          );
        }
        const ext = upload.name.toLowerCase();
        if (ext.endsWith('.doc') || ext.endsWith('.docx')) {
          return NextResponse.json(
            {
              ok: false,
              error:
                'Word no se puede leer directo. Guardalo como PDF o .txt, o pegá las preguntas acá.',
            },
            { status: 400 }
          );
        }
        const extracted = await extractTextFromAudienciaDocument(
          upload.buffer,
          upload.name,
          upload.mimeType
        );
        texto = extracted.texto;
        fileName = upload.name;
      }
    }

    texto = texto.slice(0, MAX_TEXTO).trim();
    if (!texto) {
      return NextResponse.json(
        { ok: false, error: 'El archivo no tiene texto seleccionable.' },
        { status: 422 }
      );
    }

    const preguntas = extractPreguntasFromTexto(texto);
    if (preguntas.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'No se detectaron preguntas. Numerálas (1., 2., 3.) o dejá una por renglón, con signo de pregunta.',
        },
        { status: 422 }
      );
    }

    return NextResponse.json({
      ok: true,
      preguntas,
      count: preguntas.length,
      fileName,
    });
  } catch (err) {
    console.error('[audiencia-copilot/import-preguntas]', err);
    if (err instanceof PdfExtractError) {
      return NextResponse.json(
        { ok: false, error: err.message, code: err.code },
        { status: 422 }
      );
    }
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error interno' },
      { status: 500 }
    );
  }
}
