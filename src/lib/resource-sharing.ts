/** ACL de recursos compartidos (Control de prueba / Copiloto). Incluye invitados aún no registrados. */

export type ShareRole = 'view' | 'edit';

export type SharedCollaborator = {
  /** null hasta que la persona se registre en LegalMev. */
  uid: string | null;
  email: string;
  name: string;
  role: ShareRole;
  sharedAt: string;
  sharedBy: string;
};

export type ResourceAccessLevel = 'owner' | ShareRole;

export function isShareRole(value: unknown): value is ShareRole {
  return value === 'view' || value === 'edit';
}

export function isPendingCollaborator(c: Pick<SharedCollaborator, 'uid'>): boolean {
  return !c.uid;
}

export function collaboratorKey(c: Pick<SharedCollaborator, 'uid' | 'email'>): string {
  return c.uid || c.email;
}

export function normalizeSharedWith(raw: unknown): SharedCollaborator[] {
  if (!Array.isArray(raw)) return [];
  const out: SharedCollaborator[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const uidRaw = typeof o.uid === 'string' ? o.uid.trim() : '';
    const email = typeof o.email === 'string' ? o.email.trim().toLowerCase() : '';
    if (!email || !email.includes('@') || !isShareRole(o.role)) continue;
    out.push({
      uid: uidRaw || null,
      email,
      name: typeof o.name === 'string' && o.name.trim() ? o.name.trim() : email.split('@')[0],
      role: o.role,
      sharedAt: typeof o.sharedAt === 'string' ? o.sharedAt : new Date().toISOString(),
      sharedBy: typeof o.sharedBy === 'string' ? o.sharedBy : '',
    });
  }
  return out;
}

export function sharedWithUidsFrom(list: SharedCollaborator[]): string[] {
  return [...new Set(list.map((c) => c.uid).filter((u): u is string => typeof u === 'string' && !!u))];
}

export function pendingShareEmailsFrom(list: SharedCollaborator[]): string[] {
  return [...new Set(list.filter(isPendingCollaborator).map((c) => c.email).filter(Boolean))];
}

export function shareIndexFields(list: SharedCollaborator[]): {
  sharedWith: SharedCollaborator[];
  sharedWithUids: string[];
  pendingShareEmails: string[];
} {
  return {
    sharedWith: list,
    sharedWithUids: sharedWithUidsFrom(list),
    pendingShareEmails: pendingShareEmailsFrom(list),
  };
}

export function getOwnerUid(
  data: FirebaseFirestore.DocumentData | Record<string, unknown> | null | undefined,
  ownerField: 'createdBy' | 'userId',
): string | null {
  if (!data) return null;
  const v = data[ownerField];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

export function resolveResourceAccess(
  data: FirebaseFirestore.DocumentData | Record<string, unknown> | null | undefined,
  uid: string,
  ownerField: 'createdBy' | 'userId',
): ResourceAccessLevel | null {
  if (!data || !uid) return null;
  const owner = getOwnerUid(data, ownerField);
  if (owner === uid) return 'owner';
  const collab = normalizeSharedWith(data.sharedWith).find((c) => c.uid === uid);
  return collab?.role ?? null;
}

export function canViewResource(level: ResourceAccessLevel | null): boolean {
  return level === 'owner' || level === 'view' || level === 'edit';
}

export function canEditResource(level: ResourceAccessLevel | null): boolean {
  return level === 'owner' || level === 'edit';
}

export function isResourceOwner(level: ResourceAccessLevel | null): boolean {
  return level === 'owner';
}

export function upsertCollaborator(
  existing: SharedCollaborator[],
  next: SharedCollaborator,
): SharedCollaborator[] {
  const without = existing.filter((c) => {
    if (next.uid && c.uid === next.uid) return false;
    if (c.email === next.email) return false;
    return true;
  });
  return [...without, next];
}

export function removeCollaborator(
  existing: SharedCollaborator[],
  uid: string,
): SharedCollaborator[] {
  if (!uid) return existing;
  return existing.filter((c) => c.uid !== uid);
}

export function removeCollaboratorMatch(
  existing: SharedCollaborator[],
  match: { uid?: string | null; email?: string | null },
): SharedCollaborator[] {
  const uid = typeof match.uid === 'string' ? match.uid.trim() : '';
  const email = typeof match.email === 'string' ? match.email.trim().toLowerCase() : '';
  if (!uid && !email) return existing;
  return existing.filter((c) => {
    if (uid && c.uid === uid) return false;
    if (email && c.email === email) return false;
    return true;
  });
}

export function findCollaborator(
  existing: SharedCollaborator[],
  match: { uid?: string | null; email?: string | null },
): SharedCollaborator | undefined {
  const uid = typeof match.uid === 'string' ? match.uid.trim() : '';
  const email = typeof match.email === 'string' ? match.email.trim().toLowerCase() : '';
  if (uid) {
    const byUid = existing.find((c) => c.uid === uid);
    if (byUid) return byUid;
  }
  if (email) return existing.find((c) => c.email === email);
  return undefined;
}

/** Al registrarse, completa uid/nombre de las invitaciones pendientes de ese email. */
export function acceptPendingSharesForEmail(
  existing: SharedCollaborator[],
  params: { email: string; uid: string; name?: string | null },
): SharedCollaborator[] {
  const email = params.email.trim().toLowerCase();
  const uid = params.uid.trim();
  if (!email || !uid) return existing;
  const name = params.name?.trim();
  return existing.map((c) =>
    c.email === email && !c.uid
      ? {
          ...c,
          uid,
          name: name || c.name || email.split('@')[0],
        }
      : c,
  );
}

export function roleLabelEs(role: ShareRole): string {
  return role === 'edit' ? 'editar' : 'ver';
}
