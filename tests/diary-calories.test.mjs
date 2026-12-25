import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIARY_CALORIES_DAYS, diaryCalorieChart } from '../web/src/diary-calories.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const nutrition = {
  '2026-12-25': { meals: [{ kcal: 1000 }, { kcal: 800 }] },
  '2026-12-22': { meals: [{ kcal: 2400 }] },
  '2026-12-12': { meals: [{ kcal: null }, { kcal: 500 }] },
  '2026-12-20': { meals: [] },
  '2026-12-19': { meals: 'non-elenco' }
};

test('calorie 14 giorni: serie consecutiva, giorni vuoti e totali solo dai pasti registrati', () => {
  const snapshot = JSON.stringify(nutrition);
  const chart = diaryCalorieChart(nutrition, '2026-12-25');
  assert.equal(JSON.stringify(nutrition), snapshot);
  assert.equal(DIARY_CALORIES_DAYS, 14);
  assert.equal(chart.days.length, 14);
  assert.equal(chart.days[0].date, '2026-12-12');
  assert.equal(chart.days[13].date, '2026-12-25');
  assert.equal(chart.daysWithData, 3);
  assert.equal(chart.maxKcal, 2400);
  assert.equal(chart.targetKcal, null);
  assert.equal(chart.targetPercent, null);
  assert.deepEqual(chart.days[0], { date: '2026-12-12', logged: true, kcal: 500, count: 2, heightPercent: 20 });
  assert.deepEqual(chart.days[1], { date: '2026-12-13', logged: false, kcal: null, count: 0, heightPercent: 0 });
  assert.equal(chart.days[7].date, '2026-12-19');
  assert.equal(chart.days[7].logged, false);
  assert.equal(chart.days[8].date, '2026-12-20');
  assert.equal(chart.days[8].logged, false);
  assert.equal(chart.days[10].date, '2026-12-22');
  assert.equal(chart.days[10].kcal, 2400);
  assert.equal(chart.days[10].heightPercent, 95);
  assert.equal(chart.days[13].kcal, 1800);
  assert.equal(chart.days[13].count, 2);
  assert.equal(chart.days[13].heightPercent, 71);
});

test('calorie 14 giorni: linea target solo quando disponibile e scala che include il target', () => {
  const chart = diaryCalorieChart(nutrition, '2026-12-25', { targetKcal: 2000 });
  assert.equal(chart.targetKcal, 2000);
  assert.equal(chart.targetPercent, 79);
  assert.equal(chart.days[10].heightPercent, 95);
  const higher = diaryCalorieChart(nutrition, '2026-12-25', { targetKcal: 3000 });
  assert.equal(higher.targetKcal, 3000);
  assert.equal(higher.targetPercent, 95);
  assert.equal(higher.days[10].heightPercent, 76);
  assert.equal(diaryCalorieChart(nutrition, '2026-12-25', { targetKcal: 0 }).targetPercent, null);
  assert.equal(diaryCalorieChart(nutrition, '2026-12-25', { targetKcal: 'x' }).targetKcal, null);
});

test('calorie 14 giorni: diario vuoto, valore zero registrato, fine anno e data non valida', () => {
  const empty = diaryCalorieChart({}, '2026-12-25', { targetKcal: 2000 });
  assert.equal(empty.daysWithData, 0);
  assert.equal(empty.maxKcal, null);
  assert.equal(empty.targetKcal, 2000);
  assert.equal(empty.targetPercent, 95);
  assert.equal(empty.days.every((day) => day.logged === false && day.kcal === null && day.heightPercent === 0), true);

  const zero = diaryCalorieChart({ '2026-12-25': { meals: [{ kcal: 0 }] } }, '2026-12-25');
  assert.equal(zero.days[13].logged, true);
  assert.equal(zero.days[13].kcal, 0);
  assert.equal(zero.days[13].heightPercent, 0);
  assert.equal(zero.daysWithData, 1);
  assert.equal(zero.maxKcal, 0);

  const boundary = diaryCalorieChart({ '2026-12-21': { meals: [{ kcal: 700 }] }, '2027-01-03': { meals: [{ kcal: 900 }] } }, '2027-01-03');
  assert.equal(boundary.days[0].date, '2026-12-21');
  assert.equal(boundary.days[0].kcal, 700);
  assert.equal(boundary.days[13].date, '2027-01-03');
  assert.equal(boundary.days[13].kcal, 900);

  assert.equal(diaryCalorieChart({}, '25-12-2026'), null);
  assert.equal(diaryCalorieChart({}, '2026-02-30'), null);
  assert.equal(diaryCalorieChart({}, null), null);
});

test('Diario: riquadro calorie ultimi 14 giorni con barre accessibili, vuoti e linea target', () => {
  const app = read('web/src/App.tsx');
  const css = read('web/src/styles.css');
  assert.match(app, /import \{ diaryCalorieChart \} from '\.\/diary-calories\.mjs'/);
  assert.ok(app.includes('const calorieChart = diaryCalorieChart(state?.nutrition, day, { targetKcal: tg.kcal });'));
  assert.ok(app.includes('<article className="card diary-calories-card">'));
  assert.ok(app.includes('<span className="kicker">Calorie ultimi 14 giorni</span>'));
  assert.ok(app.includes('className="diary-cal-chart"'));
  assert.ok(app.includes('className="diary-cal-bars" role="list"'));
  assert.ok(app.includes('diary-cal-target'));
  assert.ok(app.includes('aria-label={`${dateIt(d.date)}: ${d.logged ? `${fmt(d.kcal)} kcal` : \'nessun pasto registrato\'}`}'));
  assert.ok(app.includes('Linea tratteggiata: target ${fmt(calorieChart.targetKcal)} kcal al giorno.'));
  assert.match(app, /bottom: `\$\{14 \+ Math\.round\(\(calorieChart\.targetPercent \/ 100\) \* 64\)\}px`/);
  assert.match(css, /\.diary-cal-bars \{ display: grid; grid-template-columns: repeat\(14, minmax\(0, 1fr\)\); gap: 2px; align-items: end; margin: 0; padding: 0; list-style: none; \}/);
  assert.match(css, /\.diary-cal-track \{ display: flex; align-items: flex-end; width: 100%; height: 64px; border-radius: 5px; background: rgba\(var\(--ink-rgb\), 0\.06\); overflow: hidden; \}/);
  assert.match(css, /\.diary-cal-target \{ position: absolute; left: 0; right: 0; height: 0; border-top: 1px dashed var\(--flame\); pointer-events: none; \}/);
});
