import test from 'node:test';
import assert from 'node:assert/strict';
import { weeklyReportCsv, weekArchiveCsv, weekArchiveNotesCsv } from '../web/src/week-report.mjs';

const week = {
  from: '2026-05-04',
  to: '2026-05-10',
  comparison: {
    rows: [
      {
        date: '2026-05-05',
        planned: { name: 'Soglia, "A"', minutes: 60, load: 70 },
        actual: { name: '=1+1', minutes: 58, load: 68 },
        status: 'done'
      },
      {
        date: '2026-05-07',
        planned: { name: 'Lungo', minutes: 120, load: 90 },
        actual: null,
        status: 'missed'
      }
    ],
    unplanned: [{ date: '2026-05-08', name: '@SUM(A1:A3)', movingMin: 30, load: 25 }],
    plannedLoad: 160,
    actualLoad: 93,
    compliance: 0.58125
  }
};

test('weekly report exports summary, planned sessions, completed details and unplanned activities', () => {
  const csv = weeklyReportCsv(week);
  assert.match(csv, /record_type,period_start,period_end,session_date,planned_name,actual_name,status,planned_duration_min,actual_duration_min,planned_load,actual_load,load_compliance_percent/);
  assert.match(csv, /"riepilogo","2026-05-04","2026-05-10","","Totale periodo","","","","",160,93,58\.125/);
  assert.match(csv, /"pianificata","2026-05-04","2026-05-10","2026-05-05","Soglia, ""A""","'=1\+1","fatto",60,58,70,68,58\.125/);
  assert.match(csv, /"pianificata","2026-05-04","2026-05-10","2026-05-07","Lungo","","mancato",120,"",90,"",58\.125/);
  assert.match(csv, /"non pianificata","2026-05-04","2026-05-10","2026-05-08","","'@SUM\(A1:A3\)","non pianificata","",30,"",25,58\.125/);
});

test('weekly report still exports the period summary when there are no sessions', () => {
  const csv = weeklyReportCsv({ from: '2026-05-04', to: '2026-05-10', comparison: {} });
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[1], /"riepilogo","2026-05-04","2026-05-10"/);
});

const trend = {
  hasData: true,
  periods: [
    { from: '2026-04-13', to: '2026-04-19', plannedLoad: 120, actualLoad: 110, selected: false },
    { from: '2026-04-20', to: '2026-04-26', plannedLoad: null, actualLoad: null, selected: false },
    { from: '2026-04-27', to: '2026-05-03', plannedLoad: 200, actualLoad: 180, selected: false },
    { from: '2026-05-04', to: '2026-05-10', plannedLoad: 160, actualLoad: 93, selected: true }
  ],
  average: { available: true, periods: 2, plannedLoad: 160, actualLoad: 145, plannedDelta: 0, plannedPercent: 0, actualDelta: -52, actualPercent: -35.86206896551724 }
};

test('weekly report appends the four-week load section and the average comparison', () => {
  const csv = weeklyReportCsv(week, trend);
  const lines = csv.split('\n');

  assert.match(csv, /"pianificata","2026-05-04","2026-05-10","2026-05-05"/);
  assert.ok(lines.includes('record_type,period_start,period_end,planned_load,actual_load'));
  assert.ok(lines.includes('"periodo","2026-04-13","2026-04-19",120,110'));
  assert.ok(lines.includes('"periodo","2026-04-20","2026-04-26","",""'));
  assert.ok(lines.includes('"selezionato","2026-05-04","2026-05-10",160,93'));
  assert.ok(lines.includes('record_type,period_start,period_end,periods_compared,planned_load_average,actual_load_average,planned_load_delta,planned_load_percent,actual_load_delta,actual_load_percent'));
  assert.ok(lines.includes('"confronto media","2026-05-04","2026-05-10",2,160,145,0,0,-52,-35.86206896551724'));
});

test('weekly report omits the load section when no trend data is available', () => {
  assert.doesNotMatch(weeklyReportCsv(week), /periods_compared/);
  assert.doesNotMatch(weeklyReportCsv(week, { hasData: false, periods: trend.periods, average: trend.average }), /record_type,period_start,period_end,planned_load,actual_load/);
});

test('weekly report keeps the load section without the average row when earlier periods are empty', () => {
  const csv = weeklyReportCsv(week, {
    hasData: true,
    periods: [{ from: '2026-05-04', to: '2026-05-10', plannedLoad: 160, actualLoad: 93, selected: true }],
    average: { available: false, periods: 0, plannedLoad: null, actualLoad: null, plannedDelta: null, plannedPercent: null, actualDelta: null, actualPercent: null }
  });
  const lines = csv.split('\n');

  assert.ok(lines.includes('"selezionato","2026-05-04","2026-05-10",160,93'));
  assert.doesNotMatch(csv, /confronto media/);
});


