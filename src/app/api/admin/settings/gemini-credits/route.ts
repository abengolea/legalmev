import { NextRequest, NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/api-auth';
import { getGeminiCreditStatus, setGeminiCreditBalance } from '@/lib/gemini-credit-ledger';
import { parseAlertThresholdUsd } from '@/lib/gemini-credit-balance';

/**
 * GET /api/admin/settings/gemini-credits
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requirePlatformAdmin(request);
    if (auth instanceof NextResponse) return auth;

    const status = await getGeminiCreditStatus();
    return NextResponse.json({ ok: true, status });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/admin/settings/gemini-credits
 * Actualiza el saldo informado (el de AI Studio) y/o el umbral de aviso.
 */
export async function PATCH(request: NextRequest) {
  try {
    const auth = await requirePlatformAdmin(request);
    if (auth instanceof NextResponse) return auth;

    const body = (await request.json()) as {
      balanceUsd?: unknown;
      alertThresholdUsd?: unknown;
    };

    const patch: { balanceUsd?: number; alertThresholdUsd?: number } = {};
    if (body.balanceUsd != null && body.balanceUsd !== '') {
      const n = typeof body.balanceUsd === 'number' ? body.balanceUsd : Number(body.balanceUsd);
      if (!Number.isFinite(n) || n < 0 || n > 50_000) {
        return NextResponse.json(
          { ok: false, error: 'El saldo debe ser un número entre 0 y 50000' },
          { status: 400 }
        );
      }
      patch.balanceUsd = n;
    }
    if (body.alertThresholdUsd != null && body.alertThresholdUsd !== '') {
      const n =
        typeof body.alertThresholdUsd === 'number'
          ? body.alertThresholdUsd
          : Number(body.alertThresholdUsd);
      if (!Number.isFinite(n)) {
        return NextResponse.json({ ok: false, error: 'Umbral inválido' }, { status: 400 });
      }
      patch.alertThresholdUsd = parseAlertThresholdUsd(n);
    }

    if (patch.balanceUsd == null && patch.alertThresholdUsd == null) {
      return NextResponse.json({ ok: false, error: 'Nada para actualizar' }, { status: 400 });
    }

    const status = await setGeminiCreditBalance(patch);
    return NextResponse.json({ ok: true, status });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error' },
      { status: 500 }
    );
  }
}
