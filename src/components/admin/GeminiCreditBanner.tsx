'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { auth } from '@/lib/firebase';
import { safeResJson } from '@/lib/utils';
import { formatUsdCost } from '@/lib/gemini-token-pricing';
import type { GeminiCreditStatus } from '@/lib/gemini-credit-balance';
import { AlertTriangle } from 'lucide-react';

export function GeminiCreditBanner() {
  const [status, setStatus] = useState<GeminiCreditStatus | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const user = auth.currentUser;
      if (!user) return;
      const token = await user.getIdToken();
      const res = await fetch('/api/admin/settings/gemini-credits', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await safeResJson<{ ok?: boolean; status?: GeminiCreditStatus }>(res);
      if (json.ok && json.status) setStatus(json.status);
    } catch {
      /* silencioso */
    }
  }, []);

  useEffect(() => {
    const unsub = auth.onAuthStateChanged((user) => {
      if (user) void fetchStatus();
    });
    return () => unsub();
  }, [fetchStatus]);

  if (!status || (!status.depleted && !status.lowBalance)) return null;

  const depleted = status.depleted;
  return (
    <div
      className={
        depleted
          ? 'rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm'
          : 'rounded-lg border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm'
      }
    >
      <p className={`font-semibold flex items-center gap-2 ${depleted ? 'text-destructive' : 'text-amber-900'}`}>
        <AlertTriangle className="h-4 w-4 shrink-0" />
        {depleted
          ? 'Créditos de Gemini agotados'
          : `Quedan ${formatUsdCost(status.remainingUsd)} de Gemini`}
      </p>
      <p className={`mt-1 ${depleted ? 'text-destructive/90' : 'text-amber-950/80'}`}>
        {depleted
          ? 'El copiloto y Control de prueba no van a analizar hasta que recargues en AI Studio.'
          : `Aviso configurado a ${formatUsdCost(status.alertThresholdUsd)}. Recargá antes de que se corte el servicio.`}{' '}
        <Link href="/admin?tab=config&configTab=ia" className="font-medium underline underline-offset-2">
          Actualizar saldo
        </Link>
      </p>
    </div>
  );
}
