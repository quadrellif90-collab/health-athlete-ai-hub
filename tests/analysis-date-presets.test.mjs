import test from 'node:test';
import assert from 'node:assert/strict';
import { analysisDatePreset } from '../web/src/analysis-date-presets.mjs';

test('creates inclusive trailing 30-day and 90-day ranges', () => {
  const today = new Date(2024, 2, 1, 15, 30);
  assert.deepEqual(analysisDatePreset(30, today), { from: '2024-02-01', to: '2024-03-01' });
  assert.deepEqual(analysisDatePreset(90, today), { from: '2023-12-03', to: '2024-03-01' });
});

test('creates a year-to-date range using local calendar dates', () => {
  assert.deepEqual(analysisDatePreset('year', new Date(2024, 2, 1, 15, 30)), {
    from: '2024-01-01',
    to: '2024-03-01'
  });
});
