import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { diaryCsv, diaryRows } from '../web/src/diary-report.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const HEADER = 'date,meal,name,grams,kcal,protein_g,carbs_g,fat_g,fiber_g,sugar_g,sodium_g';
const state = {
  nutrition: {
    '2026-12-26': { meals: [
      { meal: 'pranzo', name: '=SUM(A1:A2)', grams: 150, kcal: 250, protein: 46, carbs: 0, fat: 6, fiber: 3.2, sugar: 0, sodium: 0.45 },
      { meal: 'cena', name: 'Pasta "speciale", 80 g', grams: 80, kcal: 280, protein: 10, carbs: 56, fat: 2 }
    ], waterMl: 500 },
    '2026-12-25': { meals: [
      { meal: 'colazione', name: 'Yogurt, greco', grams: null, kcal: 100, protein: 17, carbs: null, fat: 0 },
      { meal: 'spuntino', name: '+Banana', grams: 120, kcal: 90, protein: 1, carbs: 23, fat: 0 },
      { meal: 'spuntino', name: '@Mela', grams: 150, kcal: 78, protein: 0, carbs: 20, fat: 0 },
      { meal: 'spuntino', name: '-Pera', grams: 150, kcal: 85, protein: 0, carbs: 22, fat: 0 }
    ] },
    '2026-12-27': { meals: [], waterMl: 800 }
  }
};

test('diario CSV: righe ordinate per data, colonne richieste e valori mancanti vuoti', () => {
  const rows = diaryRows(state);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.map((row) => row.date), ['2026-12-25', '2026-12-25', '2026-12-25', '2026-12-25', '2026-12-26', '2026-12-26']);
  assert.deepEqual(rows[0], { date: '2026-12-25', meal: 'colazione', name: 'Yogurt, greco', grams: null, kcal: 100, protein: 17, carbs: null, fat: 0, fiber: null, sugar: null, sodium: null });
  assert.equal(rows[1].meal, 'spuntino');
  assert.equal(rows[4].kcal, 250);
  const lines = diaryCsv(state).split('\n');
  assert.equal(lines.length, 7);
  assert.equal(lines[0], HEADER);
  assert.equal(lines[1], '"2026-12-25","colazione","Yogurt, greco","",100,17,"",0,"","",""');
  assert.equal(lines[5], '"2026-12-26","pranzo","\'=SUM(A1:A2)",150,250,46,0,6,3.2,0,0.45');
  assert.equal(lines[6], '"2026-12-26","cena","Pasta ""speciale"", 80 g",80,280,10,56,2,"","",""');
});

test('diario CSV: fibre, zuccheri e sodio salvati, zero valido e celle vuote se mancano o non validi', () => {
  const microsState = {
    nutrition: {
      '2026-12-26': { meals: [
        { meal: 'colazione', name: 'Yogurt', grams: 100, kcal: 100, protein: 17, carbs: 6, fat: 0, fiber: 2.4, sugar: 0, sodium: 0.21 },
        { meal: 'pranzo', name: 'Pasta', grams: 80, kcal: 280, protein: 10, carbs: 56, fat: 2, fiber: null, sugar: '', sodium: undefined },
        { meal: 'cena', name: 'Mela', grams: 150, kcal: 78, protein: 0, carbs: 20, fat: 0, fiber: NaN, sugar: '3.5', sodium: 'abc' }
      ] }
    }
  };
  const snapshot = JSON.stringify(microsState);
  const lines = diaryCsv(microsState).split('\n');
  assert.equal(JSON.stringify(microsState), snapshot);
  assert.equal(lines[0], HEADER);
  assert.equal(lines[1], '"2026-12-26","colazione","Yogurt",100,100,17,6,0,2.4,0,0.21');
  assert.equal(lines[2], '"2026-12-26","pranzo","Pasta",80,280,10,56,2,"","",""');
  assert.equal(lines[3], '"2026-12-26","cena","Mela",150,78,0,20,0,"",3.5,""');
});

test('diario CSV: protezione formule, escaping e dati non modificati', () => {
  const snapshot = JSON.stringify(state);
  const csv = diaryCsv(state);
  assert.equal(JSON.stringify(state), snapshot);
  assert.match(csv, /"'\+Banana"/);
  assert.match(csv, /"'@Mela"/);
  assert.match(csv, /"'-Pera"/);
  assert.match(csv, /"'=SUM\(A1:A2\)"/);
  assert.match(csv, /"Pasta ""speciale"", 80 g"/);
});

test('diario CSV: diario vuoto o malformato restituisce solo intestazione', () => {
  assert.equal(diaryCsv({}), HEADER);
  assert.equal(diaryCsv({ nutrition: { '2026-12-25': { meals: [] } } }), HEADER);
  assert.equal(diaryCsv({ nutrition: { '2026-12-25': { meals: 'non-elenco' } } }), HEADER);
  assert.equal(diaryCsv({ nutrition: [] }), HEADER);
  assert.equal(diaryCsv(null), HEADER);
  assert.deepEqual(diaryRows(null), []);
});

test('Diario: pulsante export CSV con avviso se vuoto e senza modifiche allo stato', () => {
  const app = read('web/src/App.tsx');
  assert.match(app, /import \{ diaryCsv, diaryRows \} from '\.\/diary-report\.mjs'/);
  assert.match(app, /function downloadCsv\(filename: string, text: string\)/);
  assert.ok(app.includes("const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });"));
  const start = app.indexOf('function exportDiaryCsv()');
  const end = app.indexOf('function focusFoodSearch()', start);
  assert.ok(start > 0 && end > start);
  const body = app.slice(start, end);
  assert.ok(body.includes("const rows = diaryRows(state);"));
  assert.ok(body.includes("if (!rows.length) { toast('Diario alimentare vuoto: nessun pasto da esportare.'); return; }"));
  assert.ok(body.includes("downloadCsv('diario-alimentare.csv', diaryCsv(state));"));
  assert.ok(body.includes("toast('Diario alimentare esportato in CSV.');"));
  assert.ok(!body.includes('save('));
  assert.ok(app.includes('aria-label="Esporta il diario alimentare in CSV"'));
  assert.ok(app.includes('Esporta diario CSV'));
  assert.ok(app.includes('<span className="kicker">Pasti di oggi</span><span className="row"><span className="mini">{nut.meals.length}</span><button className="btn small" type="button" onClick={exportDiaryCsv} aria-label="Esporta il diario alimentare in CSV">Esporta diario CSV</button></span>'));
});
