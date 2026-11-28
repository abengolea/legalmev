import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requirePlatformAdmin } from '@/lib/api-auth';
import {
  ESTUDIOS_COLLECTION,
  buildEstudioQuota,
  parseEstudioQuotaLimit,
  serializeEstudio,
} from '@/lib/estudio';

/**
 * GET /api/admin/estudios
 * Lista estudios con miembros y cupos compartidos.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requirePlatformAdmin(request);
    if (auth instanceof NextResponse) return auth;

    const adminDb = getAdminDb();
    const snap = await adminDb.collection(ESTUDIOS_COLLECTION).get();
    const estudios = snap.docs
      .map((d) => serializeEstudio(d.id, (d.data() ?? {}) as Record<string, unknown>))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    return NextResponse.json({ ok: true, estudios });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/admin/estudios
 * Crea un estudio. Body: { name, notes?, controlPruebaLimit?, audienciaLimit? }
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await requirePlatformAdmin(request);
    if (auth instanceof NextResponse) return auth;

    const body = await request.json().catch(() => ({}));
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return NextResponse.json({ ok: false, error: 'El nombre del estudio es requerido' }, { status: 400 });
    }

    const controlPruebaLimit = parseEstudioQuotaLimit(body?.controlPruebaLimit);
    const audienciaLimit = parseEstudioQuotaLimit(body?.audienciaLimit);
    if (body?.controlPruebaLimit !== undefined && controlPruebaLimit === undefined) {
      return NextResponse.json(
        { ok: false, error: 'La cantidad de Control de prueba debe ser un entero entre 0 y 999' },
        { status: 400 },
      );
    }
    if (body?.audienciaLimit !== undefined && audienciaLimit === undefined) {
      return NextResponse.json(
        { ok: false, error: 'La cantidad de audiencias debe ser un entero entre 0 y 999' },
        { status: 400 },
      );
    }

    const now = new Date().toISOString();
    const notes = typeof body?.notes === 'string' ? body.notes.trim() : '';
    const adminDb = getAdminDb();
    const docRef = await adminDb.collection(ESTUDIOS_COLLECTION).add({
      name,
      notes,
      members: [],
      memberUids: [],
      memberEmails: [],
      controlPruebaQuota: controlPruebaLimit
        ? buildEstudioQuota(controlPruebaLimit, auth.uid)
        : null,
      audienciaQuota: audienciaLimit ? buildEstudioQuota(audienciaLimit, auth.uid) : null,
      uso: [],
      createdAt: now,
      updatedAt: now,
      createdBy: auth.uid,
    });

    const snap = await docRef.get();
    return NextResponse.json({
      ok: true,
      estudio: serializeEstudio(docRef.id, (snap.data() ?? { name, createdAt: now, updatedAt: now, createdBy: auth.uid }) as Record<string, unknown>),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error' },
      { status: 500 },
    );
  }
}
