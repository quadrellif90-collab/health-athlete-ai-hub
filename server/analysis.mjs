// Analisi pura delle attività: stream, best efforts, curva potenza, CP/W', decoupling,
// stima VO2max e previsioni gara. Nessuna rete, nessuno stato: solo matematica testabile.

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const r1 = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10) / 10);
const r2 = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const r0 = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));

const DURATIONS = [5, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600];
const DISTANCES = [1000, 3000, 5000, 10000, 21097];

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
function sampleStep(time) {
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
function efficiencyFactor(effort, hr) {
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

const POWER_ZONE_LIMITS = [55, 75, 90, 105, 120, 150];
const POWER_ZONE_LABELS = ['Recupero attivo', 'Resistenza', 'Tempo', 'Soglia', 'VO2max', 'Anaerobico', 'Neuromuscolare'];
const HR_LTHR_ZONE_LIMITS = [85, 90, 95, 100];
const HR_MAX_ZONE_LIMITS = [60, 70, 80, 90];
const HR_ZONE_LABELS = ['Recupero', 'Aerobico', 'Tempo', 'Soglia', 'VO2max'];

/**
 * Tempo trascorso in ogni zona dai soli campioni reali dello stream.
 * Ogni campione vale la durata reale dello stream tempo (fallback: passo
 * mediano dello stream); i valori non validi vengono saltati.
 */
function zonesFor(values, time, { accept, limits, labels, reference, referenceValue, unit }) {
  const fallback = sampleStep(time);
  const seconds = labels.map(() => 0);
  let activeSec = 0;
  for (let i = 0; i < values.length; i++) {
    const value = num(values[i]);
    if (value === null || !accept(value)) continue;
    const current = i < time.length ? num(time[i]) : null;
    const next = i + 1 < time.length ? num(time[i + 1]) : null;
    const duration = current !== null && next !== null && next > current && next - current <= 60 ? next - current : fallback;
    const pct = (value / referenceValue) * 100;
    let index = limits.findIndex((limit) => pct <= limit);
    if (index === -1) index = limits.length;
    seconds[index] += duration;
    activeSec += duration;
  }
  if (!(activeSec > 0)) return { available: false, reason: 'nessun-campione' };
  return {
    available: true,
    reference,
    referenceValue: r1(referenceValue),
    unit,
    activeSec: Math.round(activeSec),
    activeMin: r1(activeSec / 60),
    zones: labels.map((label, i) => ({
      index: i + 1,
      label,
      seconds: Math.round(seconds[i]),
      minutes: r1(seconds[i] / 60),
      pct: r1((seconds[i] / activeSec) * 100)
    }))
  };
}

/**
 * Tempo per zona di potenza e FC dagli stream misurati: potenza in % dell’FTP
 * del profilo, FC in % dell’LTHR (o della FC massima se manca l’LTHR). I canali
 * assenti restano null; se manca la soglia nel profilo = dati non disponibili.
 */
export function zoneDistribution(rawStreams, profile = {}) {
  const streams = normalizeStreams(rawStreams);
  const time = Array.isArray(streams.time) ? streams.time : [];
  const watts = Array.isArray(streams.watts) ? streams.watts : Array.isArray(streams.power) ? streams.power : [];
  const hr = Array.isArray(streams.heartrate) ? streams.heartrate : Array.isArray(streams.hr) ? streams.hr : [];
  const ftp = num(profile?.ftp);
  const lthr = num(profile?.lthr);
  const hrMax = num(profile?.hrMax);
  const power = watts.length
    ? (ftp > 0
      ? zonesFor(watts, time, { accept: (value) => value >= 0, limits: POWER_ZONE_LIMITS, labels: POWER_ZONE_LABELS, reference: 'FTP', referenceValue: ftp, unit: 'W' })
      : { available: false, reason: 'soglia' })
    : null;
  const heartRate = hr.length
    ? (lthr > 0
      ? zonesFor(hr, time, { accept: (value) => value > 30, limits: HR_LTHR_ZONE_LIMITS, labels: HR_ZONE_LABELS, reference: 'LTHR', referenceValue: lthr, unit: 'bpm' })
      : (hrMax > 0
        ? zonesFor(hr, time, { accept: (value) => value > 30, limits: HR_MAX_ZONE_LIMITS, labels: HR_ZONE_LABELS, reference: 'FC massima', referenceValue: hrMax, unit: 'bpm' })
        : { available: false, reason: 'soglia' }))
    : null;
  if (!power && !heartRate) return null;
  return { power, hr: heartRate, source: 'stream Intervals.icu' };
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
    load: num(activity?.load),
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
    zones: zoneDistribution(s, profile),
    source: 'intervals stream'
  };
}

const COMPARISON_STEP_TYPES = ['warmup', 'work', 'recovery', 'cooldown', 'rest'];
const COMPARISON_TARGET_TYPES = ['power', 'hr', 'pace', 'rpe'];

function expandWorkoutSteps(steps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > 80) return null;
  const normalized = [];
  let totalMinutes = 0;
  for (const step of steps) {
    if (!step || typeof step !== 'object') return null;
    const durationMin = num(step.durationMin);
    if (durationMin === null || durationMin <= 0 || durationMin > 300) return null;
    const repeat = Math.max(1, Math.min(20, Math.round(num(step.repeat) || 1)));
    totalMinutes += durationMin * repeat;
    const target = step.target && typeof step.target === 'object' ? step.target : {};
    normalized.push({
      kind: COMPARISON_STEP_TYPES.includes(step.kind) ? step.kind : 'work',
      label: String(step.label || step.kind || 'Intervallo').slice(0, 60),
      durationMin,
      repeat,
      target: {
        kind: COMPARISON_TARGET_TYPES.includes(target.kind) ? target.kind : null,
        from: num(target.from),
        to: num(target.to) ?? num(target.from)
      }
    });
  }
  if (totalMinutes > 420) return null;

  const expanded = [];
  for (let i = 0; i < normalized.length; i++) {
    const step = normalized[i];
    const recovery = normalized[i + 1];
    if (step.kind === 'work' && step.repeat > 1 && recovery?.kind === 'recovery' && recovery.repeat === step.repeat - 1) {
      for (let repetition = 1; repetition <= step.repeat; repetition++) {
        expanded.push({ ...step, repetition, repetitions: step.repeat });
        if (repetition < step.repeat) expanded.push({ ...recovery, repetition, repetitions: recovery.repeat });
      }
      i += 1;
    } else {
      for (let repetition = 1; repetition <= step.repeat; repetition++) {
        expanded.push({ ...step, repetition, repetitions: step.repeat });
      }
    }
    if (expanded.length > 240) return null;
  }
  return expanded;
}

