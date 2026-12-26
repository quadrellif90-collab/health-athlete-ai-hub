import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIARY_MICRO_FIELDS, DIARY_MICRO_MISSING, diaryMicroRows, formatDiaryMicro } from '../web/src/diary-micros.mjs';
import { diaryCsv } from '../web/src/diary-report.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('micro-nutrienti del diario: fibre, zuccheri e sodio salvati con unità italiane', () => {
  assert.deepEqual(DIARY_MICRO_FIELDS.map((field) => field.key), ['fiber', 'sugar', 'sodium']);
  assert.deepEqual(DIARY_MICRO_FIELDS.map((field) => field.label), ['Fibre', 'Zuccheri', 'Sodio']);
  const meal = { id: 'm1', name: 'Yogurt', kcal: 100, fiber: 2.4, sugar: 5, sodium: 0.21 };
  const snapshot = JSON.stringify(meal);
  const rows = diaryMicroRows(meal);
  assert.equal(JSON.stringify(meal), snapshot, 'input non modificato');
  assert.deepEqual(rows.map((row) => row.label), ['Fibre', 'Zuccheri', 'Sodio']);
  assert.deepEqual(rows.map((row) => row.available), [true, true, true]);
  assert.deepEqual(rows.map((row) => row.text), ['2,4 g', '5 g', '0,21 g']);
});

test('micro-nutrienti del diario: mancanti «non disponibile», lo zero resta un valore salvato', () => {
  const empty = diaryMicroRows({ fiber: null, sugar: '', sodium: undefined });
  assert.ok(empty.every((row) => row.available === false));
  assert.ok(empty.every((row) => row.text === DIARY_MICRO_MISSING));
  assert.equal(DIARY_MICRO_MISSING, 'non disponibile');
  assert.deepEqual(
    diaryMicroRows({ fiber: 0, sugar: '3.5', sodium: NaN }).map((row) => [row.available, row.text]),
    [[true, '0 g'], [true, '3,5 g'], [false, 'non disponibile']]
  );
  assert.deepEqual(diaryMicroRows(null).map((row) => row.text), ['non disponibile', 'non disponibile', 'non disponibile']);
  assert.deepEqual(diaryMicroRows([]).map((row) => row.text), ['non disponibile', 'non disponibile', 'non disponibile']);
  assert.equal(formatDiaryMicro(1.234, 2), '1,23 g');
});

test('Diario: controllo accessibile per espandere fibre, zuccheri e sodio senza cambiare i dati salvati', () => {
  const app = read('web/src/App.tsx');
  const css = read('web/src/styles.css');
  assert.match(app, /import \{ diaryMicroRows \} from '\.\/diary-micros\.mjs'/);
  assert.ok(app.includes('function DiaryMealRow('));
  assert.ok(app.includes('aria-expanded={open}'));
  assert.ok(app.includes('aria-controls={panelId}'));
  assert.ok(app.includes('hidden={!open}'));
  assert.ok(app.includes('<dt>{micro.label}</dt>'));
  assert.ok(app.includes('<dd className={micro.available ? \'\' : \'missing\'}>{micro.text}</dd>'));
  assert.ok(app.includes('aria-label={`${open ? \'Nascondi\' : \'Mostra\'} fibre, zuccheri e sodio di ${m.name}`}'));
  assert.ok(app.includes('<DiaryMealRow key={m.id} m={m} busy={busy} removeMeal={removeMeal} />'));
  assert.ok(css.includes('.diary-micro-panel { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 0 0 10px; padding: 10px 12px; border: 1px solid var(--glass-edge); border-radius: var(--radius-sm); background: rgba(var(--ink-rgb), 0.04); }'));
  assert.ok(css.includes('.diary-micro-panel[hidden] { display: none; }'));
  assert.ok(css.includes('.diary-micro-toggle { width: 44px; height: 44px;'));
  const csv = diaryCsv({ nutrition: { '2026-12-26': { meals: [{ meal: 'colazione', name: 'Yogurt', grams: 100, kcal: 100, protein: 17, carbs: 6, fat: 0, fiber: 2.4, sugar: 5, sodium: 0.21 }] } } });
  const lines = csv.split('\n');
  assert.equal(lines[0], 'date,meal,name,grams,kcal,protein_g,carbs_g,fat_g,fiber_g,sugar_g,sodium_g');
  assert.equal(lines[1], '"2026-12-26","colazione","Yogurt",100,100,17,6,0,2.4,5,0.21');
});
