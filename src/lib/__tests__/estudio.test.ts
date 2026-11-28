import { describe, expect, it } from 'vitest';
import {
  buildEstudioQuota,
  estudioHasSharedPool,
  formatEstudioQuotaExhaustedError,
  isEstudioMemberRegistered,
  isMemberOfEstudio,
  parseEstudioQuota,
  parseEstudioQuotaLimit,
  remainingFromQuota,
  resolveEstudioPool,
  serializeEstudio,
} from '@/lib/estudio-types';

describe('parseEstudioQuotaLimit', () => {
  it('omite si no viene', () => {
    expect(parseEstudioQuotaLimit(undefined)).toBeUndefined();
  });

  it('trata 0 y null como sin cupo', () => {
    expect(parseEstudioQuotaLimit(null)).toBeNull();
    expect(parseEstudioQuotaLimit(0)).toBeNull();
    expect(parseEstudioQuotaLimit('')).toBeNull();
  });

  it('acepta enteros positivos', () => {
    expect(parseEstudioQuotaLimit(10)).toBe(10);
    expect(parseEstudioQuotaLimit('25')).toBe(25);
  });

  it('rechaza valores inválidos', () => {
    expect(parseEstudioQuotaLimit(-1)).toBeUndefined();
    expect(parseEstudioQuotaLimit(1.5)).toBeUndefined();
    expect(parseEstudioQuotaLimit(1000)).toBeUndefined();
  });
});

describe('estudio shared pool', () => {
  const estudio = serializeEstudio('est-1', {
    name: 'Pérez & Asoc.',
    members: [{ uid: 'u1', email: 'a@estudio.com', name: 'Ana', addedAt: '2026-01-01' }],
    memberUids: ['u1'],
    controlPruebaQuota: { limit: 20, used: 7, grantedAt: '2026-01-01' },
    audienciaQuota: { limit: 5, used: 5, grantedAt: '2026-01-01' },
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    createdBy: 'admin',
  });

  it('expone remaining compartido de control de prueba', () => {
    expect(estudioHasSharedPool(estudio, 'controlPrueba')).toBe(true);
    expect(resolveEstudioPool(estudio, 'controlPrueba')).toEqual({
      remaining: 13,
      limit: 20,
      used: 7,
      estudioId: 'est-1',
      estudioName: 'Pérez & Asoc.',
    });
  });

  it('marca audiencias agotadas sin caer a personal', () => {
    const pool = resolveEstudioPool(estudio, 'audiencia');
    expect(pool?.remaining).toBe(0);
    expect(formatEstudioQuotaExhaustedError('audiencia', {
      limit: pool!.limit,
      estudioName: pool!.estudioName,
    })).toMatch(/Pérez & Asoc/);
  });

  it('no arma pool si el producto no fue asignado', () => {
    const sinCp = { ...estudio, controlPruebaQuota: null };
    expect(estudioHasSharedPool(sinCp, 'controlPrueba')).toBe(false);
    expect(resolveEstudioPool(sinCp, 'controlPrueba')).toBeNull();
  });

  it('solo reconoce miembros cargados', () => {
    expect(isMemberOfEstudio(estudio, 'u1')).toBe(true);
    expect(isMemberOfEstudio(estudio, 'u2')).toBe(false);
  });

  it('acepta integrantes pendientes sin cuenta', () => {
    const conPendiente = serializeEstudio('est-2', {
      name: 'López',
      members: [
        { uid: null, email: 'nuevo@estudio.com', name: 'nuevo@estudio.com', addedAt: '2026-01-02' },
        { uid: 'u9', email: 'ya@estudio.com', name: 'Ya', addedAt: '2026-01-02' },
      ],
    });
    expect(conPendiente.members).toHaveLength(2);
    expect(isEstudioMemberRegistered(conPendiente.members[0])).toBe(false);
    expect(isEstudioMemberRegistered(conPendiente.members[1])).toBe(true);
    expect(isMemberOfEstudio(conPendiente, '')).toBe(false);
    expect(conPendiente.memberEmails).toEqual(['nuevo@estudio.com', 'ya@estudio.com']);
  });
});

describe('buildEstudioQuota', () => {
  it('al crear arranca used en 0', () => {
    const q = buildEstudioQuota(12, 'admin');
    expect(q.limit).toBe(12);
    expect(q.used).toBe(0);
    expect(remainingFromQuota(q)).toBe(12);
  });

  it('al subir el límite conserva el uso', () => {
    const existing = parseEstudioQuota({ limit: 10, used: 4, grantedAt: '2026-01-01', grantedBy: 'admin' });
    const next = buildEstudioQuota(30, 'admin-2', existing);
    expect(next?.used).toBe(4);
    expect(next?.limit).toBe(30);
    expect(next?.grantedBy).toBe('admin');
  });

  it('puede reiniciar el uso', () => {
    const existing = parseEstudioQuota({ limit: 10, used: 9, grantedAt: '2026-01-01' });
    const next = buildEstudioQuota(10, 'admin', existing, true);
    expect(next.used).toBe(0);
    expect(next.grantedBy).toBe('admin');
  });
});
