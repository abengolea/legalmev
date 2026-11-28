import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authorizeControlPrueba } from '@/lib/control-prueba-api-auth';
import {
  assertControlPruebaExpedienteAccess,
  formatControlPruebaQuotaExhaustedError,
  type ControlPruebaTrial,
} from '@/lib/control-prueba-access';
import { assertControlPruebaCreditsAvailable, consumeControlPruebaQuota } from '@/lib/control-prueba-quota';
import type { ControlPruebaItem } from '@/types/control-prueba';
import {
  applyImportToFirestore,
  runImportAnalysis,
  type ImportPreviewPayload,
} from '@/lib/control-prueba-import-apply';
import { serializeControlPruebaDoc } from '@/lib/control-prueba';
import { shouldConsumeControlPruebaIaQuota } from '@/lib/control-prueba-import-ux';
import { creditsForPdfPages, resolvePdfPageCount } from '@/lib/control-prueba-credits';

export const maxDuration = 120;

type AnalyzeBody = {
  texto?: string;
  caratula?: string;
  numeroExpediente?: string;
  juzgado?: string;
  fuero?: string;
  expedienteUrl?: string;
  expedienteId?: string;
  mergeMode?: 'append' | 'replace' | 'reconcile';
  pdfFileName?: string;
  numPages?: number;
  textoLength?: number;
  /** Solo analiza con IA y devuelve preview (no guarda). */
  previewOnly?: boolean;
  /** Confirma importación con datos del preview (sin re-ejecutar IA). */
  confirmImport?: boolean;
  preview?: ImportPreviewPayload;
  selectedItemIds?: string[];
  /** Parte(s) que representamos — filtra resumen a nuestra prueba. */
  parteRepresentada?: 'actor' | 'demandado' | 'tercero' | '';
  partesRepresentadas?: ('actor' | 'demandado' | 'tercero')[];
};

function countByCategoria(items: ControlPruebaItem[]): Record<string, number> {
  const counts: Record<string, number> = { prueba: 0, diligencia: 0, audiencia: 0 };
  for (const item of items) {
    const cat = item.categoria ?? 'prueba';
    if (cat in counts) counts[cat] += 1;
  }
  return counts;
}

function resolveImportCredits(body: AnalyzeBody): { pages: number; credits: number } {
  const pages = resolvePdfPageCount({
    numPages: body.numPages ?? body.preview?.numPages,
    textoLength: body.textoLength ?? body.preview?.textoLength ?? body.texto?.length,
  });
  return { pages, credits: creditsForPdfPages(pages) };
}

function countByParte(items: ControlPruebaItem[]): Record<string, number> {
  const counts: Record<string, number> = { actor: 0, demandado: 0, otros: 0 };
  for (const item of items) {
    const parte = item.ofrecidaPor ?? 'actor';
    if (parte === 'actor') counts.actor += 1;
    else if (parte === 'demandado') counts.demandado += 1;
    else counts.otros += 1;
  }
  return counts;
}