function averageStream(values, start, end, accept) {
  if (!Array.isArray(values)) return null;
  let sum = 0;
  let count = 0;
  for (let i = start; i < end && i < values.length; i++) {
    const value = num(values[i]);
    if (value !== null && accept(value)) { sum += value; count += 1; }
  }
  return count ? sum / count : null;
}

function targetDifference(actual, target, scale = 1) {
  if (actual === null || target.kind === null) return null;
  const values = [target.from, target.to].filter((value) => value !== null).map((value) => value * scale);
  if (!values.length) return null;
  return r1(actual - (Math.min(...values) + Math.max(...values)) / 2);
}

/** Fascia del target in unità del canale, solo dove esiste la soglia di riferimento. */
function targetBand(target, ftp, lthr) {
  if (!target.kind) return null;
  const values = [target.from, target.to].filter((value) => value !== null);
  if (!values.length) return null;
  if (target.kind === 'power' && ftp > 0) {
    return { series: 'power', low: r0((Math.min(...values) * ftp) / 100), high: r0((Math.max(...values) * ftp) / 100), unit: 'W', baseline: `FTP ${ftp} W` };
  }
  if (target.kind === 'hr' && lthr > 0) {
    return { series: 'hr', low: r0((Math.min(...values) * lthr) / 100), high: r0((Math.max(...values) * lthr) / 100), unit: 'bpm', baseline: `LTHR ${lthr} bpm` };
  }
  if (target.kind === 'pace') {
    return { series: 'pace', low: Math.min(...values), high: Math.max(...values), unit: 's/km', baseline: 'passo pianificato' };
  }
  return null;
}

/** Confronta ogni intervallo pianificato con le finestre temporali degli stream registrati. */
export function compareWorkoutSteps(steps, rawStreams, profile = {}, activity = {}) {
  const plan = expandWorkoutSteps(steps);
  const streams = normalizeStreams(rawStreams);
  const times = Array.isArray(streams.time) ? streams.time.map(num) : [];
  if (!plan || times.length < 2 || times.some((value) => value === null)) return null;
  for (let i = 1; i < times.length; i++) if (times[i] < times[i - 1]) return null;

  const watts = streams.watts || streams.power || [];
  const hr = streams.heartrate || streams.hr || [];
  const velocity = streams.velocity_smooth || streams.velocity || [];
  const distance = streams.distance || [];
  const cadence = streams.cadence || [];
  const sampleSeconds = sampleStep(times);
  const firstTime = times[0];
  const recordedUntil = times[times.length - 1] + sampleSeconds;
  const isRun = /run|corsa/i.test(`${activity.sportGroup || ''} ${activity.type || ''}`);
  const units = { cadence: isRun ? 'passi/min' : 'rpm', speed: 'km/h' };
  const intervals = [];
  const workSlices = [];
  let elapsed = 0;
  let streamIndex = 0;

  for (const step of plan) {
    const durationSeconds = step.durationMin * 60;
    const startSeconds = firstTime + elapsed;
    const endSeconds = startSeconds + durationSeconds;
    while (streamIndex < times.length && times[streamIndex] < startSeconds) streamIndex += 1;
    const startIndex = streamIndex;
    while (streamIndex < times.length && times[streamIndex] < endSeconds) streamIndex += 1;
    const endIndex = streamIndex;
    const coveredSeconds = Math.max(0, Math.min(endSeconds, recordedUntil) - Math.max(startSeconds, firstTime));
    const coverage = Math.max(0, Math.min(1, coveredSeconds / durationSeconds));
    const status = coverage >= 0.8 ? 'completed' : coverage >= 0.2 ? 'partial' : 'missed';
    const avgPower = r1(averageStream(watts, startIndex, endIndex, (value) => value >= 0));
    const avgHr = r1(averageStream(hr, startIndex, endIndex, (value) => value > 30));
    const avgVelocity = averageStream(velocity, startIndex, endIndex, (value) => value > 0);
    const avgCadence = r0(averageStream(cadence, startIndex, endIndex, (value) => value > 0));
    let avgPaceSecPerKm = avgVelocity ? Math.round(1000 / avgVelocity) : null;
    let avgSpeedKmh = avgVelocity ? r1(avgVelocity * 3.6) : null;
    if (avgPaceSecPerKm === null && Array.isArray(distance) && endIndex - startIndex > 1) {
      const distanceStart = num(distance[startIndex]);
      const distanceEnd = num(distance[Math.min(endIndex - 1, distance.length - 1)]);
      const seconds = times[endIndex - 1] - times[startIndex];
      if (distanceStart !== null && distanceEnd > distanceStart && seconds > 0) {
        avgPaceSecPerKm = Math.round((1000 * seconds) / (distanceEnd - distanceStart));
        avgSpeedKmh = avgSpeedKmh === null ? r1(((distanceEnd - distanceStart) / seconds) * 3.6) : avgSpeedKmh;
      }
    }
    const target = step.target;
    const ftp = num(profile.ftp);
    const lthr = num(profile.lthr);
    const differences = {
      powerW: target.kind === 'power' && ftp > 0 ? targetDifference(avgPower, target, ftp / 100) : null,
      paceSecPerKm: target.kind === 'pace' ? targetDifference(avgPaceSecPerKm, target) : null,
      hrBpm: target.kind === 'hr' && lthr > 0 ? targetDifference(avgHr, target, lthr / 100) : null
    };
    const band = targetBand(target, ftp, lthr);
    intervals.push({
      index: intervals.length + 1,
      kind: step.kind,
      label: step.repetitions > 1 ? `${step.label} · ${step.repetition}/${step.repetitions}` : step.label,
      durationSec: Math.round(durationSeconds),
      startSec: Math.round(elapsed),
      endSec: Math.round(elapsed + durationSeconds),
      coveragePct: Math.round(coverage * 100),
      status,
      target: { ...target, unit: target.kind === 'power' ? '% FTP' : target.kind === 'hr' ? '% LTHR' : target.kind === 'pace' ? 's/km' : target.kind === 'rpe' ? 'RPE' : null },
      chartTarget: band,
      actual: { avgPower, avgPaceSecPerKm, avgHr, avgCadence, avgSpeedKmh },
      differences
    });
    if (step.kind === 'work') workSlices.push({ startIndex, endIndex, coveredSeconds, durationSeconds });
    elapsed += durationSeconds;
  }

  const drift = decoupling(isRun ? velocity : watts, hr);
  return {
    intervals,
    repetitions: repetitionGroups(plan, intervals),
    workSummary: workSessionSummary(workSlices, { watts, hr, velocity, times, distance, isRun }),
    units,
    decoupling: drift,
    timeline: streamTimeline({ times, watts, hr, velocity, firstTime, recordedUntil, sampleSeconds }),
    source: { planned: 'workout pianificato', actual: 'stream Intervals' }
  };
}

