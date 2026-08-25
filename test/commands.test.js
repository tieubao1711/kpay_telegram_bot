import test from 'node:test';
import assert from 'node:assert/strict';
import { commandArgument, parseDepositAmount } from '../src/utils/commands.js';

const limits = { minDepositAmount: 10_000, maxDepositAmount: 50_000_000 };

test('extracts command arguments in private chats and groups', () => {
  assert.equal(commandArgument('/kiemtra KP123', 'kiemtra'), 'KP123');
  assert.equal(commandArgument('/kiemtra@KpayBot KP456', 'kiemtra'), 'KP456');
});

test('parses a valid deposit amount', () => {
  assert.deepEqual(parseDepositAmount('/naptien 50.000', limits), { ok: true, amount: 50_000 });
});

test('rejects invalid or out-of-range deposit amounts', () => {
  assert.equal(parseDepositAmount('/naptien abc', limits).ok, false);
  assert.equal(parseDepositAmount('/naptien 9999', limits).ok, false);
  assert.equal(parseDepositAmount('/naptien 50000001', limits).ok, false);
});

