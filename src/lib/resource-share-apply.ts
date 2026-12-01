import type { Firestore } from 'firebase-admin/firestore';
import { AUDIENCIA_SESSIONS_COLLECTION } from '@/lib/audiencia-session-access';
import { findRegisteredUserByEmail } from '@/lib/notificas-integration';
import { normalizeEmail } from '@/lib/platform-admin';
import {
  acceptPendingSharesForEmail,
  findCollaborator,
  normalizeSharedWith,
  shareIndexFields,
  upsertCollaborator,
  type ShareRole,
  type SharedCollaborator,
} from '@/lib/resource-sharing';
import {
  sendResourceShareInviteToUnregistered,
  sendResourceShareNotification,
  type ShareEmailResourceKind,
} from '@/lib/share-notification-email';

const CONTROL_PRUEBA_COLLECTION = 'controlPrueba';

export type ShareByEmailOk = {
  ok: true;
  sharedWith: SharedCollaborator[];
  collaborator: SharedCollaborator;
  pending: boolean;
  emailSent: boolean;
  emailError: string | null;
};

export type ShareByEmailErr = { ok: false; error: string; status: number };

export async function applyShareByEmail(params: {
  ownerUid: string;
  ownerEmail?: string | null;
  ownerName: string;
  targetEmail: string;
  role: ShareRole;
  existingSharedWith: unknown;
  resourceId: string;
  resourceTitle: string;
  kind: ShareEmailResourceKind;
}): Promise<ShareByEmailOk | ShareByEmailErr> {
  const email = normalizeEmail(params.targetEmail);
  if (!email || !email.includes('@')) {
    return { ok: false, error: 'Ingresá un email válido', status: 400 };
  }

  const ownerEmail = normalizeEmail(params.ownerEmail ?? '');
  if (email === ownerEmail) {
    return { ok: false, error: 'No podés compartirte el recurso a vos mismo', status: 400 };
  }

  const existing = normalizeSharedWith(params.existingSharedWith);
  const now = new Date().toISOString();
  const registered = await findRegisteredUserByEmail(email);

  if (registered?.uid === params.ownerUid) {
    return { ok: false, error: 'No podés compartirte el recurso a vos mismo', status: 400 };
  }

  const previous = findCollaborator(existing, { uid: registered?.uid, email });
  const collab: SharedCollaborator = {
    uid: registered?.uid ?? null,
    email,
    name: registered?.name || previous?.name || email.split('@')[0],
    role: params.role,
    sharedAt: previous?.sharedAt ?? now,
    sharedBy: params.ownerUid,
  };
  const sharedWith = upsertCollaborator(existing, collab);
  const pending = !collab.uid;

  const emailResult = pending
    ? await sendResourceShareInviteToUnregistered({
        toEmail: email,
        sharerName: params.ownerName,
        kind: params.kind,
        resourceTitle: params.resourceTitle,
        role: params.role,
      })
    : await sendResourceShareNotification({
        toEmail: email,
        recipientName: collab.name,
        sharerName: params.ownerName,
        kind: params.kind,
        resourceId: params.resourceId,
        resourceTitle: params.resourceTitle,
        role: params.role,
      });

  return {
    ok: true,
    sharedWith,
    collaborator: collab,
    pending,
    emailSent: emailResult.sent,
    emailError: emailResult.error ?? null,
  };
}

export function sharerDisplayName(
  userData: Record<string, unknown>,
  fallbackEmail?: string,
): string {
  const name = typeof userData.name === 'string' ? userData.name.trim() : '';
  if (name) return name;
  const email = typeof userData.email === 'string' ? userData.email.trim() : fallbackEmail ?? '';
  return email || 'Un usuario de LegalMev';
}

/** Cuando alguien se registra, le otorga los recursos que le habían compartido por email. */
export async function linkPendingResourceSharesForUser(
  adminDb: Firestore,
  uid: string,
  user: { email?: string | null; name?: string | null },
): Promise<number> {
  const email = normalizeEmail(user.email);
  if (!email || !uid) return 0;

  const name = user.name?.trim() || email.split('@')[0];
  const now = new Date().toISOString();
  let linked = 0;

  for (const collection of [CONTROL_PRUEBA_COLLECTION, AUDIENCIA_SESSIONS_COLLECTION]) {
    const snap = await adminDb.collection(collection).where('pendingShareEmails', 'array-contains', email).get();
    for (const doc of snap.docs) {
      const existing = normalizeSharedWith(doc.data()?.sharedWith);
      const hadPending = existing.some((c) => c.email === email && !c.uid);
      if (!hadPending) continue;
      const next = acceptPendingSharesForEmail(existing, { email, uid, name });
      await doc.ref.update({
        ...shareIndexFields(next),
        updatedAt: now,
      });
      linked += 1;
    }
  }

  return linked;
}
