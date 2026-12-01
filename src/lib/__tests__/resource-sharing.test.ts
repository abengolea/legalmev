import { describe, expect, it } from 'vitest';
import { buildResourceShareInviteRegisterEmailHtml } from '@/lib/email-templates';
import {
  acceptPendingSharesForEmail,
  findCollaborator,
  isPendingCollaborator,
  normalizeSharedWith,
  pendingShareEmailsFrom,
  removeCollaboratorMatch,
  shareIndexFields,
  sharedWithUidsFrom,
  upsertCollaborator,
  type SharedCollaborator,
} from '@/lib/resource-sharing';
import { shareRegisterUrl } from '@/lib/share-notification-email';

const now = '2026-12-01T10:00:00.000Z';

function collab(partial: Partial<SharedCollaborator> & Pick<SharedCollaborator, 'email'>): SharedCollaborator {
  return {
    uid: partial.uid ?? null,
    email: partial.email,
    name: partial.name ?? partial.email.split('@')[0],
    role: partial.role ?? 'view',
    sharedAt: partial.sharedAt ?? now,
    sharedBy: partial.sharedBy ?? 'owner-1',
  };
}

describe('normalizeSharedWith', () => {
  it('conserva invitados pendientes sin uid', () => {
    const list = normalizeSharedWith([
      { uid: null, email: 'nuevo@estudio.com', role: 'edit', sharedAt: now, sharedBy: 'o' },
      { uid: 'u1', email: 'ya@estudio.com', role: 'view', name: 'Ya', sharedAt: now, sharedBy: 'o' },
      { email: 'sin-rol@estudio.com' },
    ]);
    expect(list).toHaveLength(2);
    expect(list[0].uid).toBeNull();
    expect(list[0].email).toBe('nuevo@estudio.com');
    expect(list[0].role).toBe('edit');
    expect(list[1].uid).toBe('u1');
  });

  it('omite emails inválidos', () => {
    expect(normalizeSharedWith([{ uid: 'u1', email: 'nolegal', role: 'view' }])).toEqual([]);
  });
});

describe('índices de compartir', () => {
  it('separa uids registrados de emails pendientes', () => {
    const list = [
      collab({ uid: 'u1', email: 'a@estudio.com' }),
      collab({ uid: null, email: 'pendiente@estudio.com', role: 'edit' }),
    ];
    expect(sharedWithUidsFrom(list)).toEqual(['u1']);
    expect(pendingShareEmailsFrom(list)).toEqual(['pendiente@estudio.com']);
    expect(shareIndexFields(list).pendingShareEmails).toEqual(['pendiente@estudio.com']);
    expect(isPendingCollaborator(list[1])).toBe(true);
  });
});

describe('upsertCollaborator', () => {
  it('no pisa un pendiente al agregar otro pendiente', () => {
    const first = collab({ email: 'uno@estudio.com', role: 'view' });
    const second = collab({ email: 'dos@estudio.com', role: 'edit' });
    const next = upsertCollaborator(upsertCollaborator([], first), second);
    expect(next).toHaveLength(2);
    expect(next.map((c) => c.email).sort()).toEqual(['dos@estudio.com', 'uno@estudio.com']);
  });

  it('actualiza el mismo email pendiente', () => {
    const pending = collab({ email: 'nuevo@estudio.com', role: 'view' });
    const updated = collab({ email: 'nuevo@estudio.com', role: 'edit' });
    const next = upsertCollaborator([pending], updated);
    expect(next).toHaveLength(1);
    expect(next[0].role).toBe('edit');
  });
});

describe('removeCollaboratorMatch', () => {
  it('quita pendientes por email', () => {
    const list = [
      collab({ uid: 'u1', email: 'a@estudio.com' }),
      collab({ email: 'pendiente@estudio.com' }),
    ];
    const next = removeCollaboratorMatch(list, { email: 'pendiente@estudio.com' });
    expect(next).toHaveLength(1);
    expect(next[0].uid).toBe('u1');
  });
});

describe('acceptPendingSharesForEmail', () => {
  it('completa uid al registrarse y deja a los demás igual', () => {
    const list = [
      collab({ uid: 'u1', email: 'a@estudio.com' }),
      collab({ email: 'nuevo@estudio.com', role: 'edit', name: 'nuevo@estudio.com' }),
    ];
    const next = acceptPendingSharesForEmail(list, {
      email: 'nuevo@estudio.com',
      uid: 'u-nuevo',
      name: 'Ana Pérez',
    });
    expect(next[1].uid).toBe('u-nuevo');
    expect(next[1].name).toBe('Ana Pérez');
    expect(next[1].role).toBe('edit');
    expect(next[0].uid).toBe('u1');
    expect(shareIndexFields(next).pendingShareEmails).toEqual([]);
    expect(shareIndexFields(next).sharedWithUids).toEqual(['u1', 'u-nuevo']);
  });
});

describe('findCollaborator', () => {
  it('encuentra por email si todavía no hay uid', () => {
    const list = [collab({ email: 'pendiente@estudio.com', role: 'view' })];
    expect(findCollaborator(list, { email: 'pendiente@estudio.com' })?.role).toBe('view');
    expect(findCollaborator(list, { uid: 'no-existe' })).toBeUndefined();
  });
});

describe('invitación a no registrados', () => {
  it('arma el link de registro con email y tipo de recurso', () => {
    const url = shareRegisterUrl('nuevo@estudio.com', 'control-prueba');
    expect(url).toContain('/register?');
    expect(url).toContain('email=nuevo%40estudio.com');
    expect(url).toContain('invite=share');
    expect(url).toContain('kind=control-prueba');
  });

  it('el mail nombra a quien compartió y pide crear cuenta', () => {
    const html = buildResourceShareInviteRegisterEmailHtml({
      sharerName: 'María López',
      resourceLabel: 'control de prueba',
      resourceTitle: 'Pérez c/ García',
      role: 'edit',
      registerUrl: 'https://www.legalmev.com.ar/register?email=nuevo%40estudio.com&invite=share',
    });
    expect(html).toContain('María López');
    expect(html).toContain('control de prueba');
    expect(html).toContain('Pérez c/ García');
    expect(html).toContain('Crear mi cuenta gratis');
    expect(html).toContain('Todavía no tenés cuenta');
  });
});
