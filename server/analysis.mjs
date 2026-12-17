// Analisi pura delle attività: stream, best efforts, curva potenza, CP/W', decoupling,
// stima VO2max e previsioni gara. Nessuna rete, nessuno stato: solo matematica testabile.

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const r1 = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10) / 10);
const r2 = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);

export const DURATIONS = [5, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600];
export const DISTANCES = [1000, 3000, 5000, 10000, 21097];

/** Intervals restituisce [{type,data}] oppure {watts:[...]}; normalizza in una mappa. */
export function normalizeStreams(raw) {
  const out = {};
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (const s of raw) {
      if (!s || typeof s !== 'object') continue;
      const key = s.type || s.name;
      if (typeof key === 'string' && Array.isArray(s.data)) out[key] = s.data;
    }
    return out;
  }
  if (typeof raw === 'object') {
    for (const [key, value] of Object.entries(raw)) if (Array.isArray(value)) out[key] = value;
  }
  return out;
}

/** Passo di campionamento mediano (secondi) dello stream tempo. */
export function sampleStep(time) {
  if (!Array.isArray(time) || time.length < 3) return 1;
  const diffs = [];
  for (let i = 1; i < Math.min(time.length, 400); i++) {
    const d = num(time[i]) - num(time[i - 1]);
    if (Number.isFinite(d) && d > 0) diffs.push(d);
  }
  if (!diffs.length) return 1;
  diffs.sort((a, b) => a - b);
  return r2(diffs[Math.floor(diffs.length / 2)]) || 1;
}

/** Best effort (media mobile) per le durate richieste, in secondi. */
export function bestEfforts(values, time, durations = DURATIONS) {
  if (!Array.isArray(values) || values.length < 5) return [];
  const step = sampleStep(time);
  const n = values.length;
  const out = [];
  for (const seconds of durations) {
    const win = Math.max(1, Math.round(seconds / step));
    if (win > n) continue;
    let sum = 0;
    let cnt = 0;
    let best = 0;
    for (let i = 0; i < n; i++) {
      const v = num(values[i]);
      if (v !== null) {
        sum += v;
        cnt += 1;
      }
      if (i >= win) {
        const old = num(values[i - win]);
        if (old !== null) {
          sum -= old;
          cnt -= 1;
        }
      }
      if (i >= win - 1 && cnt >= Math.ceil(win * 0.9)) best = Math.max(best, sum / cnt);
    }
    if (best > 0) out.push({ seconds, value: r1(best) });
  }
  return out;
}

/** Tempo minimo per coprire ogni distanza (metri) dallo stream distanza/tempo. */
export function bestDistanceEfforts(distance, time, targets = DISTANCES) {
  if (!Array.isArray(distance) || !Array.isArray(time) || distance.length < 5) return [];
  const n = Math.min(distance.length, time.length);
  const out = [];
  for (const target of targets) {
    let j = 0;
    let best = null;
    for (let i = 0; i < n; i++) {
      const dI = num(distance[i]);
      if (dI === null) continue;
      if (j < i) j = i;
      while (j < n && (num(distance[j]) ?? dI) - dI < target) j += 1;
      if (j >= n) break;
      const t = num(time[j]) - num(time[i]);
      if (t > 0 && (best === null || t < best)) best = t;
    }
    if (best) out.push({ distance: target, seconds: Math.round(best) });
  }
  return out;
}

/**
 * Modello bicomponente CP/W' dai best efforts: W' = (P1-P2)·t1·t2/(t2-t1), CP = P1 - W'/t1.
 * Servono due durate una corta (2-5 min) e una lunga (10-20 min).
 */
export function criticalPower(bests) {
  if (!Array.isArray(bests) || bests.length < 2) return null;
  const short = bests.find((b) => b.seconds >= 120 && b.seconds <= 400) || bests[0];
  const long = bests.find((b) => b.seconds >= 600 && b.seconds <= 1500) || bests[bests.length - 1];
  if (!short || !long || short.seconds >= long.seconds) return null;
  const t1 = short.seconds;
  const t2 = long.seconds;
  const p1 = Number(short.value);
  const p2 = Number(long.value);
  if (!(p1 > p2 && p2 > 0)) return null;
  const wPrime = ((p1 - p2) * t1 * t2) / (t2 - t1);
  const cp = p1 - wPrime / t1;
  if (!(cp > 0) || !(wPrime > 0)) return null;
  return { cp: Math.round(cp), wPrime: Math.round(wPrime / 1000) * 1000, from: { short: t1, long: t2 } };
}