test('weekly report exports the selected week tag and note as protected metadata rows', () => {
  const note = '=Settimana, "difficile"';
  const lines = weeklyReportCsv(week, undefined, { tag: 'race', note }).split('\n');

  assert.ok(lines.includes('record_type,period_start,period_end,value'));
  assert.ok(lines.includes('"etichetta settimana","2026-05-04","2026-05-10","Gara"'));
  assert.ok(lines.includes('"nota settimana","2026-05-04","2026-05-10","\'=Settimana, ""difficile"""'));
});

test('weekly report uses the review label for recovery and omits empty metadata', () => {
  const lines = weeklyReportCsv(week, undefined, { tag: 'recovery', note: '   ' }).split('\n');

  assert.ok(lines.includes('"etichetta settimana","2026-05-04","2026-05-10","Scarico"'));
  assert.ok(!lines.includes('"nota settimana","2026-05-04","2026-05-10",""'));
  assert.equal(lines.filter((line) => line === 'record_type,period_start,period_end,value').length, 1);
  assert.ok(!weeklyReportCsv(week).includes('record_type,period_start,period_end,value'));
});


test('weekly report exports a note without inventing a tag row', () => {
  const lines = weeklyReportCsv(week, undefined, { note: 'Recupero gestito bene.' }).split('\n');

  assert.ok(lines.includes('"nota settimana","2026-05-04","2026-05-10","Recupero gestito bene."'));
  assert.ok(!lines.includes('"etichetta settimana","2026-05-04","2026-05-10",""'));
});



test('week archive CSV exports every period, protects cells, and includes only note presence', () => {
  const csv = weekArchiveCsv([
    {
      from: '=1+1',
      to: '2026-05-10',
      tag: 'race',
      note: '=private note, "do not export"',
      comparison: { plannedLoad: 160, actualLoad: 93, compliance: 0.8 }
    },
    {
      from: '2026-05-11',
      to: '2026-05-17',
      tag: 'recovery',
      note: '   ',
      comparison: { plannedLoad: null, actualLoad: undefined, compliance: null }
    }
  ]);
  const lines = csv.split('\n');

  assert.equal(lines[0], 'period_start,period_end,planned_load,actual_load,load_compliance_percent,tag,saved_note');
  assert.equal(lines[1], '"\'=1+1","2026-05-10",160,93,80,"Gara","yes"');
  assert.equal(lines[2], '"2026-05-11","2026-05-17","","","","Scarico","no"');
  assert.doesNotMatch(csv, /private note|do not export/);
});



test('week comparison CSV exports both periods, existing metrics and saved notes with formula protection', async () => {
  const { weekComparisonCsv } = await import('../web/src/week-report.mjs');
  const csv = weekComparisonCsv([
    {
      title: 'Periodo selezionato',
      data: { from: '2026-05-04', to: '2026-05-10', note: '=Blocco, "solido"' },
      summary: { plannedSessions: 2, completedSessions: 3, plannedLoad: 200, actualLoad: 155, compliance: 0.775 }
    },
    {
      title: 'Periodo a confronto',
      data: { from: '2026-04-27', to: '2026-05-03', note: '' },
      summary: { plannedSessions: 1, completedSessions: 1, plannedLoad: null, actualLoad: 80, compliance: null }
    }
  ]);
  const lines = csv.split('\n');

  assert.equal(lines[0], 'period,period_start,period_end,planned_sessions,completed_sessions,planned_load,actual_load,load_compliance_percent,saved_note');
  assert.equal(lines[1], '"Periodo selezionato","2026-05-04","2026-05-10",2,3,200,155,77.5,"\'=Blocco, ""solido"""');
  assert.equal(lines[2], '"Periodo a confronto","2026-04-27","2026-05-03",1,1,"",80,"",""');
});



test('week archive notes CSV exports every loaded period with protected note text', () => {
  const periods = [
    { from: '=1+1', to: '2026-05-10', tag: 'race', note: '=Nota, "privata"' },
    { from: '2026-05-11', to: '2026-05-17', tag: 'recovery', note: '   ' },
    { from: '2026-05-18', to: '2026-05-24', note: 'Settimana normale.' }
  ];
  const lines = weekArchiveNotesCsv(periods).split('\n');

  assert.equal(lines[0], 'period_start,period_end,tag,note');
  assert.equal(lines[1], '"\'=1+1","2026-05-10","Gara","\'=Nota, ""privata"""');
  assert.equal(lines[2], '"2026-05-11","2026-05-17","Scarico",""');
  assert.equal(lines[3], '"2026-05-18","2026-05-24","","Settimana normale."');
  assert.doesNotMatch(weekArchiveCsv(periods), /Nota|privata|normale/);
});
