import test from 'node:test';
import assert from 'node:assert/strict';
import { addWeeks } from '../web/src/week-navigation.mjs';

test('week navigation moves by seven days across month and year boundaries', () => {
  assert.equal(addWeeks('2025-12-29', 1), '2026-01-05');
  assert.equal(addWeeks('2026-01-05', -1), '2025-12-29');
});

test('week navigation handles leap-year February', () => {
  assert.equal(addWeeks('2024-02-26', 1), '2024-03-04');
});
