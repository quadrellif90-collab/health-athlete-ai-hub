import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WEATHER_FORECAST_DAYS,
  weatherConditionLabel,
  weatherForecast,
  weatherTempLabel
} from '../web/src/weather-forecast.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const daily = {
  time: ['2026-12-25', '2026-12-26', '2026-12-27'],
  weather_code: [0, 61, 95],
  temperature_2m_max: [12.4, 10.2, 9.6],
  temperature_2m_min: [3.2, 4.1, 2.8],
  precipitation_probability_max: [5, 80, 60],
  wind_speed_10m_max: [10, 22, 30]
};

test('meteo: etichette delle condizioni e temperature min–max', () => {
  assert.equal(weatherConditionLabel(0), 'Sereno');
  assert.equal(weatherConditionLabel(2), 'Poco nuvoloso');
  assert.equal(weatherConditionLabel(45), 'Nebbia');
  assert.equal(weatherConditionLabel(61), 'Pioggia');
  assert.equal(weatherConditionLabel(71), 'Neve');
  assert.equal(weatherConditionLabel(81), 'Rovesci');
  assert.equal(weatherConditionLabel(95), 'Temporale');
  assert.equal(weatherConditionLabel(null), '');
  assert.equal(weatherConditionLabel(''), '');
  assert.equal(weatherConditionLabel('x'), '');
  assert.equal(weatherTempLabel(3.2, 12.4), '3–12°');
  assert.equal(weatherTempLabel(-0.1, 10), '0–10°');
  assert.equal(weatherTempLabel(null, 12), 'non disponibile');
  assert.equal(weatherTempLabel(3, undefined), 'non disponibile');
});

test('previsione dei prossimi tre giorni: date, condizioni e min–max dai dati Open-Meteo', () => {
  const snapshot = JSON.stringify(daily);
  const days = weatherForecast(daily, '2026-12-25');
  assert.equal(JSON.stringify(daily), snapshot);
  assert.equal(days.length, WEATHER_FORECAST_DAYS);
  assert.deepEqual(days.map((day) => day.date), ['2026-12-25', '2026-12-26', '2026-12-27']);
  assert.deepEqual(days.map((day) => day.label), ['Oggi', 'Domani', 'Dom 27']);
  assert.deepEqual(days.map((day) => day.condition), ['Sereno', 'Pioggia', 'Temporale']);
  assert.deepEqual(days.map((day) => day.tempLabel), ['3–12°', '4–10°', '3–10°']);
  assert.deepEqual(days.map((day) => day.available), [true, true, true]);
  assert.equal(days[0].min, 3.2);
  assert.equal(days[0].max, 12.4);
});

test('previsione: giorni mancanti o parziali restano «non disponibile» senza stime', () => {
  const missing = weatherForecast(null, '2026-12-25');
  assert.deepEqual(missing.map((day) => day.label), ['Oggi', 'Domani', 'Dom 27']);
  assert.deepEqual(missing.map((day) => day.available), [false, false, false]);
  assert.deepEqual(missing.map((day) => day.condition), ['non disponibile', 'non disponibile', 'non disponibile']);
  assert.deepEqual(missing.map((day) => day.tempLabel), ['non disponibile', 'non disponibile', 'non disponibile']);
  assert.deepEqual(missing.map((day) => day.min), [null, null, null]);
  assert.deepEqual(missing.map((day) => day.max), [null, null, null]);

  const partial = weatherForecast({
    time: ['2026-12-25', '2027-01-01'],
    weather_code: [0, 3],
    temperature_2m_max: [12, null],
    temperature_2m_min: [3, 4]
  }, '2026-12-25');
  assert.equal(partial[0].available, true);
  assert.equal(partial[1].available, false);
  assert.equal(partial[1].condition, 'non disponibile');
  assert.equal(partial[2].available, false);

  const noCode = weatherForecast({
    time: ['2026-12-25'],
    weather_code: [null],
    temperature_2m_max: [12],
    temperature_2m_min: [3]
  }, '2026-12-25');
  assert.equal(noCode[0].available, false);
  assert.equal(noCode[0].tempLabel, '3–12°');
});

test('previsione: allinea per data, gestisce fine anno e dati senza elenco date', () => {
  const stale = weatherForecast(daily, '2026-12-26');
  assert.deepEqual(stale.map((day) => day.label), ['Oggi', 'Domani', 'Lun 28']);
  assert.deepEqual(stale.map((day) => day.available), [true, true, false]);

  const boundary = weatherForecast({
    time: ['2026-12-31', '2027-01-01', '2027-01-02'],
    weather_code: [1, 2, 3],
    temperature_2m_max: [10, 11, 12],
    temperature_2m_min: [0, 1, 2]
  }, '2026-12-31');
  assert.deepEqual(boundary.map((day) => day.date), ['2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(boundary.map((day) => day.label), ['Oggi', 'Domani', 'Sab 2']);

  const noTime = weatherForecast({
    weather_code: [0, 1, 2],
    temperature_2m_max: [10, 11, 12],
    temperature_2m_min: [1, 2, 3]
  }, '2026-12-25');
  assert.deepEqual(noTime.map((day) => day.label), ['Oggi', 'Domani', 'Dom 27']);
  assert.deepEqual(noTime.map((day) => day.available), [true, true, true]);
});

test('Oggi: la card Meteo mostra la previsione compatta rispettando personalizzazione e aggiornamento', () => {
  const view = read('web/src/views-extra.tsx');
  const css = read('web/src/styles.css');
  const app = read('web/src/App.tsx');
  const cards = read('web/src/today-cards.mjs');
  assert.match(view, /import \{ weatherConditionLabel, weatherForecast \} from '\.\/weather-forecast\.mjs'/);
  assert.match(view, /const forecast = weatherForecast\(w\?\.daily, todayStr\(\)\);/);
  assert.ok(view.includes('Prossimi tre giorni'));
  assert.ok(view.includes('className="weather-forecast" role="list" aria-label="Previsioni dei prossimi tre giorni"'));
  assert.ok(view.includes('aria-label={`${day.label}: ${day.available ? `${day.condition}, ${day.tempLabel}` : \'non disponibile\'}`}'));
  assert.ok(view.includes('className="weather-day-missing">non disponibile</span>'));
  assert.match(view, /busy \? 'Aggiorno…' : w \? 'Aggiorna' : 'Usa posizione'/);
  assert.match(app, /weather: <WeatherCard state=\{state\} save=\{save\} toast=\{toast\} \/>/);
  assert.match(cards, /id: 'weather'/);
  assert.match(css, /\.weather-forecast \{ display: grid; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); gap: 6px; \}/);
  assert.match(css, /\.weather-day-missing \{ font-size: 11px; line-height: 1\.3; color: var\(--muted\); overflow-wrap: anywhere; \}/);
  assert.match(css, /:root\[data-density="compact"\] \.weather-day \{ padding: 6px 5px; \}/);
});