/** Decoupling potenza/FC (o passo/FC) tra prima e seconda metà dell'attività. */
export function decoupling(effort, hr) {
  if (!Array.isArray(effort) || !Array.isArray(hr)) return null;
  const n = Math.min(effort.length, hr.length);
  if (n < 120) return null;
  const half = Math.floor(n / 2);
  const mean = (arr, a, b) => {
    let s = 0;
    let c = 0;
    for (let i = a; i < b; i++) {
      const e = num(arr[i]);
      const h = num(hr[i]);
      if (e !== null && h !== null && e > 0 && h > 30) {
        s += e;
        c += 1;
      }
    }
    return c ? s / c : null;
  };
  const effort1 = mean(effort, 0, half);
  const effort2 = mean(effort, half, n);
  const hr1 = mean(hr, 0, half);
  const hr2 = mean(hr, half, n);
  if (!effort1 || !effort2 || !hr1 || !hr2) return null;
  const ratio1 = effort1 / hr1;
  const ratio2 = effort2 / hr2;
  if (!ratio1 || !ratio2) return null;
  return { pct: r1((ratio1 / ratio2 - 1) * 100), first: r2(ratio1 * 100), second: r2(ratio2 * 100) };
}

/** Efficienza: potenza media per battito (W/bpm) o velocità per battito. */
export function efficiencyFactor(effort, hr) {
  const e = num(effort);
  const h = num(hr);
  if (!e || !h || h <= 0) return null;
  return r2(e / h);
}

/** VO2max stimato da W/kg a 5 minuti (formula da laboratorio, ±10%). */
export function vo2maxFromPower(wattsPerKg) {
  const w = num(wattsPerKg);
  if (!w || w <= 0) return null;
  return { value: r1(10.8 * w + 7), source: 'stima da W/kg a 5 min' };
}

/**
 * VO2max efficace (Daniels & Gilbert) da una prestazione di corsa.
 * Il VO2 della velocità di gara è diviso per la frazione di VO2max sostenibile
 * in quella durata (tabella Daniels), altrimenti sarebbe il VO2 di gara, non il massimo.
 */
const SUSTAINABLE = [[5, 1.0], [10, 0.966], [20, 0.951], [40, 0.908], [60, 0.885], [90, 0.858], [120, 0.847], [180, 0.83], [240, 0.82]];
function sustainableFraction(minutes) {
  const m = num(minutes);
  if (!m || m <= SUSTAINABLE[0][0]) return SUSTAINABLE[0][1];
  if (m >= SUSTAINABLE[SUSTAINABLE.length - 1][0]) return SUSTAINABLE[SUSTAINABLE.length - 1][1];
  for (let i = 1; i < SUSTAINABLE.length; i++) {
    const [m2, f2] = SUSTAINABLE[i];
    const [m1, f1] = SUSTAINABLE[i - 1];
    if (m <= m2) return f1 + ((f2 - f1) * (m - m1)) / (m2 - m1);
  }
  return 0.85;
}

export function vo2maxFromPace(distanceM, seconds) {
  const d = num(distanceM);
  const t = num(seconds);
  if (!d || !t || d <= 0 || t <= 0) return null;
  const velocity = d / (t / 60);
  if (velocity < 100 || velocity > 420) return null;
  const vo2AtPace = -4.6 + 0.182258 * velocity + 0.000104 * velocity * velocity;
  const fraction = sustainableFraction(t / 60);
  return { value: r1(vo2AtPace / fraction), velocity: r1(velocity), atPace: r1(vo2AtPace), fraction: r2(fraction), source: 'stima da passo (Daniels)' };
}

/** Previsioni gara con Riegel (esponente 1.06) da una prestazione di riferimento. */
export function racePredictions(reference, targets = DISTANCES) {
  const d1 = num(reference?.distance);
  const t1 = num(reference?.seconds);
  if (!d1 || !t1 || d1 <= 0 || t1 <= 0) return [];
  return targets
    .filter((d) => d >= d1 * 0.5)
    .map((distance) => {
      const seconds = Math.round(t1 * Math.pow(distance / d1, 1.06));
      return { distance, seconds, source: 'stima Riegel 1.06' };
    });
}

/**
 * Analisi completa di un'attività: aggrega stream e riepilogo.
 * Ritorna solo numeri con provenienza dichiarata.
 */
