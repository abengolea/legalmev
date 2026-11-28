import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import { normalizeEmail } from '@/lib/platform-admin';
import {
  ESTUDIOS_COLLECTION,
  ESTUDIO_QUOTA_FIELD,
  ESTUDIO_USO_MAX,
  estudioListsFromMembers,
  formatEstudioQuotaExhaustedError,
  isEstudioMemberRegistered,
  isMemberOfEstudio,
  remainingFromQuota,
  serializeEstudio,
  type Estudio,
  type EstudioMember,
  type EstudioQuota,
  type EstudioQuotaKind,
  type EstudioUserFields,
  type EstudioUsoEntry,
} from '@/lib/estudio-types';

export * from '@/lib/estudio-types';

export async function findRegisteredUserByEmail(
  adminDb: Firestore,
  email: string,
): Promise<{ uid: string; email: string; name: string; estudioId: string | null; estudioName: string | null } | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;

  const snap = await adminDb.collection('users').where('email', '==', normalized).limit(5).get();
  if (snap.empty) return null;

  const doc = snap.docs[0];
  const data = doc.data() ?? {};
  return {
    uid: doc.id,
    email: typeof data.email === 'string' ? normalizeEmail(data.email) : normalized,
    name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : normalized,
    estudioId: typeof data.estudioId === 'string' && data.estudioId ? data.estudioId : null,
    estudioName: typeof data.estudioName === 'string' && data.estudioName ? data.estudioName : null,
  };
}

export async function loadEstudioById(
  adminDb: Firestore,
  estudioId: string | null | undefined,
): Promise<Estudio | null> {
  const id = typeof estudioId === 'string' ? estudioId.trim() : '';
  if (!id) return null;
  const snap = await adminDb.collection(ESTUDIOS_COLLECTION).doc(id).get();
  if (!snap.exists) return null;
  return serializeEstudio(snap.id, (snap.data() ?? {}) as Record<string, unknown>);
}

/** Carga el estudio del usuario y verifica que figure como miembro. */
export async function loadEstudioForUser(
  adminDb: Firestore,
  uid: string,
  user: EstudioUserFields,
): Promise<Estudio | null> {
  const estudio = await loadEstudioById(adminDb, user.estudioId);
  if (!estudio) return null;
  if (!isMemberOfEstudio(estudio, uid)) return null;
  return estudio;
}

export async function consumeEstudioQuota(
  adminDb: Firestore,
  estudioId: string,
  kind: EstudioQuotaKind,
  actor: { uid: string; email?: string | null; amount?: number },
): Promise<
  | { ok: true; used: number; limit: number; remaining: number; estudioName: string }
  | { ok: false; error: string }
> {
  const ref = adminDb.collection(ESTUDIOS_COLLECTION).doc(estudioId);
  const field = ESTUDIO_QUOTA_FIELD[kind];
  const now = new Date().toISOString();
  const amount = Math.max(1, Math.round(actor.amount ?? 1));

  try {
    const result = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) {
        throw Object.assign(new Error('Estudio no encontrado'), { code: 'not_found' });
      }
      const estudio = serializeEstudio(snap.id, (snap.data() ?? {}) as Record<string, unknown>);
      if (!isMemberOfEstudio(estudio, actor.uid)) {
        throw Object.assign(new Error('El usuario no pertenece a este estudio'), { code: 'forbidden' });
      }
      const quota = kind === 'controlPrueba' ? estudio.controlPruebaQuota : estudio.audienciaQuota;
      if (!quota || quota.limit <= 0) {
        throw Object.assign(new Error('El estudio no tiene cupo asignado'), { code: 'no_pool' });
      }
      const remaining = remainingFromQuota(quota);
      if (remaining < amount) {
        throw Object.assign(
          new Error(
            remaining <= 0
              ? formatEstudioQuotaExhaustedError(kind, {
                  limit: quota.limit,
                  estudioName: estudio.name,
                })
              : `El estudio ${estudio.name} tiene ${remaining} crédito${remaining === 1 ? '' : 's'} y esta operación requiere ${amount}.`,
          ),
          { code: remaining <= 0 ? 'exhausted' : 'insufficient' },
        );
      }

      const nextQuota: EstudioQuota = {
        ...quota,
        used: quota.used + amount,
        lastConsumedAt: now,
        lastConsumedBy: actor.uid,
      };
      const usoEntry: EstudioUsoEntry = {
        uid: actor.uid,
        email: normalizeEmail(actor.email) || actor.uid,
        product: kind,
        at: now,
        credits: amount,
      };
      const uso = [...(estudio.uso ?? []), usoEntry].slice(-ESTUDIO_USO_MAX);

      tx.update(ref, {
        [field]: nextQuota,
        uso,
        updatedAt: now,
      });

      return {
        used: nextQuota.used,
        limit: nextQuota.limit,
        remaining: remainingFromQuota(nextQuota),
        estudioName: estudio.name,
      };
    });

    return { ok: true, ...result };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'No se pudo consumir el cupo del estudio';
    return { ok: false, error: message };
  }
}

