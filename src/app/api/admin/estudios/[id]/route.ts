import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requirePlatformAdmin } from '@/lib/api-auth';
import {
  ESTUDIOS_COLLECTION,
  buildEstudioQuota,
  clearEstudioFromMembers,
  loadEstudioById,
  parseEstudioQuotaLimit,
  renameEstudioMembers,
} from '@/lib/estudio';

/**
 * PATCH /api/admin/estudios/[id]
 * Actualiza nombre, notas y cupos compartidos.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requirePlatformAdmin(request);
    if (auth instanceof NextResponse) return auth;

    const { id } = await params;
    const adminDb = getAdminDb();
    const estudio = await loadEstudioById(adminDb, id);
    if (!estudio) {
      return NextResponse.json({ ok: false, error: 'Estudio no encontrado' }, { status: 404 });
    }

    const body = await request.json().catch(() => ({}));
    const update: Record<string, unknown> = { updatedAt: new Date().toISOString() };

    if ('name' in body) {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) {
        return NextResponse.json({ ok: false, error: 'El nombre no puede estar vacío' }, { status: 400 });
      }
      update.name = name;
    }

    if ('notes' in body) {
      update.notes = typeof body.notes === 'string' ? body.notes : '';
    }

    if ('controlPruebaLimit' in body) {
      const limit = parseEstudioQuotaLimit(body.controlPruebaLimit);
      if (body.controlPruebaLimit !== null && body.controlPruebaLimit !== '' && limit === undefined) {
        return NextResponse.json(
          { ok: false, error: 'La cantidad de Control de prueba debe ser un entero entre 0 y 999' },
          { status: 400 },
        );
      }
      update.controlPruebaQuota = limit
        ? buildEstudioQuota(
            limit,
            auth.uid,
            estudio.controlPruebaQuota,
            body.resetControlPruebaUsed === true,
          )
        : null;
    } else if (body.resetControlPruebaUsed === true && estudio.controlPruebaQuota) {
      update.controlPruebaQuota = buildEstudioQuota(
        estudio.controlPruebaQuota.limit,
        auth.uid,
        estudio.controlPruebaQuota,
        true,
      );
    }

    if ('audienciaLimit' in body) {
      const limit = parseEstudioQuotaLimit(body.audienciaLimit);
      if (body.audienciaLimit !== null && body.audienciaLimit !== '' && limit === undefined) {
        return NextResponse.json(
          { ok: false, error: 'La cantidad de audiencias debe ser un entero entre 0 y 999' },
          { status: 400 },
        );
      }
      update.audienciaQuota = limit
        ? buildEstudioQuota(
            limit,
            auth.uid,
            estudio.audienciaQuota,
            body.resetAudienciaUsed === true,
          )
        : null;
    } else if (body.resetAudienciaUsed === true && estudio.audienciaQuota) {
      update.audienciaQuota = buildEstudioQuota(
        estudio.audienciaQuota.limit,
        auth.uid,
        estudio.audienciaQuota,
        true,
      );
    }

    await adminDb.collection(ESTUDIOS_COLLECTION).doc(estudio.id).update(update);

    if (typeof update.name === 'string' && update.name !== estudio.name) {
      await renameEstudioMembers(adminDb, estudio, update.name);
    }

    const next = await loadEstudioById(adminDb, estudio.id);
    return NextResponse.json({ ok: true, estudio: next });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error' },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/admin/estudios/[id]
 * Elimina el estudio y desvincula a sus integrantes.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requirePlatformAdmin(request);
    if (auth instanceof NextResponse) return auth;

    const { id } = await params;
    const adminDb = getAdminDb();
    const estudio = await loadEstudioById(adminDb, id);
    if (!estudio) {
      return NextResponse.json({ ok: false, error: 'Estudio no encontrado' }, { status: 404 });
    }

    await clearEstudioFromMembers(adminDb, estudio.members);
    await adminDb.collection(ESTUDIOS_COLLECTION).doc(estudio.id).delete();

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error' },
      { status: 500 },
    );
  }
}
