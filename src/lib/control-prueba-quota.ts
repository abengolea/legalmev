import type { Firestore } from 'firebase-admin/firestore';
import { isControlPruebaSuperAdminUser } from '@/lib/platform-admin';
import { consumeEstudioQuota, loadEstudioForUser, resolveEstudioPool } from '@/lib/estudio';
import {
  formatControlPruebaInsufficientCreditsError,
  normalizeCreditAmount,
} from '@/lib/control-prueba-credits';
import {
  ensureControlPruebaTrialForUser,
  formatControlPruebaQuotaExhaustedError,
  maybeResetControlPruebaTrial,
  resolveControlPruebaAccess,
  type ControlPruebaAccess,
  type ControlPruebaUserFields,
} from '@/lib/control-prueba-access';

export function assertControlPruebaCreditsAvailable(
  access: ControlPruebaAccess,
  credits: number,
  numPages: number,
): { ok: true } | { ok: false; error: string } {
  if (access.unlimited) return { ok: true };
  const amount = normalizeCreditAmount(credits);
  const remaining = access.remaining ?? 0;
  if (remaining >= amount) return { ok: true };
  if (remaining <= 0) {
    return { ok: false, error: formatControlPruebaQuotaExhaustedError(access) };
  }
  return {
    ok: false,
    error: formatControlPruebaInsufficientCreditsError({
      credits: amount,
      remaining,
      numPages,
      estudioName: access.source === 'estudio' ? access.estudioName : null,
    }),
  };
}

export async function resolveControlPruebaAccessForUser(
  adminDb: Firestore,
  uid: string,
  user: ControlPruebaUserFields,
): Promise<ControlPruebaAccess> {
  const superAdmin = await isControlPruebaSuperAdminUser(adminDb, uid);
  if (superAdmin) {
    return resolveControlPruebaAccess(user, { superAdmin: true });
  }

  const estudio = await loadEstudioForUser(adminDb, uid, user);
  const pool = resolveEstudioPool(estudio, 'controlPrueba');
  if (pool) {
    return {
      hasAccess: true,
      unlimited: false,
      canCreate: pool.remaining > 0,
      remaining: pool.remaining,
      limit: pool.limit,
      used: pool.used,
      monthlyResetAt: null,
      source: 'estudio',
      estudioId: pool.estudioId,
      estudioName: pool.estudioName,
    };
  }

  let trial = await ensureControlPruebaTrialForUser(adminDb, uid, user);
  if (trial && typeof trial.limit === 'number' && trial.limit > 0) {
    trial = await maybeResetControlPruebaTrial(adminDb, uid, trial);
  }

  return resolveControlPruebaAccess({ ...user, controlPruebaTrial: trial });
}

export async function consumeControlPruebaQuota(
  adminDb: Firestore,
  uid: string,
  user: ControlPruebaUserFields,
  opts?: { amount?: number; numPages?: number },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const amount = normalizeCreditAmount(opts?.amount ?? 1);
  const numPages = Math.max(1, Math.round(opts?.numPages ?? 1));
  const access = await resolveControlPruebaAccessForUser(adminDb, uid, user);
  if (!access.hasAccess) {
    return { ok: false, error: 'Sin acceso a Control de prueba' };
  }
  if (access.unlimited) {
    return { ok: true };
  }

  const available = assertControlPruebaCreditsAvailable(access, amount, numPages);
  if (!available.ok) return available;

  if (access.source === 'estudio' && access.estudioId) {
    const consumed = await consumeEstudioQuota(adminDb, access.estudioId, 'controlPrueba', {
      uid,
      email: user.email,
      amount,
    });
    if (!consumed.ok) return consumed;
    return { ok: true };
  }

  let trial = user.controlPruebaTrial ?? (await ensureControlPruebaTrialForUser(adminDb, uid, user));
  if (trial && typeof trial.limit === 'number' && trial.limit > 0) {
    trial = await maybeResetControlPruebaTrial(adminDb, uid, trial);
  }
  const used = (trial.used ?? 0) + amount;

  await adminDb.collection('users').doc(uid).update({
    controlPruebaTrial: {
      ...trial,
      used,
      monthlyResetAt: trial.monthlyResetAt ?? null,
    },
    updatedAt: new Date().toISOString(),
  });

  return { ok: true };
}
