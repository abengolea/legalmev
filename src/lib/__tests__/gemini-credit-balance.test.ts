import assert from 'node:assert/strict';
import {
  applyGeminiBalanceSet,
  applyGeminiSpend,
  remainingGeminiCredits,
  shouldSendDepletedAlert,
  shouldSendLowBalanceAlert,
  statusFromGeminiCreditSnapshot,
} from '../gemini-credit-balance';

assert.equal(remainingGeminiCredits(10, 8.25), 1.75);
assert.equal(remainingGeminiCredits(2, 0), 2);

const afterSpend = statusFromGeminiCreditSnapshot(
  applyGeminiSpend({ balanceUsd: 10, spentSinceSetUsd: 7.9, alertThresholdUsd: 2 }, 0.2)
);
assert.equal(afterSpend.remainingUsd, 1.9);
assert.equal(afterSpend.lowBalance, true);
assert.equal(shouldSendLowBalanceAlert(afterSpend), true);

const alreadyNotified = statusFromGeminiCreditSnapshot({
  balanceUsd: 10,
  spentSinceSetUsd: 8.2,
  alertThresholdUsd: 2,
  lowBalanceNotifiedAt: '2026-11-30T00:00:00.000Z',
});
assert.equal(shouldSendLowBalanceAlert(alreadyNotified), false);

const unconfigured = statusFromGeminiCreditSnapshot({});
assert.equal(unconfigured.configured, false);
assert.equal(shouldSendLowBalanceAlert(unconfigured), false);

const reset = applyGeminiBalanceSet(
  {
    balanceUsd: 10,
    spentSinceSetUsd: 9,
    alertThresholdUsd: 2,
    lowBalanceNotifiedAt: '2026-11-30T00:00:00.000Z',
    depletedNotifiedAt: '2026-11-30T00:00:00.000Z',
    depletedAt: '2026-11-30T00:00:00.000Z',
  },
  15,
  '2026-12-01T00:00:00.000Z'
);
assert.equal(reset.spentSinceSetUsd, 0);
assert.equal(reset.balanceUsd, 15);
assert.equal(reset.lowBalanceNotifiedAt, null);
assert.equal(reset.depletedNotifiedAt, null);
assert.equal(reset.depletedAt, null);
assert.equal(shouldSendDepletedAlert({ depletedNotifiedAt: undefined }), true);
assert.equal(shouldSendDepletedAlert({ depletedNotifiedAt: 'x' }), false);

console.log('gemini-credit-balance.test.ts ok');
