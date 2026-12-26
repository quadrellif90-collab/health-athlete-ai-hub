import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIARY_MICRO_MISSING } from '../web/src/diary-micros.mjs';
import { DIARY_MICRO_WEEK_DAYS, diaryMicroWeek } from '../web/src/diary-micro-week.mjs';
import { diaryCsv } from '../web/src/diary-report.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('andamento settimanale: ultimi 7 giorni in ordine, totali solo dai pasti registrati', () => {
  const nutrition = {
    '2026-12-20': { meals: [{ fiber: 2, sugar: 4, sodium: 0.5 }] },
    '2026-12-26': { meals: [{ fiber: 3.4, sugar: 5, sodium: 0.21 }, { fiber: 0, sugar: 2, sodium: 0.08 }] }
  };
  const snapshot = JSON.stringify(nutrition);
  const week = diaryMicroWeek(nutrition, '2026-12-26');
  assert.equal(DIARY_MICRO_WEEK_DAYS, 7);
  assert.equal(JSON.stringify(nutrition), snapshot, 'input non modificato');
  assert.equal(week.daysWithData, 2);
  assert.deepEqual(week.nutrients.map((row) => row.key), ['fiber', 'sugar', 'sodium']);
  assert.deepEqual(week.nutrients.map((row) => row.label), ['Fibre', 'Zuccheri', 'Sodio']);
  const fiber = week.nutrients[0];
  assert.deepEqual(fiber.days.map((d) => d.date), ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26']);
  assert.deepEqual(fiber.days.map((d) => d.available), [true, false, false, false, false, false, true]);
  assert.deepEqual(fiber.days.map((d) => d.text), ['2 g', DIARY_MICRO_MISSING, DIARY_MICRO_MISSING, DIARY_MICRO_MISSING, DIARY_MICRO_MISSING, DIARY_MICRO_MISSING, '3,4 g']);
  assert.equal(fiber.daysWithData, 2);
  assert.equal(week.nutrients[2].days[6].text, '0,29 g');
});

test('andamento settimanale: «non disponibile» dove mancano dati, zero resta valido', () => {
  const week = diaryMicroWeek({
    '2026-12-24': { meals: [{ fiber: 0, sugar: null }] },
    '2026-12-25': { meals: [{ name: 'Solo macro', kcal: 100 }] }
  }, '2026-12-26');
  const fiber = week.nutrients[0];
  const sugar = week.nutrients[1];
  assert.equal(week.daysWithData, 2);
  assert.equal(fiber.days[4].available, true);
  assert.equal(fiber.days[4].text, '0 g');
  assert.equal(fiber.days[4].heightPercent, 0);
  assert.equal(sugar.days[4].available, false);
  assert.equal(sugar.days[4].text, DIARY_MICRO_MISSING);
  assert.equal(week.nutrients[2].days[5].available, false);
  assert.equal(week.nutrients.every((row) => row.days.slice(0, 4).every((d) => d.available === false && d.text === DIARY_MICRO_MISSING && d.heightPercent === 0)), true);
});

test('andamento settimanale: barre normalizzate per nutriente senza stime', () => {
  const week = diaryMicroWeek({
    '2026-12-24': { meals: [{ fiber: 5, sugar: 50, sodium: 0.5 }] },
    '2026-12-25': { meals: [{ fiber: 10, sugar: 10, sodium: 1 }] }
  }, '2026-12-26');
  for (const row of week.nutrients) {
    const heights = row.days.map((d) => d.heightPercent);
    assert.equal(heights.every((h) => Number.isInteger(h) && h >= 0 && h <= 100), true);
    assert.ok(heights[4] >= 4 && heights[5] >= 4);
  }
  const fiber = week.nutrients[0].days;
  const sugar = week.nutrients[1].days;
  assert.ok(fiber[5].heightPercent > fiber[4].heightPercent);
  assert.ok(sugar[4].heightPercent > sugar[5].heightPercent);
  assert.equal(fiber[0].heightPercent, 0);
  assert.equal(Math.max(...fiber.map((d) => d.heightPercent)), 95);
});

