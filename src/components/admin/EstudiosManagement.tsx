'use client';

import { useCallback, useEffect, useState } from 'react';
import { Briefcase, FileSearch, Gavel, Loader2, Minus, Plus, Trash2, UserMinus, UserPlus } from 'lucide-react';
import { auth } from '@/lib/firebase';
import { safeResJson } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { Estudio, EstudioQuota } from '@/lib/estudio-types';
import { ESTUDIO_QUOTA_MAX, ESTUDIO_QUOTA_MIN, isEstudioMemberRegistered } from '@/lib/estudio-types';
import { parseEmailList } from '@/lib/user-invite-email.constants';

type QuotaDraft = {
  control: string;
  audiencia: string;
};

async function adminToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('No autenticado');
  return user.getIdToken();
}

function quotaLabel(quota: EstudioQuota | null, unit: string): string {
  if (!quota || quota.limit <= 0) return `Sin cupo de ${unit}`;
  const remaining = Math.max(0, quota.limit - quota.used);
  return `${quota.used}/${quota.limit} ${unit} · quedan ${remaining}`;
}

function clampQuotaInput(raw: string): string {
  if (raw.trim() === '') return '';
  const n = Math.trunc(Number(raw));
  if (!Number.isFinite(n) || n < 0) return '';
  return String(Math.min(ESTUDIO_QUOTA_MAX, n));
}

function parseQuotaField(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const n = Math.trunc(Number(t));
  if (!Number.isInteger(n) || n < 0) return null;
  return n;
}