export async function findEstudioByMemberEmail(
  adminDb: Firestore,
  email: string,
  excludeEstudioId?: string,
): Promise<Estudio | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;

  const indexed = await adminDb
    .collection(ESTUDIOS_COLLECTION)
    .where('memberEmails', 'array-contains', normalized)
    .limit(5)
    .get();

  for (const doc of indexed.docs) {
    if (excludeEstudioId && doc.id === excludeEstudioId) continue;
    return serializeEstudio(doc.id, (doc.data() ?? {}) as Record<string, unknown>);
  }

  const all = await adminDb.collection(ESTUDIOS_COLLECTION).get();
  for (const doc of all.docs) {
    if (excludeEstudioId && doc.id === excludeEstudioId) continue;
    const estudio = serializeEstudio(doc.id, (doc.data() ?? {}) as Record<string, unknown>);
    if (estudio.members.some((m) => m.email === normalized) || estudio.memberEmails.includes(normalized)) {
      return estudio;
    }
  }
  return null;
}

export async function addEstudioMemberDocs(
  adminDb: Firestore,
  estudio: Estudio,
  user: { uid: string | null; email: string; name: string },
): Promise<{ member: EstudioMember; registered: boolean }> {
  const now = new Date().toISOString();
  const email = normalizeEmail(user.email);
  const member: EstudioMember = {
    uid: user.uid,
    email,
    name: user.name,
    addedAt: now,
  };
  const nextMembers = [...estudio.members, member];
  const batch = adminDb.batch();
  const lists = estudioListsFromMembers(nextMembers);
  batch.update(adminDb.collection(ESTUDIOS_COLLECTION).doc(estudio.id), {
    members: nextMembers,
    memberUids: lists.memberUids,
    memberEmails: lists.memberEmails,
    updatedAt: now,
  });
  if (user.uid) {
    batch.update(adminDb.collection('users').doc(user.uid), {
      estudioId: estudio.id,
      estudioName: estudio.name,
      updatedAt: now,
    });
  }
  await batch.commit();
  return { member, registered: !!user.uid };
}

export async function removeEstudioMemberDocs(
  adminDb: Firestore,
  estudio: Estudio,
  selector: { uid?: string; email?: string },
): Promise<EstudioMember | null> {
  const uid = selector.uid?.trim() || '';
  const email = normalizeEmail(selector.email);
  const member = estudio.members.find(
    (m) => (uid && m.uid === uid) || (email && m.email === email),
  );
  if (!member) return null;

  const now = new Date().toISOString();
  const nextMembers = estudio.members.filter((m) => m !== member && m.email !== member.email);
  const lists = estudioListsFromMembers(nextMembers);
  const batch = adminDb.batch();
  batch.update(adminDb.collection(ESTUDIOS_COLLECTION).doc(estudio.id), {
    members: nextMembers,
    memberUids: lists.memberUids,
    memberEmails: lists.memberEmails,
    updatedAt: now,
  });
  if (isEstudioMemberRegistered(member) && member.uid) {
    batch.update(adminDb.collection('users').doc(member.uid), {
      estudioId: FieldValue.delete(),
      estudioName: FieldValue.delete(),
      updatedAt: now,
    });
  }
  await batch.commit();
  return member;
}

/** Cuando alguien se registra o entra, lo engancha al estudio donde ya estaba el email. */
export async function linkEstudioForUser(
  adminDb: Firestore,
  uid: string,
  user: { email?: string | null; name?: string | null; estudioId?: string | null },
): Promise<Estudio | null> {
  const email = normalizeEmail(user.email);
  if (!email || !uid) return null;

  if (user.estudioId) {
    const current = await loadEstudioById(adminDb, user.estudioId);
    if (current && (isMemberOfEstudio(current, uid) || current.members.some((m) => m.email === email))) {
      return current;
    }
  }

  const estudio = await findEstudioByMemberEmail(adminDb, email);
  if (!estudio) return null;

  const now = new Date().toISOString();
  const nextMembers = estudio.members.map((m) =>
    m.email === email
      ? {
          ...m,
          uid,
          name: (user.name && user.name.trim()) || m.name || email,
        }
      : m,
  );
  if (!nextMembers.some((m) => m.email === email)) {
    nextMembers.push({
      uid,
      email,
      name: (user.name && user.name.trim()) || email,
      addedAt: now,
    });
  }

  const batch = adminDb.batch();
  const lists = estudioListsFromMembers(nextMembers);
  batch.update(adminDb.collection(ESTUDIOS_COLLECTION).doc(estudio.id), {
    members: nextMembers,
    memberUids: lists.memberUids,
    memberEmails: lists.memberEmails,
    updatedAt: now,
  });
  batch.update(adminDb.collection('users').doc(uid), {
    estudioId: estudio.id,
    estudioName: estudio.name,
    updatedAt: now,
  });
  await batch.commit();
  return { ...estudio, members: nextMembers, ...lists };
}

export async function renameEstudioMembers(
  adminDb: Firestore,
  estudio: Estudio,
  name: string,
): Promise<void> {
  const registered = estudio.members.filter(isEstudioMemberRegistered);
  if (registered.length === 0) return;
  const now = new Date().toISOString();
  const batch = adminDb.batch();
  for (const member of registered) {
    if (!member.uid) continue;
    batch.update(adminDb.collection('users').doc(member.uid), {
      estudioName: name,
      updatedAt: now,
    });
  }
  await batch.commit();
}

export async function clearEstudioFromMembers(
  adminDb: Firestore,
  members: EstudioMember[],
): Promise<void> {
  const registered = members.filter(isEstudioMemberRegistered);
  if (registered.length === 0) return;
  const now = new Date().toISOString();
  const batch = adminDb.batch();
  for (const member of registered) {
    if (!member.uid) continue;
    batch.update(adminDb.collection('users').doc(member.uid), {
      estudioId: FieldValue.delete(),
      estudioName: FieldValue.delete(),
      updatedAt: now,
    });
  }
  await batch.commit();
}
