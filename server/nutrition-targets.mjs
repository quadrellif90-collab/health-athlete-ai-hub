/**
 * Target nutrizionali: BMR Mifflin-St Jeor per sesso, peso più recente
 * (misure/wellness) con fallback dichiarato al profilo, TDEE adattivo dal
 * diario con finestra coerente tra intake e pesi. Logica pura e testata.
 */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const finite = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const validDate = (v) => {
  const date = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date ? null : date;
};
const addDays = (date, count) => {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + count);
  return parsed.toISOString().slice(0, 10);
};
const dayDiff = (a, b) => Math.round((new Date(`${b}T00:00:00.000Z`) - new Date(`${a}T00:00:00.000Z`)) / 86400000);

export function todayIso(now = new Date()) {
  return new Date(now).toISOString().slice(0, 10);
}

/** Peso più recente da misure corporee e wellness (a parità di data vince la misura). */
export function latestWeight(st, today = todayIso()) {
  const byDate = new Map();
  const wellness = Array.isArray(st?.intervals?.wellness) ? st.intervals.wellness : [];
  for (const row of wellness) {
    const date = validDate(row?.date);
    const kg = finite(row?.weightKg);
    if (date && date <= today && kg !== null && kg > 0) byDate.set(date, { date, kg, source: 'wellness' });
  }
  const measurements = Array.isArray(st?.body?.measurements) ? st.body.measurements : [];
  for (const row of measurements) {
    const date = validDate(row?.date);
    const kg = finite(row?.weightKg);
    if (date && date <= today && kg !== null && kg > 0) byDate.set(date, { date, kg, source: 'misura' });
  }
  const rows = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  return rows.length ? rows[rows.length - 1] : null;
}

/** Peso usato per i target, con fonte dichiarata: misura recente, profilo o default. */
export function resolveWeight(st, today = todayIso()) {
  const latest = latestWeight(st, today);
  if (latest) return { kg: clamp(latest.kg, 30, 250), source: latest.source, date: latest.date };
  const profileKg = finite(st?.profile?.weightKg);
  if (profileKg !== null && profileKg > 0) return { kg: clamp(profileKg, 30, 250), source: 'profilo', date: null };
  return { kg: null, source: 'assente', date: null };
}

/** BMR Mifflin-St Jeor: costante -161 femminile, +5 maschile; input limitati a range plausibili. */
export function bmrMifflin(st, weightKg, now = new Date()) {
  const profile = st?.profile || {};
  const sex = String(profile.sex || '').toUpperCase();
  const heightRaw = finite(profile.heightCm);
  const birthYear = finite(profile.birthYear);
  const weightRaw = finite(weightKg);
  // Niente valori inventati: senza sesso, altezza, anno o peso il BMR è null.
  if ((sex !== 'M' && sex !== 'F') || !(heightRaw > 0) || !(birthYear > 0) || !(weightRaw > 0)) return null;
  const height = clamp(heightRaw, 120, 230);
  const age = clamp(new Date(now).getFullYear() - birthYear, 10, 100);
  const weight = clamp(weightRaw, 30, 250);
  const constant = sex === 'F' ? -161 : 5;
  return Math.max(900, Math.round(10 * weight + 6.25 * height - 5 * age + constant));
}

/** Campi profilo mancanti per calcolare i target, con etichette italiane. */
export function missingProfileFields(st, today = todayIso()) {
  const profile = st?.profile || {};
  const missing = [];
  const sex = String(profile.sex || '').toUpperCase();
  if (sex !== 'M' && sex !== 'F') missing.push('sesso');
  if (!(finite(profile.birthYear) > 0)) missing.push('anno di nascita');
  if (!(finite(profile.heightCm) > 0)) missing.push('altezza');
  if (resolveWeight(st, today).kg === null) missing.push('peso');
  return missing;
}

/**
 * TDEE adattivo: stessa finestra per intake e pesi (ultimi 14 giorni, niente
 * futuro, dedupe per data), span tra primo e ultimo peso almeno 7 giorni,
 * risultato limitato a un range plausibile rispetto al BMR.
 */
