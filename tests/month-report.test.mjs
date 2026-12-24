import test from 'node:test';
import assert from 'node:assert/strict';
import { monthReportCsv } from '../web/src/month-report.mjs';

const report = {
  month: '2026-12',
  from: '2026-12-01',
  to: '2026-12-31',
  summary: { plannedLoad: 270, actualLoad: 695, compliance: 0.75, plannedSessions: 3, completedSessions: 7 },
  weeks: [
    { from: '2026-12-01', to: '2026-12-07', plannedLoad: 220, actualLoad: 225, compliance: 0.5, plannedSessions: 2, completedSessions: 2 },
    { from: '2026-12-29', to: '2026-12-31', plannedLoad: 0, actualLoad: 0, compliance: null, plannedSessions: 0, completedSessions: 0 }
  ],
  recovery: {
    sleepHours: { average: 7, days: 3, sources: ['intervals'] },
    hrv: { average: 47.3, days: 3, sources: ['intervals'] }
  },
  weight: { latest: { date: '2026-12-15', kg: 74.2, source: 'misura' }, averageKg: 74.6, days: 4 },
  nutrition: { loggedDays: 2, of: 20, avgKcal: 2000, proteinTarget: 148, proteinDaysHit: 1, avgWaterMl: 1750 },
  hardest: [
    { date: '2026-12-22', name: '=Ultra, "lungo"', sport: 'Bici', load: 160, movingMin: 180 }
  ],
  notes: [
    { kind: 'analysis', date: '2026-12-02', name: 'Soglia', text: '=Nota analisi' },
    { kind: 'week', date: '2026-12-07', text: 'Settimana solida' }
  ],
  monthNote: { text: '=Mese "forte"', savedAt: '2026-12-24T10:00:00.000Z' }
};

test('CSV del mese: riepilogo, settimane, sedute e note con protezione formule', () => {
  const csv = monthReportCsv(report);
  const lines = csv.split('\n');
  assert.match(lines[0], /^record_type,month,period_start,period_end,planned_load,actual_load,load_compliance_percent,planned_sessions,completed_sessions,sleep_hours,sleep_days,hrv_ms,hrv_days,weight_kg,weight_date,weight_average_kg,weight_days,nutrition_logged_days,nutrition_days,avg_kcal,protein_target_g,protein_target_days,avg_water_ml$/);
  assert.ok(lines.includes('"riepilogo","2026-12","2026-12-01","2026-12-31",270,695,75,3,7,7,3,47.3,3,74.2,"2026-12-15",74.6,4,2,20,2000,148,1,1750'));
  assert.ok(lines.includes('record_type,week_start,week_end,planned_load,actual_load,load_compliance_percent,planned_sessions,completed_sessions'));
  assert.ok(lines.includes('"settimana","2026-12-01","2026-12-07",220,225,50,2,2'));
  assert.ok(lines.includes('"settimana","2026-12-29","2026-12-31",0,0,"",0,0'));
  assert.ok(lines.includes('record_type,date,name,sport,load,duration_min'));
  assert.ok(lines.includes('"seduta","2026-12-22","\'=Ultra, ""lungo""","Bici",160,180'));
  assert.ok(lines.includes('record_type,date,kind,label,note'));
  assert.ok(lines.includes('"nota","2026-12-24","mese","","\'=Mese ""forte"""'));
  assert.ok(lines.includes('"nota","2026-12-02","analisi","Soglia","\'=Nota analisi"'));
  assert.ok(lines.includes('"nota","2026-12-07","settimana","","Settimana solida"'));
});

test('CSV del mese con la sola nota del mese include la sezione note', () => {
  const lines = monthReportCsv({ month: '2026-12', monthNote: { text: 'Mese ok', savedAt: '2026-12-24T10:00:00.000Z' } }).split('\n');
  assert.ok(lines.includes('record_type,date,kind,label,note'));
  assert.ok(lines.includes('"nota","2026-12-24","mese","","Mese ok"'));
  assert.ok(!lines.join('\n').includes('record_type,week_start'));
});

test('CSV del mese senza dati resta un riepilogo con celle vuote', () => {
  const lines = monthReportCsv({ month: '2026-11', from: '2026-11-01', to: '2026-11-30' }).split('\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[0].split(',').length, 23);
  assert.ok(lines[1].startsWith('"riepilogo","2026-11","2026-11-01","2026-11-30"'));
  assert.equal(lines[1].split(',').length, 23);
  assert.equal((lines[1].match(/""/g) || []).length, 19);
  assert.ok(!lines.join('\n').includes('record_type,week_start'));
});