/**
 * Totali della seduta sui soli intervalli di lavoro: tempo misurato, medie
 * ponderate per campione e deriva calcolata sugli stessi tratti.
 */
function workSessionSummary(slices, { watts, hr, velocity, times, distance, isRun }) {
  const covered = slices.filter((slice) => slice.endIndex > slice.startIndex
    && slice.coveredSeconds > 0
    && slice.coveredSeconds / slice.durationSeconds >= 0.2);
  if (!covered.length) return null;
  const pick = (values) => covered.flatMap((slice) => {
    const out = [];
    for (let i = slice.startIndex; i < slice.endIndex; i++) out.push(values[i]);
    return out;
  });
  const workTimeSec = Math.round(covered.reduce((sum, slice) => sum + slice.coveredSeconds, 0));
  const avgPower = r1(averageStream(pick(watts), 0, Infinity, (value) => value >= 0));
  const avgHr = r1(averageStream(pick(hr), 0, Infinity, (value) => value > 30));
  const avgVelocity = averageStream(pick(velocity), 0, Infinity, (value) => value > 0);
  let avgPaceSecPerKm = avgVelocity ? Math.round(1000 / avgVelocity) : null;
  if (avgPaceSecPerKm === null && Array.isArray(distance)) {
    let distanceSum = 0;
    let secondsSum = 0;
    for (const slice of covered) {
      if (slice.endIndex - slice.startIndex < 2) continue;
      const start = num(distance[slice.startIndex]);
      const end = num(distance[Math.min(slice.endIndex - 1, distance.length - 1)]);
      const seconds = times[slice.endIndex - 1] - times[slice.startIndex];
      if (start !== null && end > start && seconds > 0) { distanceSum += end - start; secondsSum += seconds; }
    }
    if (distanceSum > 0 && secondsSum > 0) avgPaceSecPerKm = Math.round((1000 * secondsSum) / distanceSum);
  }
  const workWatts = pick(watts);
  const workHr = pick(hr);
  const workVelocity = pick(velocity);
  const plannedWorkSec = Math.round(slices.reduce((sum, slice) => sum + (num(slice.durationSeconds) || 0), 0));
  const plannedWorkMin = Math.round(plannedWorkSec / 60);
  const measuredWorkMin = Math.round(workTimeSec / 60);
  return {
    workCount: covered.length,
    workTimeSec,
    plannedWorkSec,
    plannedWorkMin,
    measuredWorkMin,
    reachedPlanned: measuredWorkMin >= plannedWorkMin,
    avgPower,
    avgHr,
    avgPaceSecPerKm,
    decoupling: decoupling(isRun ? workVelocity : workWatts, workHr),
    source: 'stream Intervals'
  };
}

const REPETITION_METRICS = [
  { key: 'power', source: 'avgPower' },
  { key: 'pace', source: 'avgPaceSecPerKm' },
  { key: 'hr', source: 'avgHr' }
];

/**
 * Raggruppa le ripetizioni consecutive dello stesso intervallo di lavoro e
 * misura la variazione di ogni ripetizione rispetto alla prima.
 * Le metriche senza alcun valore misurato non compaiono nel gruppo.
 */
const REPETITION_BREAKS = ['warmup', 'cooldown', 'rest'];

function repetitionGroups(plan, intervals) {
  const groups = [];
  let current = null;
  plan.forEach((step, i) => {
    const interval = intervals[i];
    if (!interval) return;
    if (REPETITION_BREAKS.includes(step.kind)) { current = null; return; }
    if (step.kind === 'work' && step.repetitions > 1) {
      if (!current || current.label !== step.label) {
        current = { label: step.label, target: interval.target, total: step.repetitions, rows: [] };
        groups.push(current);
      }
      current.rows.push({
        repetition: step.repetition,
        intervalIndex: interval.index,
        status: interval.status,
        actual: { ...interval.actual }
      });
    }
  });

  return groups
    .filter((group) => group.rows.length > 1)
    .map((group) => {
      const first = group.rows[0].actual;
      const rows = group.rows.map((row, index) => ({
        ...row,
        changeFromFirst: index === 0 ? null : {
          powerW: nullableDelta(row.actual.avgPower, first.avgPower, r1),
          paceSecPerKm: nullableDelta(row.actual.avgPaceSecPerKm, first.avgPaceSecPerKm, r0),
          hrBpm: nullableDelta(row.actual.avgHr, first.avgHr, r1)
        }
      }));
      const metrics = REPETITION_METRICS
        .filter((metric) => rows.some((row) => row.actual[metric.source] !== null))
        .map((metric) => metric.key);
      return {
        label: group.label,
        target: group.target,
        repetitionsCount: group.total,
        metrics,
        rows
      };
    })
    .filter((group) => group.metrics.length > 0);
}

