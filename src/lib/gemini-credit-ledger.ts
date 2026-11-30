import { getAdminDb } from '@/lib/firebase-admin';
import type { AiTokenUsage } from '@/lib/ai-token-usage';
import { estimateGeminiUsdCost, formatUsdCost } from '@/lib/gemini-token-pricing';
import { getPlatformAdminEmails } from '@/lib/platform-admin';
import { canSendEmail, getFromAddress, resend } from '@/lib/resend';
import { buildGeminiCreditAlertEmailHtml } from '@/lib/email-templates';
import {
  applyGeminiBalanceSet,
  applyGeminiSpend,
  GEMINI_CREDITS_DOC,
  parseAlertThresholdUsd,
  shouldSendDepletedAlert,
  shouldSendLowBalanceAlert,
  statusFromGeminiCreditSnapshot,
  type GeminiCreditAlertKind,
  type GeminiCreditSnapshot,
  type GeminiCreditStatus,
} from '@/lib/gemini-credit-balance';

function nowIso(): string {
  return new Date().toISOString();
}

function adminIaUrl(): string {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.legalmev.com.ar').replace(/\/$/, '');
  return `${base}/admin?tab=config&configTab=ia`;
}

function asSnapshot(data: Record<string, unknown> | undefined): GeminiCreditSnapshot {
  if (!data) return {};
  return {
    balanceUsd: typeof data.balanceUsd === 'number' ? data.balanceUsd : undefined,
    spentSinceSetUsd: typeof data.spentSinceSetUsd === 'number' ? data.spentSinceSetUsd : undefined,
    alertThresholdUsd:
      typeof data.alertThresholdUsd === 'number' ? data.alertThresholdUsd : undefined,
    balanceSetAt: typeof data.balanceSetAt === 'string' ? data.balanceSetAt : undefined,
    lastSpendAt: typeof data.lastSpendAt === 'string' ? data.lastSpendAt : undefined,
    lowBalanceNotifiedAt:
      typeof data.lowBalanceNotifiedAt === 'string' ? data.lowBalanceNotifiedAt : null,
    depletedNotifiedAt:
      typeof data.depletedNotifiedAt === 'string' ? data.depletedNotifiedAt : null,
    depletedAt: typeof data.depletedAt === 'string' ? data.depletedAt : null,
  };
}

async function sendGeminiCreditAlertEmail(
  kind: GeminiCreditAlertKind,
  status: GeminiCreditStatus
): Promise<void> {
  if (!canSendEmail() || !resend) {
    console.warn('[gemini-credits] Resend no configurado; no se envió el aviso de saldo');
    return;
  }
  const recipients = [...getPlatformAdminEmails()].filter(Boolean);
  if (recipients.length === 0) return;

  const remainingLabel = formatUsdCost(Math.max(0, status.remainingUsd));
  const thresholdLabel = formatUsdCost(status.alertThresholdUsd);
  const subject =
    kind === 'depleted'
      ? 'LegalMev: se agotaron los créditos de Gemini'
      : `LegalMev: quedan ${remainingLabel} de créditos Gemini`;

  const html = buildGeminiCreditAlertEmailHtml({
    kind,
    remainingLabel,
    thresholdLabel,
    adminUrl: adminIaUrl(),
  });

  const { error } = await resend.emails.send({
    from: getFromAddress(),
    to: recipients,
    subject,
    html,
  });
  if (error) {
    console.error('[gemini-credits] error enviando aviso', error);
  }
}

export async function getGeminiCreditStatus(): Promise<GeminiCreditStatus> {
  const snap = await getAdminDb().doc(GEMINI_CREDITS_DOC).get();
  return statusFromGeminiCreditSnapshot(asSnapshot(snap.data()));
}

