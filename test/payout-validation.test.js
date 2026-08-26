import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PayoutValidationError,
  validatePayoutDraft,
} from '../src/modules/payouts/payout.service.js';

const config = { payout: { minAmount: 100_000, maxAmount: 300_000_000 } };

test('normalizes and validates payout form data', () => {
  assert.deepEqual(
    validatePayoutDraft(
      {
        bankCode: 'vcb',
        bankCardNumber: '0123 456 789',
        username: '  Nguyen   Van A ',
        amount: '1.000.000',
      },
      config,
    ),
    {
      bankCode: 'VCB',
      bankCardNumber: '0123456789',
      username: 'NGUYEN VAN A',
      amount: 1_000_000,
    },
  );
});

test('rejects invalid payout account, bank and limits', () => {
  assert.throws(
    () => validatePayoutDraft({ bankCode: 'BAD', bankCardNumber: '123456', username: 'ABC', amount: 100000 }, config),
    PayoutValidationError,
  );
  assert.throws(
    () => validatePayoutDraft({ bankCode: 'VCB', bankCardNumber: 'ABC123', username: 'ABC', amount: 100000 }, config),
    PayoutValidationError,
  );
  assert.throws(
    () => validatePayoutDraft({ bankCode: 'VCB', bankCardNumber: '123456', username: 'ABC', amount: 99999 }, config),
    PayoutValidationError,
  );
  assert.throws(
    () => validatePayoutDraft({ bankCode: 'VCB', bankCardNumber: '123456', username: 'ABC', amount: '100000.50' }, config),
    PayoutValidationError,
  );
});
