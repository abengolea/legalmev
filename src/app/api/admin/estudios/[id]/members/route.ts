import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requirePlatformAdmin } from '@/lib/api-auth';
import { normalizeEmail } from '@/lib/platform-admin';
import { parseEmailList } from '@/lib/user-invite-email.constants';
import {
  addEstudioMemberDocs,
  findEstudioByMemberEmail,
  findRegisteredUserByEmail,
  loadEstudioById,
  removeEstudioMemberDocs,
} from '@/lib/estudio';

function collectEmails(body: Record<string, unknown>): string[] {
  if (Array.isArray(body.emails)) {
    return parseEmailList((body.emails as unknown[]).map((e) => String(e ?? '')).join(',')).emails;
  }
  if (typeof body.email === 'string') {
    return parseEmailList(body.email).emails;
  }
  return [];
}

/**
 * POST /api/admin/estudios/[id]/members
 * Agrega integrantes por email. Pueden no estar registrados todavía.
 * Body: { email: string } | { emails: string[] }
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requirePlatformAdmin(request);
    if (auth instanceof NextResponse) return auth;

    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const emails = collectEmails(body);
    if (emails.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'Indicá al menos un email válido' },
        { status: 400 },
      );
    }

    const adminDb = getAdminDb();
    let estudio = await loadEstudioById(adminDb, id);
    if (!estudio) {
      return NextResponse.json({ ok: false, error: 'Estudio no encontrado' }, { status: 404 });
    }

    const added: { email: string; registered: boolean }[] = [];
    const skipped: { email: string; reason: string }[] = [];

    for (const email of emails) {
      estudio = (await loadEstudioById(adminDb, estudio.id)) ?? estudio;
      if (estudio.members.some((m) => m.email === email) || estudio.memberEmails.includes(email)) {
        skipped.push({ email, reason: 'Ya forma parte de este estudio' });
        continue;
      }

      const other = await findEstudioByMemberEmail(adminDb, email, estudio.id);
      if (other) {
        skipped.push({ email, reason: `Ya pertenece a ${other.name}` });
        continue;
      }

      const user = await findRegisteredUserByEmail(adminDb, email);
      if (user?.estudioId && user.estudioId !== estudio.id) {
        skipped.push({
          email,
          reason: `Ya pertenece a ${user.estudioName || 'otro estudio'}`,
        });
        continue;
      }

      const result = await addEstudioMemberDocs(adminDb, estudio, {
        uid: user?.uid ?? null,
        email,
        name: user?.name || email,
      });
      added.push({ email, registered: result.registered });
      estudio = (await loadEstudioById(adminDb, estudio.id)) ?? estudio;
    }

    if (added.length === 0) {
      const first = skipped[0];
      return NextResponse.json(
        {
          ok: false,
          error: first ? `${first.email}: ${first.reason}` : 'No se pudo agregar ningún integrante',
          skipped,
        },
        { status: 409 },
      );
    }

    const pending = added.filter((a) => !a.registered).length;
    const registered = added.filter((a) => a.registered).length;
    const parts: string[] = [];
    if (registered) parts.push(`${registered} con cuenta`);
    if (pending) {
      parts.push(
        `${pending} pendiente${pending === 1 ? '' : 's'} (van a usar el cupo cuando se registren)`,
      );
    }

    return NextResponse.json({
      ok: true,
      message: `Agregado${added.length === 1 ? '' : 's'}: ${parts.join(' · ')}`,
      added,
      skipped,
      estudio,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error' },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/admin/estudios/[id]/members
 * Quita un integrante. Body: { uid?: string, email?: string }
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requirePlatformAdmin(request);
    if (auth instanceof NextResponse) return auth;

    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const uid = typeof body?.uid === 'string' ? body.uid.trim() : '';
    const email = normalizeEmail(typeof body?.email === 'string' ? body.email : '');

    const adminDb = getAdminDb();
    const estudio = await loadEstudioById(adminDb, id);
    if (!estudio) {
      return NextResponse.json({ ok: false, error: 'Estudio no encontrado' }, { status: 404 });
    }

    const removed = await removeEstudioMemberDocs(adminDb, estudio, { uid, email });
    if (!removed) {
      return NextResponse.json(
        { ok: false, error: 'Ese usuario no pertenece a este estudio' },
        { status: 404 },
      );
    }

    const next = await loadEstudioById(adminDb, estudio.id);
    return NextResponse.json({
      ok: true,
      message: `${removed.email} fue quitado del estudio`,
      estudio: next,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error' },
      { status: 500 },
    );
  }
}