function nullableDelta(value, base, round) {
  if (value === null || base === null) return null;
  return round(value - base);
}

/**
 * Serie temporali ridotte per il grafico: solo i canali presenti negli stream,
 * tempi relativi all'inizio della registrazione.
 */
function streamTimeline({ times, watts, hr, velocity, firstTime, recordedUntil, sampleSeconds }) {
  const durationSec = Math.round(Math.max(0, recordedUntil - firstTime));
  const series = [];
  if (watts.length) series.push('power');
  if (velocity.length) series.push('pace');
  if (hr.length) series.push('hr');
  if (!series.length || durationSec <= 0) return null;
  const every = Math.max(1, Math.ceil(durationSec / 240 / Math.max(sampleSeconds, 1)));
  const points = [];
  for (let i = 0; i < times.length; i += every) {
    const t = times[i] - firstTime;
    if (t < 0 || t > durationSec) continue;
    const point = { t: Math.round(t) };
    const w = num(watts[i]);
    if (w !== null && w >= 0) point.power = r1(w);
    const v = num(velocity[i]);
    if (v > 0) point.paceSecPerKm = Math.round(1000 / v);
    const h = num(hr[i]);
    if (h > 30) point.hr = r1(h);
    if (point.power !== undefined || point.paceSecPerKm !== undefined || point.hr !== undefined) points.push(point);
  }
  return { durationSec, series, points, source: 'stream Intervals' };
}

const INSTANCE_METRICS = [
  { key: 'power', field: 'avgPower', change: 'powerW', round: r1 },
  { key: 'pace', field: 'avgPaceSecPerKm', change: 'paceSecPerKm', round: r0 },
  { key: 'hr', field: 'avgHr', change: 'hrBpm', round: r1 }
];

/**
 * Confronta due esecuzioni dello stesso workout pianificato: per ogni intervallo
 * la differenza rispetto all’istanza precedente, solo dove entrambe le attività
 * hanno il dato misurato.
 */
export function compareActivityInstances(current, earlier) {
  const now = Array.isArray(current?.intervals) ? current.intervals : [];
  const before = Array.isArray(earlier?.intervals) ? earlier.intervals : [];
  if (!now.length || !before.length) return null;
  const count = Math.min(now.length, before.length);
  const intervals = [];
  for (let i = 0; i < count; i++) {
    const a = now[i];
    const b = before[i];
    const changes = {};
    for (const metric of INSTANCE_METRICS) {
      const left = a.actual?.[metric.field] ?? null;
      const right = b.actual?.[metric.field] ?? null;
      changes[metric.change] = left === null || right === null ? null : metric.round(left - right);
    }
    intervals.push({
      index: a.index,
      kind: a.kind,
      label: a.label,
      target: a.target,
      current: { ...a.actual },
      earlier: { ...b.actual },
      changes
    });
  }
  const metrics = INSTANCE_METRICS
    .filter((metric) => intervals.some((row) => row.current[metric.field] !== null && row.earlier[metric.field] !== null))
    .map((metric) => metric.key);
  const currentPct = num(current?.decoupling?.pct);
  const earlierPct = num(earlier?.decoupling?.pct);
  const decoupling = currentPct === null || earlierPct === null
    ? null
    : { currentPct, earlierPct, changePct: r1(currentPct - earlierPct) };
  return {
    intervals,
    metrics,
    aligned: now.length === before.length,
    decoupling,
    source: { current: 'stream Intervals', earlier: 'stream Intervals' }
  };
}

/**
 * Un best effort batte il record personale salvato per la stessa durata o
 * distanza: più watt per la potenza, meno secondi per il passo.
 */
export function beatsPersonalRecord(metric, record, value) {
  const stored = num(record?.value);
  const candidate = num(value);
  if (stored === null || candidate === null || stored <= 0 || candidate <= 0) return false;
  return metric === 'pace' ? candidate < stored : candidate > stored;
}

/** Stato di un best effort rispetto ai record salvati: marcato, battuto o assente. */
function personalRecordState(records, metric, key, value, activityId) {
  const record = (Array.isArray(records) ? records : [])
    .find((item) => item && item.metric === metric && num(item.key) === num(key));
  if (!record) return { hasRecord: false, isRecord: false, beaten: false };
  const sameActivity = !!activityId && record.activityId === activityId;
  const isRecord = sameActivity && num(record.value) === num(value);
  return { hasRecord: true, isRecord, beaten: !isRecord && beatsPersonalRecord(metric, record, value) };
}

/** Aggiunge a una tabella di best effort lo stato del record per ogni riga. */
export function withPersonalRecordFlags(records, rows, metric, keyField) {
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    ...row,
    pr: personalRecordState(records, metric, row[keyField], row.value, row.activityId)
  }));
}

function measuredNote(actual, units) {
  const parts = [];
  if (actual.avgPower != null) parts.push(`potenza ${r1(actual.avgPower)} W`);
  if (actual.avgHr != null) parts.push(`FC ${r1(actual.avgHr)} bpm`);
  if (actual.avgPaceSecPerKm != null) {
    const s = Math.round(actual.avgPaceSecPerKm);
    parts.push(`passo ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}/km`);
  }
  if (actual.avgSpeedKmh != null) parts.push(`velocità ${r1(actual.avgSpeedKmh)} km/h`);
  if (actual.avgCadence != null) parts.push(`cadenza ${r0(actual.avgCadence)} ${units?.cadence || 'rpm'}`);
  return parts.length ? `Misurato: ${parts.join(' · ')}`.slice(0, 120) : null;
}

