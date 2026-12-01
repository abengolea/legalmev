import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { authorizeControlPrueba } from '@/lib/control-prueba-api-auth';
import { assertControlPruebaExpedienteAccess } from '@/lib/control-prueba-access';
import { normalizeEmail } from '@/lib/platform-admin';
import {
  findCollaborator,
  isShareRole,
  normalizeSharedWith,
  removeCollaboratorMatch,
  shareIndexFields,
  upsertCollaborator,
  type ShareRole,
} from '@/lib/resource-sharing';
import { applyShareByEmail, sharerDisplayName } from '@/lib/resource-share-apply';
import { serializeControlPruebaDoc } from '@/lib/control-prueba';

type RouteContext = { params: Promise<{ id: string }> };

/** GET — lista colaboradores (solo dueño). */
export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const auth = await authorizeControlPrueba(request);
    if (auth instanceof NextResponse) return auth;

    const { id } = await context.params;
    const adminDb = getAdminDb();
    const owned = await assertControlPruebaExpedienteAccess(adminDb, id, auth.uid, 'owner');
    if (!owned.ok) {
      return NextResponse.json({ ok: false, error: owned.error }, { status: owned.status });
    }

    return NextResponse.json({
      ok: true,
      sharedWith: normalizeSharedWith(owned.data.sharedWith),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error' },
      { status: 500 },
    );
  }
}

/** POST — compartir con email. Si no está registrado, queda pendiente y se envía invitación. */
export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const auth = await authorizeControlPrueba(request);
    if (auth instanceof NextResponse) return auth;

    const { id } = await context.params;
    const body = (await request.json()) as { email?: string; role?: string };
    const role: ShareRole = isShareRole(body.role) ? body.role : 'view';

    const adminDb = getAdminDb();
    const owned = await assertControlPruebaExpedienteAccess(adminDb, id, auth.uid, 'owner');
    if (!owned.ok) {
      return NextResponse.json({ ok: false, error: owned.error }, { status: owned.status });
    }

    const result = await applyShareByEmail({
      ownerUid: auth.uid,
      ownerEmail: String(auth.userData.email ?? ''),
      ownerName: sharerDisplayName(auth.userData),
      targetEmail: body.email ?? '',
      role,
      existingSharedWith: owned.data.sharedWith,
      resourceId: id,
      resourceTitle: String(owned.data.caratula ?? 'Control de prueba'),
      kind: 'control-prueba',
    });

    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
    }

    await adminDb.collection('controlPrueba').doc(id).update({
      ...shareIndexFields(result.sharedWith),
      updatedAt: FieldValue.serverTimestamp(),
    });

    const updated = await adminDb.collection('controlPrueba').doc(id).get();

    return NextResponse.json({
      ok: true,
      sharedWith: result.sharedWith,
      collaborator: result.collaborator,
      pending: result.pending,
      invitedToRegister: result.pending,
      emailSent: result.emailSent,
      emailError: result.emailError,
      expediente: serializeControlPruebaDoc(id, updated.data() ?? owned.data),
      myAccess: 'owner' as const,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error' },
      { status: 500 },
    );
  }
}

/** PATCH — cambiar rol de un colaborador (solo dueño). */
export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const auth = await authorizeControlPrueba(request);
    if (auth instanceof NextResponse) return auth;

    const { id } = await context.params;
    const body = (await request.json()) as { uid?: string; email?: string; role?: string };
    const targetUid = typeof body.uid === 'string' ? body.uid.trim() : '';
    const targetEmail = normalizeEmail(body.email ?? '');
    if ((!targetUid && !targetEmail) || !isShareRole(body.role)) {
      return NextResponse.json(
        { ok: false, error: 'Indicá el colaborador (uid o email) y el rol (view|edit)' },
        { status: 400 },
      );
    }

    const adminDb = getAdminDb();
    const owned = await assertControlPruebaExpedienteAccess(adminDb, id, auth.uid, 'owner');
    if (!owned.ok) {
      return NextResponse.json({ ok: false, error: owned.error }, { status: owned.status });
    }

    const existing = normalizeSharedWith(owned.data.sharedWith);
    const current = findCollaborator(existing, { uid: targetUid, email: targetEmail });
    if (!current) {
      return NextResponse.json({ ok: false, error: 'Colaborador no encontrado' }, { status: 404 });
    }

    const sharedWith = upsertCollaborator(existing, { ...current, role: body.role });
    await adminDb.collection('controlPrueba').doc(id).update({
      ...shareIndexFields(sharedWith),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ ok: true, sharedWith });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error' },
      { status: 500 },
    );
  }
}

/** DELETE — revocar acceso (?uid= y/o ?email=) (solo dueño). */
export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const auth = await authorizeControlPrueba(request);
    if (auth instanceof NextResponse) return auth;

    const { id } = await context.params;
    const search = new URL(request.url).searchParams;
    const targetUid = search.get('uid')?.trim() ?? '';
    const targetEmail = normalizeEmail(search.get('email') ?? '');
    if (!targetUid && !targetEmail) {
      return NextResponse.json({ ok: false, error: 'Falta uid o email del colaborador' }, { status: 400 });
    }

    const adminDb = getAdminDb();
    const owned = await assertControlPruebaExpedienteAccess(adminDb, id, auth.uid, 'owner');
    if (!owned.ok) {
      return NextResponse.json({ ok: false, error: owned.error }, { status: owned.status });
    }

    const sharedWith = removeCollaboratorMatch(normalizeSharedWith(owned.data.sharedWith), {
      uid: targetUid,
      email: targetEmail,
    });
    await adminDb.collection('controlPrueba').doc(id).update({
      ...shareIndexFields(sharedWith),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ ok: true, sharedWith });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error' },
      { status: 500 },
    );
  }
}