test('andamento settimanale: confini di mese e anno, date non valide e dati malformati', () => {
  const boundary = diaryMicroWeek({ '2025-12-27': { meals: [{ fiber: 1 }] }, '2026-01-02': { meals: [{ fiber: 2 }] } }, '2026-01-02');
  assert.equal(boundary.nutrients[0].days[0].date, '2025-12-27');
  assert.equal(boundary.nutrients[0].days[6].date, '2026-01-02');
  assert.equal(boundary.nutrients[0].days[0].available, true);
  assert.equal(boundary.nutrients[0].days[6].available, true);
  const empty = diaryMicroWeek(null, '2026-12-26');
  assert.equal(empty.daysWithData, 0);
  assert.equal(empty.nutrients.every((row) => row.daysWithData === 0 && row.days.length === 7 && row.days.every((d) => d.available === false && d.text === DIARY_MICRO_MISSING && d.heightPercent === 0)), true);
  const malformed = diaryMicroWeek({ '2026-12-26': { meals: [null, 'x', [], { fiber: 'abc' }] } }, '2026-12-26');
  assert.equal(malformed.daysWithData, 1);
  assert.equal(malformed.nutrients[0].days[6].available, false);
  assert.equal(diaryMicroWeek({}, '25-12-2026'), null);
  assert.equal(diaryMicroWeek({}, '2026-02-30'), null);
  assert.equal(diaryMicroWeek({}, null), null);
});

test('Diario: riquadro settimanale di fibre, zuccheri e sodio con barre accessibili e CSV invariato', () => {
  const app = read('web/src/App.tsx');
  const css = read('web/src/styles.css');
  assert.match(app, /import \{ diaryMicroWeek \} from '\.\/diary-micro-week\.mjs'/);
  assert.ok(app.includes('const microWeek = diaryMicroWeek(state?.nutrition, day);'));
  assert.ok(app.includes('<article className="card diary-micro-week-card">'));
  assert.ok(app.includes('<span className="kicker">Fibre, zuccheri e sodio ultimi 7 giorni</span>'));
  assert.ok(app.includes('{microWeek.daysWithData}/7 giorni con pasti'));
  assert.ok(app.includes('className="diary-mw-bars" role="list"'));
  assert.ok(app.includes('role="listitem" aria-label={`${nutrient.label}, ${dateIt(d.date)}: ${d.text}`}'));
  assert.ok(app.includes("d.text.replace(' g', '') : '—'"));
  assert.ok(app.includes('nessun valore viene stimato'));
  assert.match(css, /\.diary-mw-bars \{ display: grid; grid-template-columns: repeat\(7, minmax\(0, 1fr\)\); gap: 4px; align-items: end; margin: 0; padding: 0; list-style: none; \}/);
  assert.match(css, /\.diary-mw-track \{ display: flex; align-items: flex-end; width: 100%; height: 44px; border-radius: 5px; background: rgba\(var\(--ink-rgb\), 0\.06\); overflow: hidden; \}/);
  assert.match(css, /\.diary-mw-day\.today \.diary-mw-label \{ color: var\(--ink\); font-weight: 700; \}/);
  const start = app.indexOf('<article className="card diary-micro-week-card">');
  const end = app.indexOf('</article>', start);
  assert.ok(start > 0 && end > start);
  const block = app.slice(start, end);
  assert.ok(!block.includes('save('));
  assert.ok(!block.includes('api('));
  const csv = diaryCsv({ nutrition: { '2026-12-26': { meals: [{ meal: 'colazione', name: 'Yogurt', grams: 100, kcal: 100, protein: 17, carbs: 6, fat: 0, fiber: 2.4, sugar: 5, sodium: 0.21 }] } } });
  assert.equal(csv.split('\n')[0], 'date,meal,name,grams,kcal,protein_g,carbs_g,fat_g,fiber_g,sugar_g,sodium_g');
});