/** Target in unità della seduta a partire dalla media misurata, se esiste. */
function measuredTarget(target, actual, profile) {
  const ftp = num(profile?.ftp);
  const lthr = num(profile?.lthr);
  if (target.kind === 'power' && ftp > 0 && actual.avgPower != null) {
    const pct = r1((actual.avgPower / ftp) * 100);
    return pct !== null && pct > 0 ? { kind: 'power', from: pct, to: pct } : null;
  }
  if (target.kind === 'hr' && lthr > 0 && actual.avgHr != null) {
    const pct = r1((actual.avgHr / lthr) * 100);
    return pct !== null && pct > 0 ? { kind: 'hr', from: pct, to: pct } : null;
  }
  if (target.kind === 'pace' && actual.avgPaceSecPerKm != null) {
    const pace = Math.round(actual.avgPaceSecPerKm);
    return pace > 0 ? { kind: 'pace', from: pace, to: pace } : null;
  }
  return null;
}

/**
 * Trasforma un confronto a intervalli in una seduta riutilizzabile: durate e
 * target pianificati restano, le medie misurate finiscono nelle note del passo.
 * Con adoptMeasured il target diventa la media misurata, dove esiste.
 */
export function measuredWorkoutTemplate(comparison, activity = {}, options = {}) {
  const intervals = Array.isArray(comparison?.intervals) ? comparison.intervals : [];
  if (!intervals.length) return null;
  const profile = options.profile || {};
  const steps = intervals.map((interval) => {
    const planned = interval.target && COMPARISON_TARGET_TYPES.includes(interval.target.kind)
      ? { kind: interval.target.kind, from: interval.target.from ?? null, to: interval.target.to ?? interval.target.from ?? null }
      : { kind: 'power', from: null, to: null };
    const adopted = options.adoptMeasured ? measuredTarget(planned, interval.actual || {}, profile) : null;
    return {
      kind: COMPARISON_STEP_TYPES.includes(interval.kind) ? interval.kind : 'work',
      label: String(interval.label || interval.kind || 'Intervallo').slice(0, 60),
      durationMin: Math.max(0.5, Math.round((interval.durationSec / 60) * 10) / 10),
      repeat: 1,
      target: adopted || planned,
      note: measuredNote(interval.actual || {}, comparison.units)
    };
  });
  const baseName = String(comparison.workoutName || activity.name || 'Seduta').trim().slice(0, 80);
  const date = String(activity.date || '').slice(0, 10);
  return {
    name: `${baseName} · seduta${date ? ` ${date}` : ''}`.slice(0, 120),
    type: String(activity.type || 'Ride').slice(0, 40),
    notes: options.adoptMeasured
      ? 'Template creato dalle medie misurate degli intervalli negli stream Intervals; i target sono quelli misurati.'
      : 'Template creato dalle medie misurate degli intervalli negli stream Intervals.',
    steps
  };
}

