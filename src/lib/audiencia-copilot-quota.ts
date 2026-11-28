import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import {
  AUDIENCIA_COPILOT_TRIAL_SESSIONS,
  formatAudienciaQuotaExhaustedError,
  hasUnlimitedAudienciaCopilotAccess,
  resolveAudienciaCopilotAccess,
  type AudienciaCopilotAccess,
  type AudienciaCopilotUserFields,
} from '@/lib/audiencia-copilot-access';
import { consumeEstudioQuota, loadEstudioForUser, resolveEstudioPool } from '@/lib/estudio';

export async function resolveAudienciaCopilotAccessForUser(
  adminDb: Firestore,
  uid: string,
  user: AudienciaCopilotUserFields,
): Promise<AudienciaCopilotAccess> {
  if (hasUnlimitedAudienciaCopilotAccess(user.email)) {
    return resolveAudienciaCopilotAccess(user);
  }

  const estudio = await loadEstudioForUser(adminDb, uid, user);
  const pool = resolveEstudioPool(estudio, 'audiencia');
  if (pool) {
    return {
      hasAccess: pool.remaining > 0,
      unlimited: false,
      remaining: pool.remaining,
      limit: pool.limit,
      used: pool.used,
      source: 'estudio',
      estudioId: pool.estudioId,
      estudioName: pool.estudioName,
    };
  }

  return resolveAudienciaCopilotAccess(user);
}

export async function consumeAudienciaCopilotQuota(
  adminDb: Firestore,
  uid: string,
  user: AudienciaCopilotUserFields,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const access = await resolveAudienciaCopilotAccessForUser(adminDb, uid, user);
  if (access.unlimited) return { ok: true };
  if (!access.hasAccess || (access.remaining ?? 0) <= 0) {
    return { ok: false, error: formatAudienciaQuotaExhaustedError(access) };
  }

  if (access.source === 'estudio' && access.estudioId) {
    const consumed = await consumeEstudioQuota(adminDb, access.estudioId, 'audiencia', {
      uid,
      email: user.email,
    });
    if (!consumed.ok) return consumed;
    return { ok: true };
  }

  const now = new Date().toISOString();
  const existingTrial = user.audienciaCopilotTrial;
  if (!existingTrial || typeof existingTrial.limit !== 'number') {
    await adminDb.collection('users').doc(uid).set(
      {
        audienciaCopilotTrial: {
          limit: AUDIENCIA_COPILOT_TRIAL_SESSIONS,
          used: 1,
          grantedAt: now,
          grantedBy: 'auto',
        },
        updatedAt: now,
      },
      { merge: true },
    );
  } else {
    await adminDb.collection('users').doc(uid).update({
      'audienciaCopilotTrial.used': FieldValue.increment(1),
      updatedAt: now,
    });
  }

  return { ok: true };
}