export async function setGeminiCreditBalance(input: {
  balanceUsd?: number;
  alertThresholdUsd?: number;
}): Promise<GeminiCreditStatus> {
  const ref = getAdminDb().doc(GEMINI_CREDITS_DOC);
  const now = nowIso();
  const result = await getAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    let next = asSnapshot(snap.data());
    if (typeof input.alertThresholdUsd === 'number') {
      next = { ...next, alertThresholdUsd: parseAlertThresholdUsd(input.alertThresholdUsd) };
    }
    if (typeof input.balanceUsd === 'number') {
      next = applyGeminiBalanceSet(next, input.balanceUsd, now);
    }
    const status = statusFromGeminiCreditSnapshot(next);
    const notifyLow = shouldSendLowBalanceAlert(status);
    const notifyDepleted = status.depleted && shouldSendDepletedAlert(status);
    if (notifyLow) next = { ...next, lowBalanceNotifiedAt: now };
    if (notifyDepleted) next = { ...next, depletedNotifiedAt: now, depletedAt: next.depletedAt ?? now };
    tx.set(ref, { ...next, updatedAt: now }, { merge: true });
    return {
      notifyLow,
      notifyDepleted,
      status: statusFromGeminiCreditSnapshot(next),
    };
  });
  if (result.notifyDepleted) {
    await sendGeminiCreditAlertEmail('depleted', result.status);
  } else if (result.notifyLow) {
    await sendGeminiCreditAlertEmail('low', result.status);
  }
  return result.status;
}

/** Suma costo estimado. Best-effort: no corta el flujo de IA. */
export async function recordGeminiSpend(usage: AiTokenUsage): Promise<void> {
  const costUsd = estimateGeminiUsdCost(usage);
  if (!Number.isFinite(costUsd) || costUsd <= 0) return;

  const ref = getAdminDb().doc(GEMINI_CREDITS_DOC);
  const now = nowIso();
  const result = await getAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = asSnapshot(snap.data());
    const spent = applyGeminiSpend(current, costUsd);
    const withSpend: GeminiCreditSnapshot = { ...spent, lastSpendAt: now };
    const status = statusFromGeminiCreditSnapshot(withSpend);
    const notifyDepleted = status.depleted && shouldSendDepletedAlert(status);
    const notifyLow = !notifyDepleted && shouldSendLowBalanceAlert(status);
    if (notifyLow) withSpend.lowBalanceNotifiedAt = now;
    if (notifyDepleted) {
      withSpend.depletedAt = withSpend.depletedAt ?? now;
      withSpend.depletedNotifiedAt = now;
      withSpend.lowBalanceNotifiedAt = withSpend.lowBalanceNotifiedAt ?? now;
    }
    tx.set(ref, { ...withSpend, updatedAt: now }, { merge: true });
    return {
      notifyLow,
      notifyDepleted,
      status: statusFromGeminiCreditSnapshot(withSpend),
    };
  });

  if (result.notifyDepleted) {
    await sendGeminiCreditAlertEmail('depleted', result.status);
  } else if (result.notifyLow) {
    await sendGeminiCreditAlertEmail('low', result.status);
  }
}

export async function recordGeminiUsageFromTokens(
  inputTokens: number,
  outputTokens: number
): Promise<void> {
  await recordGeminiSpend({
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
  });
}

/** Google devolvió 402: saldo real en cero. */
export async function markGeminiCreditsDepleted(): Promise<void> {
  const ref = getAdminDb().doc(GEMINI_CREDITS_DOC);
  const now = nowIso();
  const result = await getAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = asSnapshot(snap.data());
    const status = statusFromGeminiCreditSnapshot(current);
    const notify = shouldSendDepletedAlert(status);
    tx.set(
      ref,
      {
        depletedAt: current.depletedAt ?? now,
        depletedNotifiedAt: current.depletedNotifiedAt ?? (notify ? now : current.depletedNotifiedAt),
        lastSpendAt: now,
        updatedAt: now,
        lowBalanceNotifiedAt: current.lowBalanceNotifiedAt ?? now,
      },
      { merge: true }
    );
    return {
      notify,
      status: statusFromGeminiCreditSnapshot({
        ...current,
        depletedAt: current.depletedAt ?? now,
        depletedNotifiedAt: notify ? now : current.depletedNotifiedAt,
      }),
    };
  });

  if (result.notify) {
    await sendGeminiCreditAlertEmail('depleted', result.status);
  }
}

export function recordGeminiSpendBestEffort(usage: AiTokenUsage): void {
  void recordGeminiSpend(usage).catch((err) => {
    console.warn('[gemini-credits] no se pudo registrar consumo', err);
  });
}

export function markGeminiCreditsDepletedBestEffort(): void {
  void markGeminiCreditsDepleted().catch((err) => {
    console.warn('[gemini-credits] no se pudo marcar saldo agotado', err);
  });
}