function median(values) {
  const sorted = values.filter((value) => value !== null && Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Confronta la seduta con la mediana delle ultime 4 attività simili già
 * analizzate: solo valori misurati presenti negli stream, nessuna stima.
 */
export function recentMedianComparison(analyses, current) {
  const sport = String(current?.type || '').toLocaleLowerCase();
  const date = String(current?.date || '');
  if (!date) return null;
  const similar = (Array.isArray(analyses) ? analyses : [])
    .filter((a) => a && a.activityId !== current.activityId)
    .filter((a) => String(a.date || '') < date)
    .filter((a) => !sport || String(a.type || '').toLocaleLowerCase() === sport)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 4);
  if (similar.length < 2) return null;
  const currentWork = num(current?.workSummary?.avgPower);
  const currentPct = num(current?.decoupling?.pct);
  const powerValues = similar.map((a) => num(a.workSummary?.avgPower)).filter((value) => value !== null);
  const decouplingValues = similar.map((a) => num(a.decoupling?.pct)).filter((value) => value !== null);
  const powerMedian = median(powerValues);
  const decouplingMedian = median(decouplingValues);
  return {
    compared: similar.map((a) => ({ activityId: a.activityId, date: a.date, name: a.name })),
    powerW: currentWork !== null && powerMedian !== null ? r1(currentWork - powerMedian) : null,
    powerMedian: r1(powerMedian),
    powerCurrent: currentWork === null ? null : r1(currentWork),
    decouplingPct: currentPct !== null && decouplingMedian !== null ? r1(currentPct - decouplingMedian) : null,
    decouplingMedian: r1(decouplingMedian),
    decouplingCurrent: currentPct === null ? null : r1(currentPct),
    fatigue: fatigueNote(currentWork, powerMedian),
    source: 'stream Intervals'
  };
}

/**
 * Avviso di fatica: scatta solo se la potenza media di lavoro misurata è più
 * dell’8% sotto la mediana recente. Nessun calcolo senza entrambi i valori.
 */
export function fatigueNote(currentPower, medianPower) {
  const current = num(currentPower);
  const baseline = num(medianPower);
  if (current === null || baseline === null || baseline <= 0 || current <= 0) return null;
  const pct = r1(((current - baseline) / baseline) * 100);
  if (pct === null || pct >= -8) return null;
  return {
    lowPower: true,
    pctBelow: r1(Math.abs(pct)),
    deltaW: r1(current - baseline),
    medianPower: r1(baseline),
    currentPower: r1(current)
  };
}

/** Mediana stagionale della potenza media di lavoro misurata nelle analisi salvate. */
export function seasonMedianWorkPower(analyses) {
  const values = (Array.isArray(analyses) ? analyses : [])
    .map((a) => num(a?.stepComparison?.workSummary?.avgPower))
    .filter((value) => value !== null && value > 0);
  return values.length ? median(values) : null;
}

/**
 * Conta le sedute analizzate nel periodo il cui lavoro misurato è più dell’8%
 * sotto la mediana stagionale, con la stessa logica del badge di fatica. Entrano
 * solo le sedute con stream (potenza di lavoro misurata), nessuna stima.
 */
export function lowPowerSessionCount(analyses, seasonMedian, from = null, to = null) {
  const list = (Array.isArray(analyses) ? analyses : [])
    .filter(Boolean)
    .filter((a) => (!from && !to) || (a.date && (!from || String(a.date) >= from) && (!to || String(a.date) <= to)));
  const measured = list.filter((a) => {
    const value = num(a?.stepComparison?.workSummary?.avgPower);
    return value !== null && value > 0;
  });
  const flagged = measured.filter((a) => fatigueNote(a?.stepComparison?.workSummary?.avgPower, seasonMedian)?.lowPower === true);
  return { flagged: flagged.length, total: measured.length };
}

/**
 * Cerca l’esecuzione precedente più vicina dello stesso workout pianificato
 * tra le analisi già salvate, solo con confronto a intervalli disponibile.
 */
export function earlierWorkoutInstance(analyses, current) {
  const name = String(current?.stepComparison?.workoutName || '').trim().toLocaleLowerCase();
  const date = String(current?.date || '');
  if (!name || !date) return null;
  return (Array.isArray(analyses) ? analyses : [])
    .filter((a) => a && a.activityId !== current.activityId)
    .filter((a) => String(a.date || '') < date)
    .filter((a) => String(a.stepComparison?.workoutName || '').trim().toLocaleLowerCase() === name)
    .filter((a) => Array.isArray(a.stepComparison?.intervals) && a.stepComparison.intervals.length > 0)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null;
}

/**
 * Best misurato per ciascun intervallo di lavoro completato, confrontato con
 * le altre esecuzioni analizzate dello stesso workout. Usa solo stream reali.
 */
export function completedIntervalBests(analyses, current) {
  const workoutName = String(current?.stepComparison?.workoutName || '').trim();
  const normalizedName = workoutName.toLocaleLowerCase();
  const currentId = String(current?.activityId ?? '');
  const currentIntervals = Array.isArray(current?.stepComparison?.intervals) ? current.stepComparison.intervals : [];
  if (!normalizedName || !currentId || !currentIntervals.length) return null;

  const histories = new Map();
  for (const analysis of Array.isArray(analyses) ? analyses : []) {
    if (!analysis || String(analysis.activityId ?? '') === currentId) continue;
    if (String(analysis.stepComparison?.workoutName || '').trim().toLocaleLowerCase() !== normalizedName) continue;
    for (const interval of Array.isArray(analysis.stepComparison?.intervals) ? analysis.stepComparison.intervals : []) {
      if (interval?.kind !== 'work' || interval.status !== 'completed' || !Number.isFinite(Number(interval.index))) continue;
      const index = Number(interval.index);
      if (!histories.has(index)) histories.set(index, []);
      histories.get(index).push({ analysis, interval });
    }
  }

  const sourceFor = (analysis) => ({
    activityId: String(analysis.activityId ?? ''),
    date: analysis.date ? String(analysis.date).slice(0, 10) : null,
    name: analysis.name || null,
    source: 'stream Intervals'
  });
  const bestFor = (candidates, field, higherIsBetter) => {
    let best = null;
    for (const candidate of candidates) {
      const value = num(candidate.interval.actual?.[field]);
      if (value === null || value <= 0) continue;
      const newer = String(candidate.analysis.date || '') > String(best?.source.date || '');
      if (!best || (higherIsBetter ? value > best.value : value < best.value) || (value === best.value && newer)) {
        best = { value, source: sourceFor(candidate.analysis) };
      }
    }
    return best;
  };

  const intervals = currentIntervals
    .filter((interval) => interval?.kind === 'work' && interval.status === 'completed')
    .map((interval) => {
      const candidates = histories.get(Number(interval.index)) || [];
      const currentPower = num(interval.actual?.avgPower);
      const currentPace = num(interval.actual?.avgPaceSecPerKm);
      const bestPower = bestFor(candidates, 'avgPower', true);
      const bestPace = bestFor(candidates, 'avgPaceSecPerKm', false);
      const power = currentPower === null || !bestPower ? null : {
        current: currentPower,
        best: bestPower.value,
        delta: r1(currentPower - bestPower.value),
        bestSource: bestPower.source
      };
      const pace = currentPace === null || currentPace <= 0 || !bestPace ? null : {
        current: currentPace,
        best: bestPace.value,
        delta: r0(currentPace - bestPace.value),
        bestSource: bestPace.source
      };
      return power || pace ? { index: interval.index, label: interval.label, power, pace } : null;
    })
    .filter(Boolean);

  if (!intervals.length) return null;
  return {
    workoutName,
    currentSource: sourceFor(current),
    intervals,
    source: 'stream Intervals'
  };
}

/** Serie misurate per ciascun intervallo di lavoro, fino alle 8 esecuzioni prima della selezionata. */
export function workoutIntervalPerformanceTrend(analyses, current) {
  const workoutName = String(current?.stepComparison?.workoutName || '').trim();
  const normalizedName = workoutName.toLocaleLowerCase();
  const currentId = String(current?.activityId ?? '');
  const currentDate = String(current?.date || '').slice(0, 10);
  if (!normalizedName || !currentId || !currentDate) return null;

  const matching = (Array.isArray(analyses) ? analyses : [])
    .filter((analysis) => analysis && String(analysis.stepComparison?.workoutName || '').trim().toLocaleLowerCase() === normalizedName)
    .filter((analysis) => String(analysis.date || '').slice(0, 10) && String(analysis.date).slice(0, 10) <= currentDate);
  const previous = matching
    .filter((analysis) => String(analysis.activityId ?? '') !== currentId)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.activityId).localeCompare(String(b.activityId)));
  const executions = [...previous.slice(-7), current];
  const sourceFor = (analysis) => ({
    activityId: String(analysis.activityId ?? ''),
    date: analysis.date ? String(analysis.date).slice(0, 10) : null,
    name: analysis.name || null,
    source: 'stream Intervals'
  });
  const intervals = (Array.isArray(current.stepComparison?.intervals) ? current.stepComparison.intervals : [])
    .filter((interval) => interval?.kind === 'work' && Number.isFinite(Number(interval.index)))
    .map((selectedInterval) => {
      const points = executions.flatMap((analysis) => {
        const interval = (Array.isArray(analysis.stepComparison?.intervals) ? analysis.stepComparison.intervals : [])
          .find((row) => row?.kind === 'work' && Number(row.index) === Number(selectedInterval.index));
        if (!interval) return [];
        const power = num(interval.actual?.avgPower);
        const rawPace = num(interval.actual?.avgPaceSecPerKm);
        const pace = rawPace !== null && rawPace > 0 ? rawPace : null;
        if (power === null && pace === null) return [];
        return [{ ...sourceFor(analysis), power, pace }];
      });
      return points.length ? { index: selectedInterval.index, label: selectedInterval.label, points } : null;
    })
    .filter(Boolean);
  return intervals.length ? { workoutName, source: 'stream Intervals', intervals } : null;
}

