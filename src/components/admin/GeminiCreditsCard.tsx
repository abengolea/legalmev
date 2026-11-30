'use client';

import { useCallback, useEffect, useState } from 'react';
import { auth } from '@/lib/firebase';
import { safeResJson } from '@/lib/utils';
import { formatUsdCost } from '@/lib/gemini-token-pricing';
import type { GeminiCreditStatus } from '@/lib/gemini-credit-balance';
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
import { useToast } from '@/hooks/use-toast';
import { Coins, ExternalLink, Loader2 } from 'lucide-react';

export function GeminiCreditsCard() {
  const { toast } = useToast();
  const [status, setStatus] = useState<GeminiCreditStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [balanceInput, setBalanceInput] = useState('');
  const [thresholdInput, setThresholdInput] = useState('2');

  const fetchStatus = useCallback(async () => {
    try {
      const user = auth.currentUser;
      if (!user) return;
      const token = await user.getIdToken();
      const res = await fetch('/api/admin/settings/gemini-credits', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await safeResJson<{ ok?: boolean; status?: GeminiCreditStatus; error?: string }>(
        res
      );
      if (json.ok && json.status) {
        setStatus(json.status);
        setThresholdInput(String(json.status.alertThresholdUsd));
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = auth.onAuthStateChanged((user) => {
      if (user) void fetchStatus();
    });
    return () => unsub();
  }, [fetchStatus]);

  const save = async (patch: { balanceUsd?: number; alertThresholdUsd?: number }) => {
    setSaving(true);
    try {
      const user = auth.currentUser;
      if (!user) throw new Error('No autenticado');
      const token = await user.getIdToken();
      const res = await fetch('/api/admin/settings/gemini-credits', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(patch),
      });
      const json = await safeResJson<{ ok?: boolean; status?: GeminiCreditStatus; error?: string }>(
        res
      );
      if (!json.ok || !json.status) {
        throw new Error(json.error || 'No se pudo guardar');
      }
      setStatus(json.status);
      setThresholdInput(String(json.status.alertThresholdUsd));
      if (patch.balanceUsd != null) setBalanceInput('');
      toast({ title: 'Guardado', description: 'Saldo de Gemini actualizado.' });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err instanceof Error ? err.message : 'No se pudo guardar',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSetBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(balanceInput.replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) {
      toast({ variant: 'destructive', title: 'Ingresá un saldo válido en USD' });
      return;
    }
    await save({ balanceUsd: n });
  };

  const handleSetThreshold = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(thresholdInput.replace(',', '.'));
    if (!Number.isFinite(n) || n < 0.5) {
      toast({ variant: 'destructive', title: 'El aviso mínimo es US$ 0,50' });
      return;
    }
    await save({ alertThresholdUsd: n });
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Cargando créditos Gemini…
        </CardContent>
      </Card>
    );
  }

  const remaining = status?.remainingUsd ?? 0;
  const tone = status?.depleted
    ? 'border-destructive/40 bg-destructive/5'
    : status?.lowBalance
      ? 'border-amber-500/40 bg-amber-50'
      : 'border-emerald-500/30 bg-emerald-50/60';

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Coins className="h-5 w-5" />
          Créditos Gemini
        </CardTitle>
        <CardDescription>
          Google no publica el saldo restante por API. Después de recargar en AI Studio, cargá acá
          el saldo actual. LegalMev descuenta el consumo estimado y te avisa por email cuando
          falten {formatUsdCost(status?.alertThresholdUsd ?? 2)}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className={`rounded-lg border p-4 ${tone}`}>
          <p className="text-sm text-muted-foreground">Saldo estimado</p>
          <p className="text-3xl font-bold tabular-nums mt-1">
            {status?.configured ? formatUsdCost(remaining) : 'Sin configurar'}
          </p>
          {status?.configured && (
            <p className="text-xs text-muted-foreground mt-1">
              Informado {formatUsdCost(status.balanceUsd)} · consumido desde entonces{' '}
              {formatUsdCost(status.spentSinceSetUsd)}
            </p>
          )}
          {status?.depleted && (
            <p className="text-sm text-destructive mt-2">
              Gemini rechazó una llamada: créditos agotados. Recargá y actualizá el saldo.
            </p>
          )}
        </div>

        <form onSubmit={handleSetBalance} className="flex flex-wrap gap-3 items-end">
          <div className="min-w-0 flex-1 sm:min-w-[12rem]">
            <Label htmlFor="gemini-balance">Saldo actual en AI Studio (USD)</Label>
            <Input
              id="gemini-balance"
              type="number"
              min={0}
              step="0.01"
              value={balanceInput}
              onChange={(e) => setBalanceInput(e.target.value)}
              placeholder="ej. 10"
            />
          </div>
          <Button type="submit" disabled={saving || !balanceInput.trim()}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Actualizar saldo'}
          </Button>
        </form>

        <form onSubmit={handleSetThreshold} className="flex flex-wrap gap-3 items-end">
          <div className="min-w-0 flex-1 sm:min-w-[12rem]">
            <Label htmlFor="gemini-threshold">Avisarme cuando falten (USD)</Label>
            <Input
              id="gemini-threshold"
              type="number"
              min={0.5}
              step="0.5"
              value={thresholdInput}
              onChange={(e) => setThresholdInput(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline" disabled={saving}>
            Guardar umbral
          </Button>
        </form>

        <p className="text-xs text-muted-foreground">
          El aviso llega a los emails de superadmin (PLATFORM_ADMIN_EMAILS). Recargá en{' '}
          <a
            href="https://aistudio.google.com/"
            target="_blank"
            rel="noreferrer"
            className="text-primary inline-flex items-center gap-1 underline-offset-2 hover:underline"
          >
            AI Studio
            <ExternalLink className="h-3 w-3" />
          </a>
          . Ahí también podés activar auto-reload.
        </p>
      </CardContent>
    </Card>
  );
}