export function adaptiveTdee(st, { today = todayIso(), bmr = null } = {}) {
  const cutoff = addDays(today, -13);

  const weightByDate = new Map();
  const wellness = Array.isArray(st?.intervals?.wellness) ? st.intervals.wellness : [];
  for (const row of wellness) {
    const date = validDate(row?.date);
    const kg = finite(row?.weightKg);
    if (date && date >= cutoff && date <= today && kg !== null && kg > 0) weightByDate.set(date, kg);
  }
  const measurements = Array.isArray(st?.body?.measurements) ? st.body.measurements : [];
  for (const row of measurements) {
    const date = validDate(row?.date);
    const kg = finite(row?.weightKg);
    if (date && date >= cutoff && date <= today && kg !== null && kg > 0) weightByDate.set(date, kg);
  }
  const weights = [...weightByDate.entries()]
    .map(([date, kg]) => ({ date, kg }))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (weights.length < 3) return null;

  const first = weights[0];
  const last = weights[weights.length - 1];
  const spanDays = dayDiff(first.date, last.date);
  if (spanDays < 7) return null;

  const nutrition = st?.nutrition && typeof st.nutrition === 'object' ? st.nutrition : {};
  const intake = Object.entries(nutrition)
    .map(([date, day]) => {
      const valid = validDate(date);
      if (!valid || valid < first.date || valid > last.date) return null;
      const meals = Array.isArray(day?.meals) ? day.meals : [];
      if (!meals.length) return null;
      const kcal = meals.reduce((sum, meal) => sum + Math.max(0, finite(meal?.kcal) ?? 0), 0);
      return kcal > 0 ? { date: valid, kcal } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (intake.length < 4) return null;

  const avgIntake = intake.reduce((sum, row) => sum + row.kcal, 0) / intake.length;
  const deltaKg = last.kg - first.kg;
  const raw = avgIntake - (deltaKg * 7700) / spanDays;
  const floor = bmr ? Math.round(bmr * 1.0) : 900;
  const ceiling = bmr ? Math.round(bmr * 2.5) : 6000;
  return {
    tdee: Math.round(clamp(raw, floor, ceiling)),
    avgIntake: Math.round(avgIntake),
    deltaKg: Math.round(deltaKg * 100) / 100,
    spanDays,
    from: first.date,
    to: last.date,
    samples: weights.length,
    intakeDays: intake.length
  };
}

/** Macro della giornata: BMR per sesso, carico, obiettivo, check-in, TDEE adattivo. */
export function nutritionTargets(st, load, { today = todayIso(), now = new Date() } = {}) {
  const resolved = resolveWeight(st, today);
  const weight = resolved.kg;
  const missing = missingProfileFields(st, today);
  const proteinPerKgRaw0 = finite(st?.diet?.proteinPerKg);
  const fatPerKgRaw0 = finite(st?.diet?.fatPerKg);
  if (missing.length) {
    return {
      available: false,
      missing,
      weight,
      weightSource: resolved.source,
      bmr: null,
      load: finite(load) ?? 0,
      kcal: null,
      protein: weight ? Math.round(weight * clamp(proteinPerKgRaw0 > 0 ? proteinPerKgRaw0 : 1.8, 0.8, 4)) : null,
      fat: weight ? Math.round(weight * clamp(fatPerKgRaw0 > 0 ? fatPerKgRaw0 : 0.9, 0.4, 2)) : null,
      carbs: null,
      goal: st?.diet?.goal || 'performance',
      tdee: null,
      checkin: 0,
      source: 'non disponibile: completa il profilo atleta in Corpo'
    };
  }
  const bmr = bmrMifflin(st, weight, now);
  const goal = st?.diet?.goal || 'performance';
  const adj = goal === 'cut' ? -400 : goal === 'gain' ? 250 : goal === 'performance' ? 100 : 0;
  const checkins = Array.isArray(st?.diet?.checkins) ? st.diet.checkins : (Array.isArray(st?.checkins) ? st.checkins : []);
  const ck = checkins.length ? checkins[checkins.length - 1] : null;
  const ckAdj = clamp(finite(ck?.deltaKcal) ?? 0, -300, 300);
  const ad = adaptiveTdee(st, { today, bmr });
  const base = ad ? ad.tdee : Math.round(bmr * 1.2 + (finite(load) ?? 0) * 8);
  const kcal = Math.max(1200, Math.round(base + adj + ckAdj));
  const proteinPerKgRaw = finite(st?.diet?.proteinPerKg);
  const proteinPerKg = clamp(proteinPerKgRaw !== null && proteinPerKgRaw > 0 ? proteinPerKgRaw : 1.8, 0.8, 4);
  const fatPerKgRaw = finite(st?.diet?.fatPerKg);
  const fatPerKg = clamp(fatPerKgRaw !== null && fatPerKgRaw > 0 ? fatPerKgRaw : 0.9, 0.4, 2);
  const protein = Math.round(weight * proteinPerKg);
  const fat = Math.round(weight * fatPerKg);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return {
    available: true,
    missing: [],
    weight,
    weightSource: resolved.source,
    bmr,
    load: finite(load) ?? 0,
    kcal,
    protein,
    fat,
    carbs,
    goal,
    tdee: ad?.tdee || null,
    checkin: ckAdj,
    source: ad ? 'TDEE adattivo (stima)' : 'BMR + carico (stima)'
  };
}