/** Riepilogo degli esiti degli intervalli di lavoro nelle ultime otto analisi comparabili. */
export function workoutCompletionConsistency(analyses, current) {
  const workoutName = String(current?.stepComparison?.workoutName || '').trim();
  const normalizedName = workoutName.toLocaleLowerCase();
  const currentId = String(current?.activityId ?? '');
  const currentDate = String(current?.date || '').slice(0, 10);
  const currentIntervals = current?.stepComparison?.intervals;
  if (!normalizedName || !currentId || !currentDate || !Array.isArray(currentIntervals)) return null;

  const previous = (Array.isArray(analyses) ? analyses : [])
    .filter((analysis) => analysis && String(analysis.stepComparison?.workoutName || '').trim().toLocaleLowerCase() === normalizedName)
    .filter((analysis) => Array.isArray(analysis.stepComparison?.intervals))
    .filter((analysis) => String(analysis.date || '').slice(0, 10) && String(analysis.date).slice(0, 10) <= currentDate)
    .filter((analysis) => String(analysis.activityId ?? '') !== currentId)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.activityId).localeCompare(String(a.activityId)));
  const executions = [...previous.slice(0, 7), current];
  const counts = { completed: 0, partial: 0, missed: 0 };

  for (const analysis of executions) {
    for (const interval of analysis.stepComparison.intervals) {
      if (interval?.kind !== 'work' || !Object.prototype.hasOwnProperty.call(counts, interval.status)) continue;
      counts[interval.status] += 1;
    }
  }

  const totalWorkIntervals = counts.completed + counts.partial + counts.missed;
  if (!totalWorkIntervals) return null;
  const distribution = (count) => ({
    count,
    percentage: Math.round((count / totalWorkIntervals) * 1000) / 10
  });
  return {
    workoutName,
    sampleSize: executions.length,
    totalWorkIntervals,
    counts: {
      completed: distribution(counts.completed),
      partial: distribution(counts.partial),
      missed: distribution(counts.missed)
    },
    source: 'stream Intervals'
  };
}

/** Mese corrente in formato AAAA-MM (ora locale). */
function currentMonth(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Carico totale per mese dalle sole attività analizzate: sei mesi consecutivi
 * che finiscono nel mese indicato. Saltate le analisi senza carico salvato.
 */
export function monthlyLoadBars(analyses, monthRef = currentMonth()) {
  const list = Array.isArray(analyses) ? analyses.filter(Boolean) : [];
  const [year, month] = String(monthRef).split('-').map(Number);
  if (!year || !month) return [];
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    months.push({ month: d.toISOString().slice(0, 7), load: 0, activities: 0 });
  }
  const byMonth = new Map(months.map((entry) => [entry.month, entry]));
  for (const a of list) {
    const bucket = byMonth.get(String(a.date || '').slice(0, 7));
    const load = num(a.load);
    if (!bucket || load === null || load < 0) continue;
    bucket.load += load;
    bucket.activities += 1;
  }
  for (const entry of months) entry.load = Math.round(entry.load);
  return months;
}