export function EstudiosManagement() {
  const { toast } = useToast();
  const [estudios, setEstudios] = useState<Estudio[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newControl, setNewControl] = useState('');
  const [newAudiencia, setNewAudiencia] = useState('');
  const [memberDraft, setMemberDraft] = useState<Record<string, string>>({});
  const [quotaDraft, setQuotaDraft] = useState<Record<string, QuotaDraft>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const fetchEstudios = useCallback(async () => {
    try {
      const token = await adminToken();
      const res = await fetch('/api/admin/estudios', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await safeResJson<{ ok?: boolean; estudios?: Estudio[]; error?: string }>(res);
      if (json.ok && json.estudios) {
        setEstudios(json.estudios);
        setQuotaDraft((prev) => {
          const next = { ...prev };
          for (const e of json.estudios ?? []) {
            if (!next[e.id]) {
              next[e.id] = {
                control: e.controlPruebaQuota?.limit ? String(e.controlPruebaQuota.limit) : '',
                audiencia: e.audienciaQuota?.limit ? String(e.audienciaQuota.limit) : '',
              };
            }
          }
          return next;
        });
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void fetchEstudios();
  }, [fetchEstudios]);

  const applyEstudio = (estudio: Estudio) => {
    setEstudios((list) => {
      const idx = list.findIndex((e) => e.id === estudio.id);
      if (idx < 0) return [estudio, ...list];
      const next = [...list];
      next[idx] = estudio;
      return next;
    });
    setQuotaDraft((s) => ({
      ...s,
      [estudio.id]: {
        control: estudio.controlPruebaQuota?.limit ? String(estudio.controlPruebaQuota.limit) : '',
        audiencia: estudio.audienciaQuota?.limit ? String(estudio.audienciaQuota.limit) : '',
      },
    }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    try {
      const token = await adminToken();
      const res = await fetch('/api/admin/estudios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: newName.trim(),
          controlPruebaLimit: parseQuotaField(newControl),
          audienciaLimit: parseQuotaField(newAudiencia),
        }),
      });
      const json = await safeResJson<{ ok?: boolean; estudio?: Estudio; error?: string }>(res);
      if (json.ok && json.estudio) {
        toast({ title: 'Estudio creado', description: `"${json.estudio.name}" ya puede recibir usuarios.` });
        setNewName('');
        setNewControl('');
        setNewAudiencia('');
        applyEstudio(json.estudio);
      } else {
        toast({ variant: 'destructive', title: 'Error', description: json.error ?? 'No se pudo crear.' });
      }
    } catch {
      toast({ variant: 'destructive', title: 'Error', description: 'No se pudo crear el estudio.' });
    } finally {
      setCreating(false);
    }
  };

  const handleAddMember = async (estudioId: string) => {
    const parsed = parseEmailList(memberDraft[estudioId] ?? '');
    if (parsed.emails.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Indicá al menos un email',
        description: parsed.invalid.length ? `No válido: ${parsed.invalid.join(', ')}` : undefined,
      });
      return;
    }
    setBusyId(estudioId);
    try {
      const token = await adminToken();
      const res = await fetch(`/api/admin/estudios/${estudioId}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ emails: parsed.emails }),
      });
      const json = await safeResJson<{
        ok?: boolean;
        message?: string;
        error?: string;
        estudio?: Estudio;
        skipped?: { email: string; reason: string }[];
      }>(res);
      if (json.ok && json.estudio) {
        const skippedNote = json.skipped?.length
          ? ` No se sumaron: ${json.skipped.map((s) => s.email).join(', ')}.`
          : '';
        toast({ title: 'Integrantes cargados', description: `${json.message ?? ''}${skippedNote}`.trim() });
        setMemberDraft((s) => ({ ...s, [estudioId]: '' }));
        applyEstudio(json.estudio);
      } else {
        toast({ variant: 'destructive', title: 'No se pudo agregar', description: json.error ?? 'Error' });
      }
    } catch {
      toast({ variant: 'destructive', title: 'Error', description: 'No se pudo agregar el usuario.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveMember = async (estudioId: string, uid: string | null, email: string) => {
    if (!confirm(`¿Quitar a ${email} de este estudio?`)) return;
    setBusyId(estudioId);
    try {
      const token = await adminToken();
      const res = await fetch(`/api/admin/estudios/${estudioId}/members`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ uid: uid || undefined, email }),
      });
      const json = await safeResJson<{ ok?: boolean; message?: string; error?: string; estudio?: Estudio }>(res);
      if (json.ok && json.estudio) {
        toast({ title: 'Usuario quitado', description: json.message });
        applyEstudio(json.estudio);
      } else {
        toast({ variant: 'destructive', title: 'Error', description: json.error ?? 'No se pudo quitar.' });
      }
    } catch {
      toast({ variant: 'destructive', title: 'Error', description: 'No se pudo quitar el usuario.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveQuotas = async (estudio: Estudio, resetUsed = false) => {
    const draft = quotaDraft[estudio.id] ?? {
      control: estudio.controlPruebaQuota?.limit ? String(estudio.controlPruebaQuota.limit) : '',
      audiencia: estudio.audienciaQuota?.limit ? String(estudio.audienciaQuota.limit) : '',
    };
    setBusyId(estudio.id);
    try {
      const token = await adminToken();
      const res = await fetch(`/api/admin/estudios/${estudio.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          controlPruebaLimit: parseQuotaField(draft.control),
          audienciaLimit: parseQuotaField(draft.audiencia),
          resetControlPruebaUsed: resetUsed,
          resetAudienciaUsed: resetUsed,
        }),
      });
      const json = await safeResJson<{ ok?: boolean; error?: string; estudio?: Estudio }>(res);
      if (json.ok && json.estudio) {
        toast({
          title: resetUsed ? 'Cupos renovados' : 'Cupos actualizados',
          description: 'Los integrantes del estudio comparten estas cantidades.',
        });
        applyEstudio(json.estudio);
      } else {
        toast({ variant: 'destructive', title: 'Error', description: json.error ?? 'No se pudo guardar.' });
      }
    } catch {
      toast({ variant: 'destructive', title: 'Error', description: 'No se pudieron guardar los cupos.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (estudio: Estudio) => {
    if (!confirm(`¿Eliminar el estudio "${estudio.name}"? Los usuarios dejan de compartir el cupo.`)) return;
    setBusyId(estudio.id);
    try {
      const token = await adminToken();
      const res = await fetch(`/api/admin/estudios/${estudio.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await safeResJson<{ ok?: boolean; error?: string }>(res);
      if (json.ok) {
        toast({ title: 'Estudio eliminado' });
        setEstudios((list) => list.filter((e) => e.id !== estudio.id));
      } else {
        toast({ variant: 'destructive', title: 'Error', description: json.error ?? 'No se pudo eliminar.' });
      }
    } catch {
      toast({ variant: 'destructive', title: 'Error', description: 'No se pudo eliminar.' });
    } finally {
      setBusyId(null);
    }
  };

  const nudgeQuota = (estudioId: string, field: 'control' | 'audiencia', delta: number) => {
    setQuotaDraft((s) => {
      const current = s[estudioId] ?? { control: '', audiencia: '' };
      const raw = current[field];
      const n = raw.trim() === '' ? 0 : Math.trunc(Number(raw));
      const next = Math.min(ESTUDIO_QUOTA_MAX, Math.max(0, (Number.isFinite(n) ? n : 0) + delta));
      return { ...s, [estudioId]: { ...current, [field]: next === 0 ? '' : String(next) } };
    });
  };

  if (loading) {
    return <p className="text-muted-foreground">Cargando estudios...</p>;
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Briefcase className="h-5 w-5 text-primary" />
            Nuevo estudio
          </CardTitle>
          <CardDescription>
            Creá el estudio, asignale cantidades de Control de prueba y/o Copiloto de audiencias,
            y cargá los emails del estudio. Pueden no tener cuenta todavía: el cupo compartido
            lo usan cuando se registren.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
            <div className="sm:col-span-2">
              <Label htmlFor="estudio-name">Nombre del estudio</Label>
              <Input
                id="estudio-name"
                className="mt-1"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Estudio Pérez & Asociados"
              />
            </div>
            <div>
              <Label htmlFor="estudio-cp">Control de prueba</Label>
              <Input
                id="estudio-cp"
                className="mt-1"
                type="number"
                min={0}
                max={ESTUDIO_QUOTA_MAX}
                value={newControl}
                onChange={(e) => setNewControl(clampQuotaInput(e.target.value))}
                placeholder="0 = no asignar"
              />
            </div>
            <div>
              <Label htmlFor="estudio-aud">Audiencias</Label>
              <Input
                id="estudio-aud"
                className="mt-1"
                type="number"
                min={0}
                max={ESTUDIO_QUOTA_MAX}
                value={newAudiencia}
                onChange={(e) => setNewAudiencia(clampQuotaInput(e.target.value))}
                placeholder="0 = no asignar"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <Button type="submit" disabled={creating || !newName.trim()}>
                {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                Crear estudio
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {estudios.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no hay estudios. Creá el primero arriba.</p>
      ) : (
        estudios.map((estudio) => {
          const draft = quotaDraft[estudio.id] ?? {
            control: estudio.controlPruebaQuota?.limit ? String(estudio.controlPruebaQuota.limit) : '',
            audiencia: estudio.audienciaQuota?.limit ? String(estudio.audienciaQuota.limit) : '',
          };
          const busy = busyId === estudio.id;
          return (
            <Card key={estudio.id}>
              <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <CardTitle className="text-lg">{estudio.name}</CardTitle>
                  <CardDescription className="mt-1 flex flex-wrap gap-2">
                    <Badge variant="secondary">{estudio.members.length} usuario{estudio.members.length === 1 ? '' : 's'}</Badge>
                    <span className="inline-flex items-center gap-1 text-xs">
                      <FileSearch className="h-3.5 w-3.5" />
                      {quotaLabel(estudio.controlPruebaQuota, 'controles')}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs">
                      <Gavel className="h-3.5 w-3.5" />
                      {quotaLabel(estudio.audienciaQuota, 'audiencias')}
                    </span>
                  </CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  disabled={busy}
                  onClick={() => handleDelete(estudio)}
                >
                  <Trash2 className="mr-1 h-4 w-4" />
                  Eliminar
                </Button>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid gap-4 sm:grid-cols-2">
                  <QuotaEditor
                    id={`${estudio.id}-cp`}
                    label="Control de prueba (compartido)"
                    value={draft.control}
                    disabled={busy}
                    onChange={(v) =>
                      setQuotaDraft((s) => ({ ...s, [estudio.id]: { ...draft, control: v } }))
                    }
                    onNudge={(d) => nudgeQuota(estudio.id, 'control', d)}
                    used={estudio.controlPruebaQuota?.used ?? 0}
                  />
                  <QuotaEditor
                    id={`${estudio.id}-aud`}
                    label="Audiencias (compartidas)"
                    value={draft.audiencia}
                    disabled={busy}
                    onChange={(v) =>
                      setQuotaDraft((s) => ({ ...s, [estudio.id]: { ...draft, audiencia: v } }))
                    }
                    onNudge={(d) => nudgeQuota(estudio.id, 'audiencia', d)}
                    used={estudio.audienciaQuota?.used ?? 0}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={busy} onClick={() => handleSaveQuotas(estudio)}>
                    Guardar cantidades
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => handleSaveQuotas(estudio, true)}
                  >
                    Guardar y reiniciar uso
                  </Button>
                </div>

                <div>
                  <Label className="text-sm font-medium">Usuarios del estudio</Label>
                  <p className="mb-3 text-xs text-muted-foreground">
                    Cargá emails aunque todavía no tengan cuenta. El cupo compartido lo usan cuando se registren.
                  </p>
                  <form
                    className="mb-3 flex flex-col gap-2 sm:flex-row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleAddMember(estudio.id);
                    }}
                  >
                    <Input
                      placeholder="email@estudio.com, otro@estudio.com"
                      value={memberDraft[estudio.id] ?? ''}
                      onChange={(e) => setMemberDraft((s) => ({ ...s, [estudio.id]: e.target.value }))}
                      disabled={busy}
                    />
                    <Button type="submit" disabled={busy} className="shrink-0">
                      {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}
                      Agregar
                    </Button>
                  </form>
                  {estudio.members.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Todavía no hay integrantes.</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Nombre</TableHead>
                          <TableHead>Email</TableHead>
                          <TableHead>Estado</TableHead>
                          <TableHead>Alta</TableHead>
                          <TableHead className="text-right"> </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {estudio.members.map((m) => (
                          <TableRow key={m.uid || m.email}>
                            <TableCell className="font-medium">{m.name || '—'}</TableCell>
                            <TableCell>{m.email}</TableCell>
                            <TableCell>
                              {isEstudioMemberRegistered(m) ? (
                                <Badge variant="secondary">Registrado</Badge>
                              ) : (
                                <Badge variant="outline">Pendiente de registro</Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {m.addedAt ? new Date(m.addedAt).toLocaleDateString('es-AR') : '—'}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                disabled={busy}
                                onClick={() => handleRemoveMember(estudio.id, m.uid, m.email)}
                              >
                                <UserMinus className="mr-1 h-4 w-4" />
                                Quitar
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}

function QuotaEditor({
  id,
  label,
  value,
  used,
  disabled,
  onChange,
  onNudge,
}: {
  id: string;
  label: string;
  value: string;
  used: number;
  disabled?: boolean;
  onChange: (value: string) => void;
  onNudge: (delta: number) => void;
}) {
  const n = value.trim() === '' ? 0 : Number(value);
  return (
    <div className="rounded-lg border bg-muted/30 p-3">
      <Label htmlFor={id} className="text-sm">
        {label}
      </Label>
      <p className="mb-2 text-xs text-muted-foreground">
        Vacío o 0 = este producto no se comparte. Usados: {used}.
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          disabled={disabled || n <= 0}
          onClick={() => onNudge(-1)}
          aria-label="Restar"
        >
          <Minus className="h-4 w-4" />
        </Button>
        <Input
          id={id}
          type="number"
          min={0}
          max={ESTUDIO_QUOTA_MAX}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(clampQuotaInput(e.target.value))}
          className="w-24 text-center font-semibold [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          disabled={disabled || n >= ESTUDIO_QUOTA_MAX}
          onClick={() => onNudge(1)}
          aria-label="Sumar"
        >
          <Plus className="h-4 w-4" />
        </Button>
        {n > 0 && n < ESTUDIO_QUOTA_MIN ? (
          <span className="text-xs text-destructive">Mínimo {ESTUDIO_QUOTA_MIN}</span>
        ) : null}
      </div>
    </div>
  );
}
