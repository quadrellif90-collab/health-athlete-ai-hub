/**
 * Previsione compatta dei prossimi tre giorni dalla risposta Open-Meteo già
 * salvata nello stato. Modulo puro, testato in tests/weather-forecast.test.mjs.
 */

export const WEATHER_FORECAST_DAYS = 3;

const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
const TEMP_FORMAT = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 });

function isIsoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function parseIsoDate(value) {
  if (!isIsoDate(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}

function addDaysIso(value, offset) {
  const date = parseIsoDate(value);
  if (!date) return '';
  date.setUTCDate(date.getUTCDate() + offset);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function toNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Etichetta italiana della condizione meteo dal codice WMO, vuota se manca. */
export function weatherConditionLabel(code) {
  const value = toNumber(code);
  if (value === null) return '';
  if (value === 0) return 'Sereno';
  if (value <= 3) return 'Poco nuvoloso';
  if (value <= 48) return 'Nebbia';
  if (value <= 67) return 'Pioggia';
  if (value <= 77) return 'Neve';
  if (value <= 82) return 'Rovesci';
  return 'Temporale';
}

/** Intervallo min–max in gradi, oppure «non disponibile» se manca un valore. */
export function weatherTempLabel(min, max) {
  const low = toNumber(min);
  const high = toNumber(max);
  if (low === null || high === null) return 'non disponibile';
  const format = (value) => {
    const rounded = Math.round(value);
    return TEMP_FORMAT.format(rounded === 0 ? 0 : rounded);
  };
  return `${format(low)}–${format(high)}°`;
}

function dayLabel(date, today) {
  if (!date) return '';
  if (date === today) return 'Oggi';
  if (today && date === addDaysIso(today, 1)) return 'Domani';
  const parsed = parseIsoDate(date);
  if (!parsed) return date;
  return `${WEEKDAYS[parsed.getUTCDay()]} ${parsed.getUTCDate()}`;
}

/**
 * Tre giorni consecutivi da oggi con condizioni e temperature min–max.
 * Allinea per data quando Open-Meteo fornisce `time`; valori assenti restano
 * «non disponibile», senza stimare nulla.
 */
export function weatherForecast(daily, today) {
  const source = daily && typeof daily === 'object' && !Array.isArray(daily) ? daily : {};
  const times = Array.isArray(source.time) ? source.time : null;
  const baseToday = isIsoDate(today) ? today : (times && isIsoDate(times[0]) ? times[0] : '');
  const days = [];
  for (let i = 0; i < WEATHER_FORECAST_DAYS; i++) {
    const date = baseToday ? addDaysIso(baseToday, i) : '';
    let index = -1;
    if (times) {
      if (date) index = times.findIndex((item) => item === date);
    } else {
      index = i;
    }
    const rawCode = index >= 0 && Array.isArray(source.weather_code) ? source.weather_code[index] : undefined;
    const rawMin = index >= 0 && Array.isArray(source.temperature_2m_min) ? source.temperature_2m_min[index] : undefined;
    const rawMax = index >= 0 && Array.isArray(source.temperature_2m_max) ? source.temperature_2m_max[index] : undefined;
    const condition = weatherConditionLabel(rawCode);
    const min = toNumber(rawMin);
    const max = toNumber(rawMax);
    days.push({
      date,
      label: dayLabel(date, baseToday) || `Giorno ${i + 1}`,
      condition: condition || 'non disponibile',
      tempLabel: weatherTempLabel(min, max),
      min,
      max,
      available: !!condition && min !== null && max !== null
    });
  }
  return days;
}