/** Inizio settimana (lunedì) in formato AAAA-MM-GG per una data ISO. */
function weekStart(isoDay) {
  const d = new Date(`${isoDay}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const weekday = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - weekday);
  return d.toISOString().slice(0, 10);
}

/**
 * Potenza media di lavoro misurata per settimana (ultime 12, lunedì→domenica)
 * dalle sole attività analizzate che hanno quel dato negli stream.
 */
export function weeklyWorkPowerTrend(analyses, today = new Date().toISOString().slice(0, 10)) {
  const list = Array.isArray(analyses) ? analyses.filter(Boolean) : [];
  const end = weekStart(String(today).slice(0, 10));
  if (!end) return [];
  const startDate = new Date(`${end}T12:00:00Z`);
  const weeks = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(startDate.getTime() - i * 7 * 86400000);
    weeks.push({ week: d.toISOString().slice(0, 10), avgPower: null, activities: 0 });
  }
  const byWeek = new Map(weeks.map((entry) => [entry.week, entry]));
  const sums = new Map();
  for (const a of list) {
    const power = num(a?.stepComparison?.workSummary?.avgPower);
    if (power === null || power <= 0) continue;
    const wk = weekStart(String(a.date || '').slice(0, 10));
    const bucket = wk ? byWeek.get(wk) : null;
    if (!bucket) continue;
    bucket.activities += 1;
    const acc = sums.get(wk) || { sum: 0, count: 0 };
    acc.sum += power;
    acc.count += 1;
    sums.set(wk, acc);
  }
  for (const entry of weeks) {
    const acc = sums.get(entry.week);
    entry.avgPower = acc ? r1(acc.sum / acc.count) : null;
  }
  return weeks;
}

/** Carico settimanale registrato nelle attività analizzate, limitato al periodo e alle ultime 12 settimane. */
export function weeklyLoadBars(analyses, from = null, to = null, today = new Date().toISOString().slice(0, 10)) {
  const endDate = String(to || today).slice(0, 10);
  const endWeek = weekStart(endDate);
  const fromDate = from ? String(from).slice(0, 10) : null;
  const fromWeek = fromDate ? weekStart(fromDate) : null;
  if (!endWeek || (fromDate && (!fromWeek || fromDate > endDate))) return [];

  const firstDate = new Date(`${endWeek}T12:00:00Z`);
  firstDate.setUTCDate(firstDate.getUTCDate() - 11 * 7);
  const firstWeek = firstDate.toISOString().slice(0, 10);
  const startWeek = fromWeek && fromWeek > firstWeek ? fromWeek : firstWeek;
  const end = new Date(`${endWeek}T12:00:00Z`);
  const weeks = [];
  for (let date = new Date(`${startWeek}T12:00:00Z`); date <= end; date.setUTCDate(date.getUTCDate() + 7)) {
    weeks.push({ week: date.toISOString().slice(0, 10), load: 0, activities: 0 });
  }

  const byWeek = new Map(weeks.map((entry) => [entry.week, entry]));
  const list = Array.isArray(analyses) ? analyses : [];
  for (const activity of list) {
    if (!activity) continue;
    const date = String(activity.date || '').slice(0, 10);
    const load = num(activity.load);
    if (!date || date < (fromDate || '') || date > endDate || load === null || load < 0) continue;
    const week = weekStart(date);
    const bucket = week ? byWeek.get(week) : null;
    if (!bucket) continue;
    bucket.load += load;
    bucket.activities += 1;
  }
  for (const week of weeks) week.load = Math.round(week.load);
  return weeks;
}

/**
 * Best effort per durata e distanza entro un intervallo di date (incluse),
 * calcolati dalle sole analisi di quel periodo.
 */
export function bestEffortTables(analyses, from = null, to = null) {
  const list = (Array.isArray(analyses) ? analyses : [])
    .filter((a) => a && a.date && (!from || String(a.date) >= from) && (!to || String(a.date) <= to));
  const summary = analysisSummary(list, currentMonth(), new Date().toISOString().slice(0, 10));
  return { powerBests: summary.powerBests, paceBests: summary.paceBests };
}

/**
 * Confronta i best effort del periodo scelto con quelli fuori dal periodo:
 * solo valori misurati già salvati nelle analisi, con variazione assoluta e
 * percentuale dove entrambi i lati hanno un valore.
 */
export function bestEffortRangeComparison(analyses, from = null, to = null) {
  if (!from && !to) return null;
  const list = (Array.isArray(analyses) ? analyses : []).filter((a) => a && a.date);
  const within = (date) => (!from || String(date) >= from) && (!to || String(date) <= to);
  const inside = bestEffortTables(list.filter((a) => within(a.date)), null, null);
  const outside = bestEffortTables(list.filter((a) => !within(a.date)), null, null);

  const merge = (inRows, outRows, keyField, valueField) => {
    const rows = new Map();
    for (const row of inRows) rows.set(row[keyField], { key: row[keyField], inRange: num(row[valueField]) });
    for (const row of outRows) {
      const current = rows.get(row[keyField]) || { key: row[keyField], inRange: null };
      current.outRange = num(row[valueField]);
      rows.set(row[keyField], current);
    }
    return [...rows.values()]
      .map((row) => {
        const insideValue = row.inRange ?? null;
        const outsideValue = row.outRange ?? null;
        const change = insideValue !== null && outsideValue !== null ? insideValue - outsideValue : null;
        const changePct = change !== null && outsideValue > 0 ? r1((change / outsideValue) * 100) : null;
        return {
          [keyField]: row.key,
          inRange: insideValue,
          outRange: outsideValue,
          change: change === null ? null : r1(change),
          changePct
        };
      })
      .sort((a, b) => a[keyField] - b[keyField]);
  };

  return {
    from,
    to,
    power: merge(inside.powerBests, outside.powerBests, 'seconds', 'value'),
    pace: merge(inside.paceBests, outside.paceBests, 'distance', 'seconds'),
    source: 'stream Intervals'
  };
}

/** Sintesi delle analisi salvate: curva potenza, CP migliore, VO2max e previsioni. */
export function analysisSummary(analyses, monthRef = currentMonth(), today = new Date().toISOString().slice(0, 10)) {
  const list = Array.isArray(analyses) ? analyses.filter(Boolean) : [];
  const curve = new Map();
  const powerRows = new Map();
  const paceRows = new Map();
  let cp = null;
  let vo2 = null;
  let predictions = [];
  for (const a of list) {
    const provenance = { activityId: a.activityId || null, name: a.name || null, date: a.date || null };
    for (const b of a.powerBests || []) {
      const seconds = num(b.seconds);
      const value = num(b.value);
      if (seconds === null || value === null || value <= 0) continue;
      const cur = curve.get(seconds);
      if (!cur || value > cur) curve.set(seconds, value);
      const row = powerRows.get(seconds);
      if (!row || value > row.value) powerRows.set(seconds, { seconds, value: r1(value), ...provenance });
    }
    for (const b of a.paceBests || []) {
      const distance = num(b.distance);
      const seconds = num(b.seconds);
      if (distance === null || seconds === null || distance <= 0 || seconds <= 0) continue;
      const row = paceRows.get(distance);
      if (!row || seconds < row.seconds) paceRows.set(distance, { distance, seconds: Math.round(seconds), ...provenance });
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
    powerBests: [...powerRows.values()].sort((a, b) => a.seconds - b.seconds),
    paceBests: [...paceRows.values()].sort((a, b) => a.distance - b.distance),
    criticalPower: cp,
    vo2max: vo2,
    racePredictions: predictions,
    monthlyLoad: monthlyLoadBars(list, monthRef),
    weeklyLoad: weeklyLoadBars(list, null, null, today),
    weeklyPowerTrend: weeklyWorkPowerTrend(list, today),
    source: 'analisi stream Intervals'
  };
}