export function activityAnalysis(activity, streams, profile = {}) {
  const s = normalizeStreams(streams);
  const time = s.time || [];
  const watts = s.watts || s.power || [];
  const hr = s.heartrate || s.hr || [];
  const velocity = s.velocity_smooth || s.velocity || [];
  const distance = s.distance || [];
  const cadence = s.cadence || [];
  const weightKg = num(profile.weightKg) || num(activity?.weightKg) || null;
  const sport = String(activity?.sportGroup || '').toLowerCase();
  const isRun = sport.includes('corsa') || /run/i.test(String(activity?.type || ''));
  const isRide = sport.includes('bici') || /ride|cycl/i.test(String(activity?.type || ''));

  const powerBests = watts.length ? bestEfforts(watts, time) : [];
  const avgPower = num(activity?.avgPower) || (watts.length ? r1(watts.reduce((a, v) => a + (num(v) || 0), 0) / watts.length) : null);
  const cp = powerBests.length ? criticalPower(powerBests) : null;
  const dec = decoupling(isRun ? velocity : watts, hr);

  const paceBests = isRun && distance.length ? bestDistanceEfforts(distance, time) : [];
  const ref = paceBests.find((b) => b.distance === 5000) || paceBests[0] || null;

  let vo2 = null;
  if (isRide && powerBests.length && weightKg) {
    const five = powerBests.find((b) => b.seconds === 300);
    if (five) vo2 = vo2maxFromPower(five.value / weightKg);
  }
  if (!vo2 && isRun && ref) vo2 = vo2maxFromPace(ref.distance, ref.seconds);

  const cad = cadence.length ? r1(cadence.reduce((a, v) => a + (num(v) || 0), 0) / cadence.length) : null;

  return {
    activityId: activity?.id || null,
    name: activity?.name || null,
    date: activity?.date || null,
    type: activity?.type || null,
    analyzedAt: new Date().toISOString(),
    durationMin: num(activity?.movingMin) || (time.length ? r1(time[time.length - 1] / 60) : null),
    distanceKm: num(activity?.distanceKm) || (distance.length ? r1(distance[distance.length - 1] / 1000) : null),
    avgPower: r1(avgPower),
    avgHr: num(activity?.avgHr) || (hr.length ? r1(hr.reduce((a, v) => a + (num(v) || 0), 0) / hr.length) : null),
    avgCadence: cad,
    wattsPerKg: avgPower && weightKg ? r2(avgPower / weightKg) : null,
    efficiency: efficiencyFactor(isRun ? velocity.length ? velocity.reduce((a, v) => a + (num(v) || 0), 0) / velocity.length : null : avgPower, activity?.avgHr || (hr.length ? hr.reduce((a, v) => a + (num(v) || 0), 0) / hr.length : null)),
    decoupling: dec,
    powerBests,
    criticalPower: cp,
    paceBests,
    vo2max: vo2,
    racePredictions: ref ? racePredictions(ref) : [],
    source: 'intervals stream'
  };
}

/** Sintesi delle analisi salvate: curva potenza, CP migliore, VO2max e previsioni. */
export function analysisSummary(analyses) {
  const list = Array.isArray(analyses) ? analyses.filter(Boolean) : [];
  const curve = new Map();
  let cp = null;
  let vo2 = null;
  let predictions = [];
  for (const a of list) {
    for (const b of a.powerBests || []) {
      const cur = curve.get(b.seconds);
      if (!cur || b.value > cur) curve.set(b.seconds, b.value);
    }
    if (a.criticalPower && (!cp || a.criticalPower.cp > cp.cp)) cp = { ...a.criticalPower, date: a.date };
    if (a.vo2max && a.vo2max.value && (!vo2 || a.vo2max.value > vo2.value)) vo2 = { ...a.vo2max, date: a.date };
    if (Array.isArray(a.racePredictions) && a.racePredictions.length && a.date > (predictions[0]?.date || '')) {
      predictions = a.racePredictions.map((p) => ({ ...p, date: a.date }));
    }
  }
  return {
    sessions: list.length,
    powerCurve: [...curve.entries()].sort((a, b) => a[0] - b[0]).map(([seconds, value]) => ({ seconds, value })),
    criticalPower: cp,
    vo2max: vo2,
    racePredictions: predictions,
    source: 'analisi stream Intervals'
  };
}