/**
 * POST /api/admin/control-prueba/analyze-text
 * Paso 2: previewOnly → IA + preview | confirmImport → guardar | default → previewOnly
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await authorizeControlPrueba(request);
    if (auth instanceof NextResponse) return auth;

    const body = (await request.json()) as AnalyzeBody;
    const mergeMode = body.mergeMode === 'append' ? 'append' : body.mergeMode === 'reconcile' ? 'reconcile' : 'replace';

    if (body.confirmImport && body.preview) {
      const expedienteId = body.expedienteId?.trim() || null;
      const adminDb = getAdminDb();
      let consumeIa = true;

      if (expedienteId) {
        const owned = await assertControlPruebaExpedienteAccess(
          adminDb,
          expedienteId,
          auth.uid,
          'edit',
        );
        if (!owned.ok) {
          return NextResponse.json({ ok: false, error: owned.error }, { status: owned.status });
        }
        consumeIa = shouldConsumeControlPruebaIaQuota(
          typeof owned.data.pdfFileName === 'string' ? owned.data.pdfFileName : null,
        );
      } else {
        consumeIa = true;
      }

      const { pages, credits } = resolveImportCredits(body);

      if (consumeIa && !auth.unlimited) {
        if (!auth.access.canCreate) {
          return NextResponse.json(
            {
              ok: false,
              error: formatControlPruebaQuotaExhaustedError(auth.access),
            },
            { status: 403 },
          );
        }
        const enough = assertControlPruebaCreditsAvailable(auth.access, credits, pages);
        if (!enough.ok) {
          return NextResponse.json({ ok: false, error: enough.error }, { status: 403 });
        }
        const quota = await consumeControlPruebaQuota(
          adminDb,
          auth.uid,
          {
            email: auth.userData.email as string | undefined,
            estudioId: (auth.userData.estudioId as string | undefined) ?? null,
            controlPruebaTrial: auth.userData.controlPruebaTrial as ControlPruebaTrial | undefined,
          },
          { amount: credits, numPages: pages },
        );
        if (!quota.ok) {
          return NextResponse.json({ ok: false, error: quota.error }, { status: 403 });
        }
      }

      const applied = await applyImportToFirestore({
        expedienteId,
        mergeMode,
        pdfFileName: body.pdfFileName,
        preview: body.preview,
        selectedItemIds: body.selectedItemIds,
        uid: auth.uid,
      });

      if (!applied.ok) {
        return NextResponse.json({ ok: false, error: applied.error }, { status: 400 });
      }

      const itemsForStats = body.selectedItemIds?.length
        ? body.preview.items.filter((i) => body.selectedItemIds!.includes(i.id))
        : body.preview.items;

      return NextResponse.json({
        ok: true,
        step: 'confirmed',
        expediente: serializeControlPruebaDoc(applied.expedienteId, applied.data),
        import: {
          itemsAdded: applied.importedCount,
          mergeMode: applied.mergeMode,
          pdfFileName: body.pdfFileName,
          resumen: body.preview.resumenCaso,
          byParte: countByParte(itemsForStats),
          byCategoria: countByCategoria(itemsForStats),
          reconcile: applied.reconcileStats,
          filter: {
            descartados: body.preview.descartados.length,
            reclasificados: body.preview.reclasificados.length,
          },
          oficiosAutenticidad: body.preview.oficiosAutenticidadPendientes.length,
          tokenUsage: body.preview.tokenUsage,
          creditsCharged: consumeIa && !auth.unlimited ? credits : 0,
          numPages: pages,
        },
      });
    }

    const rawTexto = body.texto?.trim();
    if (!rawTexto || rawTexto.length < 200) {
      console.warn('[control-prueba/analyze-text] Texto insuficiente', {
        pdfFileName: body.pdfFileName ?? '',
        textoChars: rawTexto?.length ?? 0,
      });
      return NextResponse.json(
        { ok: false, error: 'Texto insuficiente. Primero extraé el PDF (paso 1).' },
        { status: 400 },
      );
    }

    console.info('[control-prueba/analyze-text] POST preview', {
      pdfFileName: body.pdfFileName ?? '',
      textoChars: rawTexto.length,
      expedienteId: body.expedienteId ?? null,
    });

    let consumeIaPreview = true;
    if (body.expedienteId?.trim()) {
      const adminDb = getAdminDb();
      const owned = await assertControlPruebaExpedienteAccess(
        adminDb,
        body.expedienteId.trim(),
        auth.uid,
        'edit',
      );
      if (owned.ok) {
        consumeIaPreview = shouldConsumeControlPruebaIaQuota(
          typeof owned.data.pdfFileName === 'string' ? owned.data.pdfFileName : null,
        );
      }
    }

    const previewCredits = resolveImportCredits({
      ...body,
      texto: rawTexto,
      textoLength: body.textoLength ?? rawTexto.length,
    });

    if (consumeIaPreview && !auth.unlimited) {
      const enough = assertControlPruebaCreditsAvailable(
        auth.access,
        previewCredits.credits,
        previewCredits.pages,
      );
      if (!enough.ok) {
        return NextResponse.json({ ok: false, error: enough.error }, { status: 403 });
      }
    }

    const result = await runImportAnalysis({
      texto: rawTexto,
      caratula: body.caratula,
      numeroExpediente: body.numeroExpediente,
      juzgado: body.juzgado,
      fuero: body.fuero,
      expedienteUrl: body.expedienteUrl,
      pdfFileName: body.pdfFileName,
      parteRepresentada: body.parteRepresentada,
      partesRepresentadas: body.partesRepresentadas,
      numPages: previewCredits.pages,
      textoLength: body.textoLength ?? rawTexto.length,
    });

    if (!result.ok) {
      console.warn('[control-prueba/analyze-text] Sin ítems tras filtro', {
        pdfFileName: body.pdfFileName ?? '',
        descartados: result.filter?.descartados ?? 0,
        muestra: result.filter?.muestra?.slice(0, 3),
      });
      return NextResponse.json(
        { ok: false, error: result.error, filter: result.filter },
        { status: 422 },
      );
    }

    const { preview, usage } = result;

    return NextResponse.json({
      ok: true,
      step: 'preview',
      preview,
      import: {
        itemsAdded: preview.items.length,
        pdfFileName: body.pdfFileName,
        resumen: preview.resumenCaso,
        byParte: countByParte(preview.items),
        byCategoria: countByCategoria(preview.items),
        filter: {
          descartados: preview.descartados.length,
          reclasificados: preview.reclasificados.length,
          descartadosMuestra: preview.descartadosMuestra,
        },
        oficiosAutenticidad: preview.oficiosAutenticidadPendientes.length,
        tokenUsage: usage,
      },
    });
  } catch (err) {
    console.error('[control-prueba/analyze-text]', err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error interno' },
      { status: 500 },
    );
  }
}
