import test from 'node:test';
import assert from 'node:assert/strict';
import { wellnessRowsFromToolResult, wellnessRow, mcpCallTool } from '../server/mcp-sources.mjs';

// Forme plausibili degli strumenti reali Garmin missingmcp provati da Filippo
// (get_sleep_summary_range, get_hrv_trend, get_heart_rates_summary,
// get_body_battery, get_body_composition): 43 elementi, prima nessuno riconosciuto.
const wrap = (payload) => ({ content: [{ type: 'text', text: JSON.stringify(payload) }] });

test('get_sleep_summary_range: totalSleepMinutes + sleepScore', () => {
  const { rows } = wellnessRowsFromToolResult(wrap([
    { date: '2026-12-21', totalSleepMinutes: 452, deepSleepMinutes: 82, remSleepMinutes: 96, lightSleepMinutes: 274, sleepScore: 84 },
    { day: '2026-12-22', deepSleepMinutes: 70, remSleepMinutes: 80, lightSleepMinutes: 260 }
  ]), 'mcp:garmin');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].sleepHours, 7.5);
  assert.equal(rows[0].sleepScore, 84);
  assert.equal(rows[1].sleepHours, 6.8);
});

test('get_hrv_trend: weeklyAverage / hrvValue annidati', () => {
  const { rows } = wellnessRowsFromToolResult(wrap({ trend: [
    { date: '2026-12-21', weeklyAverage: 58, lastNightAvg: 61 },
    { date: '2026-12-22', hrv: { value: 55 } }
  ] }), 'mcp:garmin');
  assert.equal(rows.length, 2);
  assert.ok(rows[0].hrv >= 58);
  assert.equal(rows[1].hrv, 55);
});

test('get_heart_rates_summary: restingHeartRate', () => {
  const row = wellnessRow({ calendarDate: '2026-12-22', restingHeartRate: 48, averageHeartRate: 72 }, 'mcp:garmin');
  assert.equal(row.restingHr, 48);
});

test('get_body_battery: bodyBatteryValue come readiness di riserva', () => {
  const { rows } = wellnessRowsFromToolResult(wrap([
    { date: '2026-12-22', bodyBatteryValue: 76, charged: 62, drained: 38 }
  ]), 'mcp:garmin');
  assert.equal(rows[0].readiness, 76);
});

test('get_body_composition: weightKg / massKg', () => {
  assert.equal(wellnessRow({ date: '2026-12-22', weightKg: 73.4 }, 'mcp:garmin').weightKg, 73.4);
  assert.equal(wellnessRow({ measurementDate: '2026-12-22', massKg: 73.1 }, 'mcp:garmin').weightKg, 73.1);
});

test('forma reale log Render: body battery charged/drained + events', () => {
  const { rows } = wellnessRowsFromToolResult(wrap([
    { date: '2026-12-22', charged: 68, drained: 41, events: [{ timestamp: '2026-12-22T07:00:00', value: 74 }] }
  ]), 'mcp:garmin');
  assert.equal(rows[0].readiness, 68);
});

test('forma reale log Render: dateWeightList e totalAverage peso', () => {
  const list = wellnessRowsFromToolResult(wrap({
    startDate: '2026-12-01', endDate: '2026-12-22',
    dateWeightList: [{ date: '2026-12-20', weight: 73400 }, { date: '2026-12-22', weight: 73100 }],
    totalAverage: { from: '2026-12-01', until: '2026-12-22', weight: 73250, bmi: 26.1, bodyFat: 14.2 }
  }), 'mcp:garmin');
  assert.equal(list.rows.length, 2);
  assert.equal(list.rows[1].weightKg, 73.1);
  const avg = wellnessRowsFromToolResult(wrap({
    totalAverage: { from: '2026-12-01', until: '2026-12-22', weight: 73.25, bmi: 26.1 }
  }), 'mcp:garmin');
  assert.equal(avg.rows[0].weightKg, 73.25);
  assert.equal(avg.rows[0].date, '2026-12-22');
});

test('testo non-JSON sleep/hrv/heart: pattern prudenti', () => {
  const sleep = wellnessRowsFromToolResult({ content: [{ type: 'text', text: '2026-12-22 Sleep duration: 7h 32m, sleep score 84' }] }, 'mcp:garmin');
  assert.equal(sleep.rows[0].sleepHours, 7.5);
  assert.equal(sleep.rows[0].sleepScore, 84);
  const hrv = wellnessRowsFromToolResult({ content: [{ type: 'text', text: '2026-12-22 HRV last night average 61 ms. Resting heart rate 48 bpm.' }] }, 'mcp:garmin');
  assert.equal(hrv.rows[0].hrv, 61);
  assert.equal(hrv.rows[0].restingHr, 48);
});

