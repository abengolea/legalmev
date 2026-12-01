import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { normalizeMembers, type ColegioMember } from '@/lib/colegio-members';
import { PDF_DOWNLOADS_UNLIMITED, lifetimePremiumUserFields } from '@/lib/pdf-downloads-policy';
import { buildRegistrationControlPruebaTrial } from '@/lib/control-prueba-access';
import { buildDefaultAudienciaCopilotTrial } from '@/lib/audiencia-copilot-access';
import { linkEstudioForUser } from '@/lib/estudio';
import { linkPendingResourceSharesForUser } from '@/lib/resource-share-apply';

export type CheckColegioResult =
  | { ok: true; alreadyPremium: true; premiumSource?: string | null; colegioName?: string }
  | { ok: true; premiumFromColegio: true; colegioName: string }
  | { ok: true; colegioSuspended: true; colegioName: string }
  | { ok: true; notInColegio: true }
  | { ok: true; noEmail: true }
  | { ok: true; profileCreated: true };

function colegioPremiumUpdate(
  colegioId: string,
  colegioName: string,
  resetDownloads: boolean
): Record<string, unknown> {
  const now = new Date().toISOString();
  const update: Record<string, unknown> = {
    tier: 'premium',
    colegioId,
    premiumSource: 'colegio',
    colegioName,
    colegioSuspended: null,
    premiumForever: null,
    updatedAt: now,
  };
  if (resetDownloads) {
    update.downloadsThisMonth = 0;
    update.monthlyResetAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  }
  return update;
}

/** Asegura perfil Firestore para cuentas Auth sin documento (p. ej. primer login con Google). */
export async function ensureUserProfile(
  adminDb: Firestore,
  adminAuth: Auth,
  uid: string
): Promise<{ email: string; created: boolean } | null> {
  const userRef = adminDb.collection('users').doc(uid);
  const existing = await userRef.get();
  if (existing.exists) {
    const data = existing.data();
    const email = String(data?.email || '').toLowerCase().trim();
    const updates: Record<string, unknown> = {};
    if (email && data?.email !== email) {
      updates.email = email;
    }
    if (
      PDF_DOWNLOADS_UNLIMITED &&
      (data?.premiumForever !== true || data?.tier !== 'premium')
    ) {
      Object.assign(updates, lifetimePremiumUserFields(data?.premiumSource as string | null | undefined));
    }
    const existingTrial = data?.controlPruebaTrial as { limit?: number } | null | undefined;
    if (!existingTrial || typeof existingTrial.limit !== 'number' || existingTrial.limit <= 0) {
      updates.controlPruebaTrial = buildRegistrationControlPruebaTrial('registration');
    }
    if (Object.keys(updates).length > 0) {
      updates.updatedAt = new Date().toISOString();
      await userRef.update(updates);
    }
    return email ? { email, created: false } : null;
  }

  const authUser = await adminAuth.getUser(uid);
  const email = String(authUser.email || '').toLowerCase().trim();
  if (!email) return null;

  const now = new Date().toISOString();
  await userRef.set({
    name: authUser.displayName?.trim() || email.split('@')[0],
    email,
    role: 'abogado',
    status: 'activo',
    ...(PDF_DOWNLOADS_UNLIMITED
      ? lifetimePremiumUserFields('lifetime')
      : { tier: 'free', freeDownloadsUsed: 0 }),
    audienciaCopilotTrial: buildDefaultAudienciaCopilotTrial('registration'),
    controlPruebaTrial: buildRegistrationControlPruebaTrial('registration'),
    phone: '',
    createdAt: now,
    updatedAt: now,
  });

  return { email, created: true };
}

/**
 * Vincula premium por colegio si el email está en un convenio activo.
 * Idempotente: puede llamarse en registro, login o sync manual.
 */
export async function checkColegioForUser(
  adminDb: Firestore,
  adminAuth: Auth,
  uid: string
): Promise<CheckColegioResult> {
  const profile = await ensureUserProfile(adminDb, adminAuth, uid);
  if (!profile) return { ok: true, noEmail: true };

  const userRef = adminDb.collection('users').doc(uid);
  const userSnap = await userRef.get();
  const userData = userSnap.data();
  if (!userSnap.exists || !userData) return { ok: true, noEmail: true };

  try {
    await linkEstudioForUser(adminDb, uid, {
      email: profile.email,
      name: typeof userData.name === 'string' ? userData.name : null,
      estudioId: typeof userData.estudioId === 'string' ? userData.estudioId : null,
    });
  } catch (err) {
    console.warn('[check-colegio] No se pudo vincular estudio', err);
  }

  try {
    await linkPendingResourceSharesForUser(adminDb, uid, {
      email: profile.email,
      name: typeof userData.name === 'string' ? userData.name : null,
    });
  } catch (err) {
    console.warn('[check-colegio] No se pudo vincular recursos compartidos', err);
  }

  const email = profile.email;
  const premiumSource = userData.premiumSource as string | null | undefined;
  const tier = userData.tier as string | undefined;

  if (premiumSource === 'payment' && tier === 'premium') {
    return { ok: true, alreadyPremium: true, premiumSource: 'payment' };
  }

  const colegiosSnap = await adminDb.collection('colegios').where('convenioActivo', '==', true).get();

  type Match = { colegioId: string; colegioName: string; estado: 'activo' | 'suspendido' };
  let match: Match | null = null;

  for (const doc of colegiosSnap.docs) {
    const data = doc.data();
    const members = normalizeMembers(
      (data.members || []) as ColegioMember[]
    );
    const found = members.find((m) => m.email === email);
    if (found) {
      match = {
        colegioId: doc.id,
        colegioName: String(data.name || ''),
        estado: found.estado === 'suspendido' ? 'suspendido' : 'activo',
      };
      break;
    }
  }

  if (
    match &&
    premiumSource === 'colegio' &&
    tier === 'premium' &&
    userData.colegioId === match.colegioId &&
    match.estado === 'activo' &&
    userData.colegioSuspended !== true
  ) {
    return {
      ok: true,
      alreadyPremium: true,
      premiumSource: 'colegio',
      colegioName: match.colegioName,
    };
  }

  if (match?.estado === 'activo') {
    const resetDownloads = tier !== 'premium' || premiumSource !== 'colegio';
    await userRef.update(colegioPremiumUpdate(match.colegioId, match.colegioName, resetDownloads));
    return { ok: true, premiumFromColegio: true, colegioName: match.colegioName };
  }

  if (match?.estado === 'suspendido' && premiumSource === 'colegio') {
    // PDFs siguen ilimitados para todos; solo se marca la suspensión del convenio.
    await userRef.update({
      ...(PDF_DOWNLOADS_UNLIMITED
        ? lifetimePremiumUserFields('lifetime')
        : { tier: 'free', premiumSource: null }),
      colegioSuspended: true,
      colegioId: match.colegioId,
      colegioName: match.colegioName,
      updatedAt: new Date().toISOString(),
    });
    return { ok: true, colegioSuspended: true, colegioName: match.colegioName };
  }

  if (profile.created) return { ok: true, profileCreated: true };
  return { ok: true, notInColegio: true };
}
