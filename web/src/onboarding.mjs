/**
 * Checklist «Primi passi» di Oggi: quattro passi calcolati dallo stato reale
 * (connessioni, profilo atleta, obiettivo settimanale, prima attività o peso)
 * e preferenza di chiusura salvata solo sul dispositivo. Modulo puro, testato
 * in tests/onboarding.test.mjs.
 */

export const ONBOARDING_HIDDEN_KEY = 'hah-onboarding-hidden';

export const ONBOARDING_STEPS = Object.freeze([
  Object.freeze({
    id: 'source',
    title: 'Collega Intervals.icu o un’altra sorgente',
    description: 'Intervals.icu, un server MCP o Garmin: i dati arrivano da soli.',
    actionLabel: 'Apri Integrazioni',
    target: 'integrations'
  }),
  Object.freeze({
    id: 'profile',
    title: 'Completa il profilo atleta',
    description: 'Sesso, anno di nascita, altezza e peso per calorie e soglie.',
    actionLabel: 'Apri Corpo',
    target: 'profile'
  }),
  Object.freeze({
    id: 'sessionGoal',
    title: 'Imposta l’obiettivo settimanale di sessioni',
    description: 'Scegli quante sessioni vuoi completare ogni settimana.',
    actionLabel: 'Imposta obiettivo',
    target: 'sessionGoal'
  }),
  Object.freeze({
    id: 'firstLog',
    title: 'Registra il primo allenamento o peso',
    description: 'Aggiungi una pesata o registra un allenamento: basta uno dei due.',
    actionLabel: 'Aggiungi peso',
    target: 'firstLog'
  })
]);

/** Legge la preferenza «Primi passi nascosti»; storage assente o illeggibile = scheda visibile. */
export function readOnboardingHidden(storage) {
  try {
    const raw = storage && typeof storage.getItem === 'function' ? storage.getItem(ONBOARDING_HIDDEN_KEY) : null;
    return raw === '1' || raw === 'true';
  } catch { return false; }
}

/** Salva la preferenza sul dispositivo: nascosta = «1», ripristinata = chiave rimossa. */
export function writeOnboardingHidden(storage, hidden) {
  try {
    if (!storage) return false;
    if (hidden) {
      if (typeof storage.setItem !== 'function') return false;
      storage.setItem(ONBOARDING_HIDDEN_KEY, '1');
    } else if (typeof storage.removeItem === 'function') {
      storage.removeItem(ONBOARDING_HIDDEN_KEY);
    }
    return true;
  } catch { return false; }
}

/** Una sorgente è collegata se esiste almeno una connessione attiva (Intervals, MCP o altra). */
export function hasConnectedSource(me) {
  const connections = Array.isArray(me?.connections) ? me.connections : [];
  return connections.some((connection) => connection
    && typeof connection === 'object'
    && connection.status !== 'disconnected'
    && ((typeof connection.provider === 'string' && connection.provider.trim().length > 0)
      || connection.status === 'connected'
      || connection.status === 'ok'));
}

function validWeight(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const kg = Number(value);
  return Number.isFinite(kg) && kg > 0 ? kg : null;
}

function latestWeightKg(state) {
  const rows = [];
  const wellness = Array.isArray(state?.intervals?.wellness) ? state.intervals.wellness : [];
  for (const row of wellness) {
    const kg = validWeight(row?.weightKg);
    if (kg !== null) rows.push({ date: String(row?.date || ''), kg });
  }
  const measurements = Array.isArray(state?.body?.measurements) ? state.body.measurements : [];
  for (const row of measurements) {
    const kg = validWeight(row?.weightKg);
    if (kg !== null) rows.push({ date: String(row?.date || ''), kg });
  }
  if (rows.length) {
    rows.sort((a, b) => a.date.localeCompare(b.date));
    return rows[rows.length - 1].kg;
  }
  return validWeight(state?.profile?.weightKg);
}

/** Profilo atleta completo con gli stessi requisiti dei target calorie (sesso, anno, altezza, peso). */
export function isAthleteProfileComplete(state) {
  const profile = state?.profile;
  if (!profile || typeof profile !== 'object') return false;
  if (profile.sex !== 'M' && profile.sex !== 'F') return false;
  if (!(Number(profile.birthYear) > 0)) return false;
  if (!(Number(profile.heightCm) > 0)) return false;
  return latestWeightKg(state) !== null;
}

/** Obiettivo settimanale di sessioni impostato: intero tra 1 e 21 (come WeekSessionGoal). */
export function hasWeeklySessionGoal(state) {
  const goal = state?.preferences?.weeklySessionGoal;
  return Number.isInteger(goal) && goal >= 1 && goal <= 21;
}

/** Almeno un allenamento o un peso reali: attività, sessione di forza, misura o peso wellness. */
export function hasFirstLog(state) {
  const activities = Array.isArray(state?.intervals?.activities) ? state.intervals.activities : [];
  if (activities.length > 0) return true;
  const measurements = Array.isArray(state?.body?.measurements) ? state.body.measurements : [];
  if (measurements.length > 0) return true;
  const strength = Array.isArray(state?.strength) ? state.strength : [];
  if (strength.length > 0) return true;
  const wellness = Array.isArray(state?.intervals?.wellness) ? state.intervals.wellness : [];
  return wellness.some((row) => validWeight(row?.weightKg) !== null);
}

function stepDone(id, state, me) {
  if (id === 'source') return hasConnectedSource(me);
  if (id === 'profile') return isAthleteProfileComplete(state);
  if (id === 'sessionGoal') return hasWeeklySessionGoal(state);
  if (id === 'firstLog') return hasFirstLog(state);
  return false;
}

/** Progresso reale della checklist: passi completati, mancanti e percentuale. */
export function buildOnboarding({ state, me } = {}) {
  const steps = ONBOARDING_STEPS.map((step) => ({ ...step, done: stepDone(step.id, state, me) }));
  const total = steps.length;
  const completed = steps.filter((step) => step.done).length;
  const pending = steps.filter((step) => !step.done);
  return {
    steps,
    pending,
    total,
    completed,
    percent: total ? Math.round((completed / total) * 100) : 0,
    allDone: total > 0 && completed === total
  };
}