test('garmin_mcp reale: nights/sleep_seconds, HRV e FC con i nomi dei campi reali', () => {
  const sleep = wellnessRowsFromToolResult(wrap({
    start_date: '2026-12-15', end_date: '2026-12-22', nights_requested: 8, nights_returned: 2,
    nights: [
      { date: '2026-12-21', sleep_seconds: 27000, sleep_score: 84, deep_sleep_seconds: 4860, light_sleep_seconds: 16500, rem_sleep_seconds: 5640, resting_heart_rate_bpm: 48, avg_overnight_hrv: 61 },
      { date: '2026-12-22', sleep_seconds: 25200 }
    ]
  }), 'mcp:garmin');
  assert.equal(sleep.rows.length, 2);
  assert.equal(sleep.rows[0].sleepHours, 7.5);
  assert.equal(sleep.rows[0].sleepScore, 84);
  assert.equal(sleep.rows[0].restingHr, 48);
  assert.equal(sleep.rows[0].hrv, 61);
  assert.equal(sleep.rows[1].sleepHours, 7);

  const hrv = wellnessRowsFromToolResult(wrap({
    start_date: '2026-12-15', end_date: '2026-12-22', days_with_data: 2, period_avg_hrv_ms: 59,
    trend: [
      { date: '2026-12-21', last_night_avg_hrv_ms: 61, weekly_avg_hrv_ms: 58, status: 'BALANCED' },
      { date: '2026-12-22', last_night_avg_hrv_ms: 55 }
    ]
  }), 'mcp:garmin');
  assert.equal(hrv.rows.length, 2);
  assert.equal(hrv.rows[0].hrv, 61);
  assert.equal(hrv.rows[1].hrv, 55);

  const hr = wellnessRowsFromToolResult(wrap({
    date: '2026-12-22', max_heart_rate_bpm: 168, min_heart_rate_bpm: 46, resting_heart_rate_bpm: 48, avg_heart_rate_bpm: 72, data_points_count: 1440
  }), 'mcp:garmin');
  assert.equal(hr.rows[0].restingHr, 48);
});

test('garmin_mcp: JSON con NaN di Python viene comunque letto (sleep e HRV)', () => {
  const raw = '{"start_date":"2026-12-15","end_date":"2026-12-22","nights":[{"date":"2026-12-21","sleep_seconds":27000,"sleep_score":84,"avg_sleep_stress":NaN,"deep_sleep_seconds":NaN}]}';
  const out = wellnessRowsFromToolResult({ content: [{ type: 'text', text: raw }] }, 'mcp:garmin');
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].sleepHours, 7.5);
  assert.equal(out.rows[0].sleepScore, 84);
});

test('le fasi del sonno in secondi diventano ore reali quando manca il totale', () => {
  const row = wellnessRow({ date: '2026-12-21', deep_sleep_seconds: 4860, rem_sleep_seconds: 5640, light_sleep_seconds: 16500 }, 'mcp:garmin');
  assert.ok(row.sleepHours > 7.4 && row.sleepHours < 7.6);
});

test('testo di errore di garmin_mcp: strumento in errore in italiano', async () => {
  const jsonResponse = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  const fetchImpl = async (url, options) => {
    const message = JSON.parse(options.body);
    if (message.method === 'initialize') return jsonResponse({ jsonrpc: '2.0', id: message.id, result: {} });
    if (message.method === 'notifications/initialized') return new Response('', { status: 202 });
    if (message.method === 'tools/list') return jsonResponse({ jsonrpc: '2.0', id: message.id, result: { tools: [{ name: 'get_hrv_trend', inputSchema: { properties: { start_date: {}, end_date: {} } } }] } });
    return jsonResponse({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: 'No HRV data found between 2026-12-15 and 2026-12-22.' }] } });
  };
  await assert.rejects(
    () => mcpCallTool('https://example.com/mcp', 'tok', 'get_hrv_trend', {}, { fetchImpl }),
    (err) => {
      assert.equal(err.status, 502);
      assert.match(err.message, /ha risposto con un errore/);
      assert.doesNotMatch(err.message, /No HRV data found/);
      assert.match(err.detail, /No HRV data found/);
      return true;
    }
  );
});
