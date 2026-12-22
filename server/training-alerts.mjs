import { dayInTimezone, resolveTimezone } from './timezone.mjs';

export const DEFAULT_TRAINING_ALERT_PREFERENCES = Object.freeze({
  weeklyRecap: false,
  hardWorkoutReminder: false,
  lowReadiness: false
});

export const HARD_WORKOUT_LOAD_THRESHOLD = 60;
export const LOW_READINESS_THRESHOLD = 55;
const MAX_WELLNESS_AGE_DAYS = 1;
const STALE_SENDING_MS = 30 * 60 * 1000;

export function liveEmailDeliveryAllowed(appUrl) {
  if (typeof appUrl !== 'string' || !appUrl.trim()) return false;
  try {
    const url = new URL(appUrl);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || host === 'localhost' || host.endsWith('.local')) return false;
    return !host.endsWith('--preview.freemilk.app') && !host.includes('.preview.');
  } catch { return false; }
}

export function normalizeTrainingAlertPreferences(value) {
  const input = value && typeof value === 'object' ? value : {};
  return Object.fromEntries(Object.keys(DEFAULT_TRAINING_ALERT_PREFERENCES).map((key) => [
    key,
    input[key] === true
  ]));
}

function validDate(value) {
  const date = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date ? null : date;
}

function todayKey(now = new Date(), timezone = null) {
  if (typeof now === 'string') return validDate(now);
  return dayInTimezone(new Date(now), timezone || undefined);
}

function addDays(date, count) {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + count);
  return parsed.toISOString().slice(0, 10);
}

export function weekRecapPeriod(now = new Date(), timezone = null) {
  const date = todayKey(now, timezone);
  if (!date) return null;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  const daysFromMonday = (parsed.getUTCDay() + 6) % 7;
  parsed.setUTCDate(parsed.getUTCDate() - daysFromMonday);
  return parsed.toISOString().slice(0, 10);
}

export function assessReadiness(state, now = new Date(), timezone = null) {
  const today = todayKey(now, timezone || resolveTimezone(state?.profile));
  if (!today) return null;
  const wellness = Array.isArray(state?.intervals?.wellness) ? state.intervals.wellness : [];
  const latest = wellness
    .filter((row) => validDate(row?.date))
    .slice()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .at(-1);
  const date = validDate(latest?.date);
  if (!date) return null;
  const ageDays = Math.round((new Date(`${today}T00:00:00.000Z`) - new Date(`${date}T00:00:00.000Z`)) / 86400000);
  if (ageDays < 0 || ageDays > MAX_WELLNESS_AGE_DAYS) return null;

  const measured = latest.readiness == null || latest.readiness === '' ? NaN : Number(latest.readiness);
  if (Number.isFinite(measured) && measured >= 0 && measured <= 100) {
    return { score: Math.round(measured), source: 'intervals', date };
  }

  const sleep = Number(latest.sleepHours);
  const hrv = Number(latest.hrv);
  const restingHr = Number(latest.restingHr);
  const ctl = latest.ctl == null || latest.ctl === '' ? NaN : Number(latest.ctl);
  const atl = latest.atl == null || latest.atl === '' ? NaN : Number(latest.atl);
  const hasSleep = Number.isFinite(sleep) && sleep > 0;
  const hasHrv = Number.isFinite(hrv) && hrv > 0;
  const hasRestingHr = Number.isFinite(restingHr) && restingHr > 0;
  const hasForm = Number.isFinite(ctl) && Number.isFinite(atl);
  // Nessun input: readiness non disponibile, mai un valore inventato.
  if (!hasSleep && !hasHrv && !hasRestingHr && !hasForm) return null;
  let score = 72;
  if (hasSleep) score += sleep >= 7.5 ? 10 : sleep >= 6.5 ? 4 : sleep < 6 ? -18 : -6;
  if (hasHrv) score += hrv >= 65 ? 6 : hrv < 55 ? -10 : 0;
  if (hasRestingHr && restingHr > 55) score -= 8;
  if (hasForm) {
    const form = ctl - atl;
    if (form < -15) score -= 8;
    else if (form > 8) score += 6;
  }
  return { score: Math.max(0, Math.min(100, Math.round(score))), source: 'stima', date };
}

export function hardWorkoutsForDate(state, date, threshold = HARD_WORKOUT_LOAD_THRESHOLD) {
  const events = Array.isArray(state?.intervals?.events) ? state.intervals.events : [];
  return events
    .filter((event) => {
      const load = Number(event?.load);
      return event?.date === date
        && String(event?.category || '').toUpperCase() === 'WORKOUT'
        && Number.isFinite(load)
        && load >= threshold;
    })
    .slice()
    .sort((a, b) => String(a.startTime || '').localeCompare(String(b.startTime || '')));
}

export function trainingAlertCandidates(state, now = new Date(), timezone = null) {
  const today = todayKey(now, timezone || resolveTimezone(state?.profile));
  if (!today) return [];
  const tomorrow = addDays(today, 1);
  const candidates = [];
  const workouts = hardWorkoutsForDate(state, tomorrow);
  if (workouts.length) candidates.push({ key: `hard-workout:${tomorrow}`, type: 'hard-workout', date: tomorrow, workouts });
  const readiness = assessReadiness(state, today);
  if (readiness && readiness.score < LOW_READINESS_THRESHOLD) {
    candidates.push({ key: `low-readiness:${readiness.date}`, type: 'low-readiness', date: readiness.date, readiness });
  }
  return candidates;
}

export function hasWeeklyRecapAttempt(record, period, now = new Date()) {
  if (record?.period !== period || !['sending', 'sent', 'simulated', 'failed'].includes(record?.status)) return false;
  return !isStaleSending(record, now);
}

export function hasTrainingAlertAttempt(deliveries, key, now = new Date()) {
  const record = Array.isArray(deliveries) ? deliveries.find((item) => item?.key === key) : null;
  if (!record || !['sending', 'sent', 'simulated', 'failed'].includes(record.status)) return false;
  return !isStaleSending(record, now);
}

export function isStaleSending(record, now = new Date()) {
  if (record?.status !== 'sending') return false;
  const attemptedAt = Date.parse(record.attemptedAt || '');
  const nowMs = new Date(now).getTime();
  return !Number.isFinite(attemptedAt) || !Number.isFinite(nowMs) || nowMs - attemptedAt >= STALE_SENDING_MS;
}
