export const DEFAULT_GEMINI_CREDIT_ALERT_USD = 2;
export const GEMINI_CREDITS_DOC = 'settings/geminiCredits';

export type GeminiCreditAlertKind = 'low' | 'depleted';

export type GeminiCreditSnapshot = {
  /** Saldo informado al actualizar (USD en AI Studio). */
  balanceUsd?: number;
  spentSinceSetUsd?: number;
  alertThresholdUsd?: number;
  balanceSetAt?: string;
  lastSpendAt?: string;
  lowBalanceNotifiedAt?: string | null;
  depletedNotifiedAt?: string | null;
  depletedAt?: string | null;
};

export type GeminiCreditStatus = {
  configured: boolean;
  balanceUsd: number;
  spentSinceSetUsd: number;
  remainingUsd: number;
  alertThresholdUsd: number;
  lowBalance: boolean;
  depleted: boolean;
  lowBalanceNotifiedAt?: string;
  depletedNotifiedAt?: string;
  balanceSetAt?: string;
  lastSpendAt?: string;
};

function asFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function roundUsd(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10_000) / 10_000;
}

export function remainingGeminiCredits(balanceUsd: number, spentSinceSetUsd: number): number {
  return roundUsd(asFiniteNumber(balanceUsd) - asFiniteNumber(spentSinceSetUsd));
}

export function parseAlertThresholdUsd(value: unknown): number {
  const n = asFiniteNumber(value, DEFAULT_GEMINI_CREDIT_ALERT_USD);
  if (n < 0.5) return 0.5;
  if (n > 100) return 100;
  return roundUsd(n);
}

export function statusFromGeminiCreditSnapshot(
  snap: GeminiCreditSnapshot | undefined
): GeminiCreditStatus {
  const configured = typeof snap?.balanceUsd === 'number' && Number.isFinite(snap.balanceUsd);
  const balanceUsd = configured ? roundUsd(snap!.balanceUsd as number) : 0;
  const spentSinceSetUsd = roundUsd(asFiniteNumber(snap?.spentSinceSetUsd));
  const remainingRaw = remainingGeminiCredits(balanceUsd, spentSinceSetUsd);
  const alertThresholdUsd = parseAlertThresholdUsd(snap?.alertThresholdUsd);
  const depleted = snap?.depletedAt != null || (configured && remainingRaw <= 0);
  const remainingUsd = depleted ? 0 : Math.max(0, remainingRaw);

  return {
    configured,
    balanceUsd,
    spentSinceSetUsd,
    remainingUsd,
    alertThresholdUsd,
    lowBalance: configured && remainingUsd <= alertThresholdUsd,
    depleted,
    lowBalanceNotifiedAt: snap?.lowBalanceNotifiedAt ?? undefined,
    depletedNotifiedAt: snap?.depletedNotifiedAt ?? undefined,
    balanceSetAt: snap?.balanceSetAt,
    lastSpendAt: snap?.lastSpendAt,
  };
}

export function shouldSendLowBalanceAlert(status: GeminiCreditStatus): boolean {
  if (!status.configured || status.depleted) return false;
  if (!status.lowBalance) return false;
  return !status.lowBalanceNotifiedAt;
}

export function shouldSendDepletedAlert(status: Pick<GeminiCreditStatus, 'depletedNotifiedAt'>): boolean {
  return !status.depletedNotifiedAt;
}

export function applyGeminiSpend(
  snap: GeminiCreditSnapshot,
  costUsd: number
): GeminiCreditSnapshot {
  const add = Math.max(0, roundUsd(asFiniteNumber(costUsd)));
  return {
    ...snap,
    spentSinceSetUsd: roundUsd(asFiniteNumber(snap.spentSinceSetUsd) + add),
  };
}

export function applyGeminiBalanceSet(
  snap: GeminiCreditSnapshot,
  balanceUsd: number,
  atIso: string
): GeminiCreditSnapshot {
  const nextBalance = roundUsd(Math.max(0, asFiniteNumber(balanceUsd)));
  const threshold = parseAlertThresholdUsd(snap.alertThresholdUsd);
  const remaining = remainingGeminiCredits(nextBalance, 0);
  return {
    ...snap,
    balanceUsd: nextBalance,
    spentSinceSetUsd: 0,
    balanceSetAt: atIso,
    depletedAt: remaining <= 0 ? atIso : null,
    lowBalanceNotifiedAt: remaining <= threshold ? snap.lowBalanceNotifiedAt ?? null : null,
    depletedNotifiedAt: remaining <= 0 ? snap.depletedNotifiedAt ?? null : null,
  };
}
