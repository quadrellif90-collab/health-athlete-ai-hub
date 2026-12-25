import test from 'node:test';
import assert from 'node:assert/strict';
import { monthReportCsv, monthComparisonCsv } from '../web/src/month-report.mjs';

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

test('CSV del confronto tra mesi: righe già mostrate, valori arrotondati e percentuali solo se calcolabili', () => {
  const current = {
    month: '2026-12',
    summary: { actualLoad: 1529, completedSessions: 13, compliance: 0.75 },
    recovery: { sleepHours: { average: 7.4, days: 24 }, hrv: { average: 59.3, days: 22 } },
    weight: { averageKg: 74.6, days: 4 },
    nutrition: { loggedDays: 18, of: 24 }
  };
  const previous = {
    month: '2026-11',
    summary: { actualLoad: 1037, completedSessions: 6, compliance: 0.5 },
    recovery: { sleepHours: { average: 6.9, days: 10 }, hrv: { average: 55, days: 9 } },
    weight: { averageKg: 75.2, days: 6 },
    nutrition: { loggedDays: 12, of: 30 }
  };
  const lines = monthComparisonCsv(current, previous).split('\n');
  assert.equal(lines[0], 'month,previous_month,metric,unit,current_value,previous_value,delta,percent_change');
  assert.equal(lines.length, 8);
  assert.equal(lines[1], '"2026-12","2026-11","Carico svolto","",1529,1037,492,47.4');
  assert.equal(lines[2], '"2026-12","2026-11","Sessioni completate","",13,6,7,116.7');
  assert.equal(lines[3], '"2026-12","2026-11","Aderenza","%",75,50,25,50');
  assert.equal(lines[4], '"2026-12","2026-11","Sonno medio","h",7.4,6.9,0.5,7.2');
  assert.equal(lines[5], '"2026-12","2026-11","HRV media","ms",59.3,55,4.3,7.8');
  assert.equal(lines[6], '"2026-12","2026-11","Peso medio","kg",74.6,75.2,-0.6,-0.8');
  assert.equal(lines[7], '"2026-12","2026-11","Giorni di diario","",18,12,6,50');
});

test('CSV del confronto tra mesi: celle vuote, percentuale omessa e protezione formule', () => {
  const current = {
    month: '=2026-12',
    summary: { actualLoad: 100, completedSessions: null, compliance: null },
    recovery: { sleepHours: { average: 7 }, hrv: { average: 60 } },
    weight: { averageKg: null },
    nutrition: { loggedDays: 0, of: 0 }
  };
  const previous = {
    month: '@2026-11',
    summary: { actualLoad: 0, completedSessions: 2, compliance: null },
    recovery: { sleepHours: { average: 6.5 }, hrv: { average: 55 } },
    weight: { averageKg: 75 },
    nutrition: { loggedDays: 4, of: 30 }
  };
  const lines = monthComparisonCsv(current, previous).split('\n');
  assert.equal(lines[1], '"\'=2026-12","\'@2026-11","Carico svolto","",100,0,100,""');
  assert.equal(lines[2], '"\'=2026-12","\'@2026-11","Sessioni completate","","",2,"",""');
  assert.equal(lines[3], '"\'=2026-12","\'@2026-11","Aderenza","%","","","",""');
  assert.equal(lines[4], '"\'=2026-12","\'@2026-11","Sonno medio","h",7,6.5,0.5,7.7');
  assert.equal(lines[6], '"\'=2026-12","\'@2026-11","Peso medio","kg","",75,"",""');
  assert.equal(lines[7], '"\'=2026-12","\'@2026-11","Giorni di diario","","",4,"",""');
  const none = monthComparisonCsv(current, null).split('\n');
  assert.equal(none[1], '"\'=2026-12","","Carico svolto","",100,"","",""');
});
