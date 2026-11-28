export const ESTUDIOS_COLLECTION = 'estudios';

export const ESTUDIO_QUOTA_MIN = 1;
export const ESTUDIO_QUOTA_MAX = 999;
export const ESTUDIO_USO_MAX = 40;

export type EstudioQuotaKind = 'controlPrueba' | 'audiencia';

export type EstudioQuota = {
  limit: number;
  used: number;
  grantedAt: string;
  grantedBy?: string;
  lastConsumedAt?: string | null;
  lastConsumedBy?: string | null;
};

export type EstudioMember = {
  /** null hasta que la persona se registre en la app. */
  uid: string | null;
  email: string;
  name: string;
  addedAt: string;
};

export type EstudioUsoEntry = {
  uid: string;
  email: string;
  product: EstudioQuotaKind;
  at: string;
  credits?: number;
};

export type Estudio = {
  id: string;
  name: string;
  notes?: string;
  members: EstudioMember[];
  memberUids: string[];
  memberEmails: string[];
  controlPruebaQuota: EstudioQuota | null;
  audienciaQuota: EstudioQuota | null;
  uso?: EstudioUsoEntry[];
  createdAt: string;
  updatedAt: string;
  createdBy: string;
};

export type EstudioUserFields = {
  email?: string | null;
  name?: string | null;
  estudioId?: string | null;
  estudioName?: string | null;
};

export const ESTUDIO_QUOTA_FIELD: Record<EstudioQuotaKind, 'controlPruebaQuota' | 'audienciaQuota'> = {
  controlPrueba: 'controlPruebaQuota',
  audiencia: 'audienciaQuota',
};

export function parseEstudioQuotaLimit(raw: unknown): number | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > ESTUDIO_QUOTA_MAX) return undefined;
  if (n === 0) return null;
  return n;
}

export function parseEstudioQuota(raw: unknown): EstudioQuota | null {
  if (!raw || typeof raw !== 'object') return null;
  const q = raw as Record<string, unknown>;
  const limit = typeof q.limit === 'number' ? q.limit : Number(q.limit);
  if (!Number.isInteger(limit) || limit <= 0) return null;
  const used = typeof q.used === 'number' && Number.isFinite(q.used) ? Math.max(0, q.used) : 0;
  return {
    limit,
    used,
    grantedAt: typeof q.grantedAt === 'string' ? q.grantedAt : new Date().toISOString(),
    grantedBy: typeof q.grantedBy === 'string' ? q.grantedBy : undefined,
    lastConsumedAt: typeof q.lastConsumedAt === 'string' ? q.lastConsumedAt : null,
    lastConsumedBy: typeof q.lastConsumedBy === 'string' ? q.lastConsumedBy : null,
  };
}

export function buildEstudioQuota(
  limit: number,
  grantedBy: string,
  existing?: EstudioQuota | null,
  resetUsed = false,
): EstudioQuota {
  const now = new Date().toISOString();
  return {
    limit,
    used: resetUsed || !existing ? 0 : existing.used,
    grantedAt: existing && !resetUsed ? existing.grantedAt : now,
    grantedBy: existing && !resetUsed ? existing.grantedBy : grantedBy,
    lastConsumedAt: resetUsed || !existing ? null : existing.lastConsumedAt ?? null,
    lastConsumedBy: resetUsed || !existing ? null : existing.lastConsumedBy ?? null,
  };
}

export function remainingFromQuota(quota: EstudioQuota): number {
  return Math.max(0, quota.limit - quota.used);
}

export function estudioHasSharedPool(
  estudio: Pick<Estudio, 'controlPruebaQuota' | 'audienciaQuota'> | null | undefined,
  kind: EstudioQuotaKind,
): boolean {
  const quota = kind === 'controlPrueba' ? estudio?.controlPruebaQuota : estudio?.audienciaQuota;
  return !!quota && quota.limit > 0;
}

export function resolveEstudioPool(
  estudio: Pick<Estudio, 'id' | 'name' | 'controlPruebaQuota' | 'audienciaQuota'> | null | undefined,
  kind: EstudioQuotaKind,
): {
  remaining: number;
  limit: number;
  used: number;
  estudioId: string;
  estudioName: string;
} | null {
  if (!estudio) return null;
  const quota = kind === 'controlPrueba' ? estudio.controlPruebaQuota : estudio.audienciaQuota;
  if (!quota || quota.limit <= 0) return null;
  return {
    remaining: remainingFromQuota(quota),
    limit: quota.limit,
    used: quota.used,
    estudioId: estudio.id,
    estudioName: estudio.name,
  };
}

function parseMember(raw: unknown): EstudioMember | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const email = typeof m.email === 'string' ? m.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) return null;
  const uid = typeof m.uid === 'string' && m.uid.trim() ? m.uid.trim() : null;
  const name = typeof m.name === 'string' && m.name.trim() ? m.name.trim() : email;
  const addedAt = typeof m.addedAt === 'string' ? m.addedAt : '';
  return { uid, email, name, addedAt };
}

export function serializeEstudio(id: string, data: Record<string, unknown>): Estudio {
  const members = Array.isArray(data.members)
    ? data.members.map(parseMember).filter((m): m is EstudioMember => m != null)
    : [];
  const memberUids = Array.isArray(data.memberUids)
    ? (data.memberUids as unknown[]).filter((u): u is string => typeof u === 'string' && !!u)
    : members.map((m) => m.uid).filter((u): u is string => !!u);
  const memberEmails = Array.isArray(data.memberEmails)
    ? (data.memberEmails as unknown[])
        .filter((e): e is string => typeof e === 'string' && e.includes('@'))
        .map((e) => e.trim().toLowerCase())
    : members.map((m) => m.email);
  return {
    id,
    name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : 'Estudio',
    notes: typeof data.notes === 'string' ? data.notes : '',
    members,
    memberUids,
    memberEmails: [...new Set(memberEmails)],
    controlPruebaQuota: parseEstudioQuota(data.controlPruebaQuota),
    audienciaQuota: parseEstudioQuota(data.audienciaQuota),
    uso: Array.isArray(data.uso) ? (data.uso as EstudioUsoEntry[]) : [],
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
    createdBy: typeof data.createdBy === 'string' ? data.createdBy : '',
  };
}

export function isEstudioMemberRegistered(member: Pick<EstudioMember, 'uid'>): boolean {
  return typeof member.uid === 'string' && member.uid.length > 0;
}

export function isMemberOfEstudio(
  estudio: Pick<Estudio, 'members' | 'memberUids'>,
  uid: string,
): boolean {
  if (!uid) return false;
  if (estudio.memberUids.includes(uid)) return true;
  return estudio.members.some((m) => m.uid === uid);
}

export function estudioListsFromMembers(members: EstudioMember[]): {
  memberUids: string[];
  memberEmails: string[];
} {
  return {
    memberUids: members.map((m) => m.uid).filter((u): u is string => !!u),
    memberEmails: [...new Set(members.map((m) => m.email).filter(Boolean))],
  };
}

export function formatEstudioQuotaExhaustedError(
  kind: EstudioQuotaKind,
  pool: { limit: number; estudioName: string },
): string {
  const unit = kind === 'controlPrueba' ? 'créditos de Control de prueba' : 'audiencias';
  return `El estudio ${pool.estudioName} agotó el cupo compartido de ${pool.limit} ${unit}.`;
}
