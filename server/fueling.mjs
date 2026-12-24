import { resolveWeight } from './nutrition-targets.mjs';
import { resolveTimezone, isoDayInTimezone } from './timezone.mjs';

// Nutrizione dinamica per atleti: piano pasti ricalcolato su carico e obiettivo,
// fueling attorno all'allenamento, carb loading e strategia gara, aderenza.
// Tutto deterministico e senza rete: usa una libreria di alimenti comuni inclusa qui.

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const r0 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
const r1 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round5 = (v) => Math.max(5, Math.round(Number(v) / 5) * 5);

// Valori per 100 g da tabelle di composizione comuni (CREA/USDA), arrotondati.
export const FOODS = [
  { id: 'oats', name: "Fiocchi d'avena", group: 'carb', kcal: 370, p: 13, c: 60, f: 7, fiber: 10 },
  { id: 'bread', name: 'Pane integrale', group: 'carb', kcal: 240, p: 9, c: 41, f: 3, fiber: 7 },
  { id: 'pasta', name: 'Pasta di semola (cruda)', group: 'carb', kcal: 350, p: 12, c: 71, f: 1.5, fiber: 3 },
  { id: 'rice', name: 'Riso bianco (crudo)', group: 'carb', kcal: 350, p: 7, c: 78, f: 0.6, fiber: 1 },
  { id: 'potato', name: 'Patate', group: 'carb', kcal: 85, p: 2, c: 18, f: 0.1, fiber: 2 },
  { id: 'couscous', name: 'Cous cous (crudo)', group: 'carb', kcal: 355, p: 12, c: 72, f: 1, fiber: 5 },
  { id: 'banana', name: 'Banana', group: 'fruit', kcal: 90, p: 1, c: 23, f: 0.3, fiber: 2.6 },
  { id: 'berries', name: 'Frutti di bosco', group: 'fruit', kcal: 45, p: 1, c: 8, f: 0.4, fiber: 5 },
  { id: 'orange', name: 'Arancia', group: 'fruit', kcal: 45, p: 0.9, c: 9, f: 0.2, fiber: 2.4 },
  { id: 'apple', name: 'Mela', group: 'fruit', kcal: 52, p: 0.3, c: 14, f: 0.2, fiber: 2.4 },
  { id: 'yogurt', name: 'Yogurt greco 0%', group: 'dairy', kcal: 59, p: 10, c: 4, f: 0.4, fiber: 0 },
  { id: 'ricotta', name: 'Ricotta vaccina', group: 'dairy', kcal: 146, p: 8, c: 3, f: 11, fiber: 0 },
  { id: 'milk', name: 'Latte parzialmente scremato', group: 'dairy', kcal: 46, p: 3.3, c: 5, f: 1.6, fiber: 0 },
  { id: 'egg', name: 'Uova intere', group: 'protein', kcal: 128, p: 12.4, c: 0.7, f: 8.7, fiber: 0 },
  { id: 'eggwhite', name: 'Albume d\u2019uovo', group: 'protein', kcal: 48, p: 10.5, c: 0.7, f: 0.2, fiber: 0 },
  { id: 'chicken', name: 'Petto di pollo', group: 'protein', kcal: 110, p: 23, c: 0, f: 1.7, fiber: 0 },
  { id: 'turkey', name: 'Fesa di tacchino', group: 'protein', kcal: 105, p: 22, c: 0, f: 1.5, fiber: 0 },
  { id: 'beef', name: 'Carne magra di manzo', group: 'protein', kcal: 145, p: 21, c: 0, f: 6, fiber: 0 },
  { id: 'salmon', name: 'Salmone', group: 'protein', kcal: 180, p: 20, c: 0, f: 11, fiber: 0 },
  { id: 'cod', name: 'Merluzzo', group: 'protein', kcal: 80, p: 18, c: 0, f: 0.7, fiber: 0 },
  { id: 'tuna', name: 'Tonno al naturale', group: 'protein', kcal: 110, p: 25, c: 0, f: 1, fiber: 0 },
  { id: 'tofu', name: 'Tofu', group: 'protein', kcal: 120, p: 12, c: 2, f: 7, fiber: 1 },
  { id: 'lentils', name: 'Lenticchie (secche)', group: 'protein', kcal: 325, p: 24, c: 48, f: 1.5, fiber: 12 },
  { id: 'chickpeas', name: 'Ceci (secchi)', group: 'protein', kcal: 340, p: 20, c: 50, f: 5, fiber: 12 },
  { id: 'beans', name: 'Fagioli cannellini (secchi)', group: 'protein', kcal: 300, p: 22, c: 45, f: 1.5, fiber: 14 },
  { id: 'whey', name: 'Proteine del siero', group: 'protein', kcal: 380, p: 80, c: 6, f: 4, fiber: 0 },
  { id: 'oliveoil', name: 'Olio extravergine', group: 'fat', kcal: 900, p: 0, c: 0, f: 100, fiber: 0 },
  { id: 'almonds', name: 'Mandorle', group: 'fat', kcal: 600, p: 21, c: 5, f: 52, fiber: 12 },
  { id: 'peanut', name: 'Burro di arachidi 100%', group: 'fat', kcal: 600, p: 25, c: 12, f: 50, fiber: 6 },
  { id: 'avocado', name: 'Avocado', group: 'fat', kcal: 160, p: 2, c: 2, f: 15, fiber: 6 },
  { id: 'parmesan', name: 'Parmigiano', group: 'fat', kcal: 390, p: 33, c: 0, f: 29, fiber: 0 },
  { id: 'veg', name: 'Verdure miste', group: 'veg', kcal: 30, p: 2, c: 4, f: 0.3, fiber: 3 },
  { id: 'spinach', name: 'Spinaci', group: 'veg', kcal: 30, p: 3, c: 2, f: 0.4, fiber: 2.5 },
  { id: 'tomato', name: 'Pomodori', group: 'veg', kcal: 20, p: 1, c: 3, f: 0.2, fiber: 1 },
  { id: 'honey', name: 'Miele', group: 'carb', kcal: 320, p: 0.3, c: 80, f: 0, fiber: 0 },
  { id: 'jam', name: 'Confettura senza zuccheri aggiunti', group: 'carb', kcal: 150, p: 0.6, c: 35, f: 0.1, fiber: 2 },
  { id: 'gel', name: 'Gel energetico', group: 'carb', kcal: 250, p: 0, c: 60, f: 0, fiber: 0 },
  { id: 'drink', name: 'Bevanda sportiva (polvere)', group: 'carb', kcal: 380, p: 0, c: 95, f: 0, fiber: 0 },
  { id: 'bar', name: 'Barretta di cereali', group: 'carb', kcal: 400, p: 8, c: 65, f: 11, fiber: 5 }
];


const MEAL_SHARES = [
  { meal: 'colazione', share: 0.25, carb: ['oats', 'bread', 'honey'], protein: ['yogurt', 'egg', 'whey'], fat: ['almonds', 'peanut'], fruit: 'banana', veg: null },
  { meal: 'spuntino', share: 0.1, carb: ['bread', 'banana'], protein: ['yogurt', 'whey'], fat: ['almonds'], fruit: 'apple', veg: null },
  { meal: 'pranzo', share: 0.3, carb: ['pasta', 'rice', 'potato'], protein: ['chicken', 'tuna', 'lentils', 'beef'], fat: ['oliveoil'], fruit: null, veg: 'veg' },
  { meal: 'merenda', share: 0.1, carb: ['bread'], protein: ['turkey', 'ricotta'], fat: ['oliveoil'], fruit: 'orange', veg: null },
  { meal: 'cena', share: 0.25, carb: ['rice', 'potato', 'couscous'], protein: ['salmon', 'cod', 'tofu', 'egg'], fat: ['oliveoil'], fruit: null, veg: 'spinach' }
];



/**
 * Distribuisce i macro della giornata nei pasti e calcola i grammi per alimento.
 * L'ordine conta: verdura, carboidrati e frutta prima (portano anche proteine),
 * poi la fonte proteica sul gap che resta, infine il grasso mancante.
 */
export function buildMealPlan(daily, shares = MEAL_SHARES, foods = FOODS) {
  const lib = new Map(foods.map((f) => [f.id, f]));
  const pick = (ids) => ids.map((id) => lib.get(id)).find(Boolean) || null;
  const meals = [];
  for (const spec of shares) {
    const targetP = daily.protein * spec.share;
    const targetC = daily.carbs * spec.share;
    const targetF = daily.fat * spec.share;
    const items = [];
    let p = 0;
    let c = 0;
    let f = 0;
    const add = (food, grams) => {
      if (!food || !(grams > 0)) return;
      const g = round5(grams);
      if (g <= 0) return;
      const factor = g / 100;
      items.push({ id: food.id, name: food.name, grams: g, kcal: r0(food.kcal * factor), protein: r1(food.p * factor), carbs: r1(food.c * factor), fat: r1(food.f * factor), fiber: r1((food.fiber || 0) * factor) });
      p += food.p * factor;
      c += food.c * factor;
      f += food.f * factor;
    };
    const vegSrc = spec.veg ? lib.get(spec.veg) : null;
    const carbSrc = pick(spec.carb);
    const fruitSrc = spec.fruit ? lib.get(spec.fruit) : null;
    const proteinSrc = pick(spec.protein);
    const fatSrc = pick(spec.fat);
    if (vegSrc) add(vegSrc, 150);
    if (carbSrc && targetC - c > 3) add(carbSrc, clamp(((targetC - c) / Math.max(1, carbSrc.c)) * 100, 15, 400));
    if (fruitSrc && targetC - c > 5) add(fruitSrc, clamp(((targetC - c) / Math.max(1, fruitSrc.c)) * 100, 50, 250));
    if (proteinSrc && targetP - p > 1) add(proteinSrc, clamp(((targetP - p) / Math.max(0.5, proteinSrc.p)) * 100, 25, 350));
    if (fatSrc && targetF - f > 1) add(fatSrc, clamp(((targetF - f) / Math.max(1, fatSrc.f)) * 100, 3, 70));
    meals.push({
      meal: spec.meal,
      items,
      kcal: r0(items.reduce((s, x) => s + x.kcal, 0)),
      protein: r1(items.reduce((s, x) => s + x.protein, 0)),
      carbs: r1(items.reduce((s, x) => s + x.carbs, 0)),
      fat: r1(items.reduce((s, x) => s + x.fat, 0)),
      fiber: r1(items.reduce((s, x) => s + (x.fiber || 0), 0))
    });
  }
  return meals;
}

/** Fabbisogno attorno alla seduta: carboidrati prima, durante e dopo. */
export function aroundTraining({ durationMin, load, weightKg, startTime }) {
  const min = num(durationMin) || 0;
  const kg = num(weightKg);
  if (!(kg > 0)) return null; // niente peso inventato
  const hard = (num(load) || 0) >= 60 || min >= 120;
  const pre = min >= 90 || hard ? { when: '2-3 h prima', carbs: Math.round(kg * 1.5), protein: Math.round(kg * 0.3) } : { when: '1-2 h prima', carbs: Math.round(kg * 0.8), protein: Math.round(kg * 0.2) };
  const during = min >= 180 ? { carbsPerHour: 90, fluidMlPerHour: 700, sodiumMgPerHour: 700 }
    : min >= 90 ? { carbsPerHour: 60, fluidMlPerHour: 600, sodiumMgPerHour: 600 }
      : min >= 45 ? { carbsPerHour: 30, fluidMlPerHour: 500, sodiumMgPerHour: 400 }
        : { carbsPerHour: 0, fluidMlPerHour: 400, sodiumMgPerHour: 300 };
  const totalCarbs = Math.round((during.carbsPerHour * min) / 60);
  const post = { when: 'entro 60 min', carbs: Math.round(kg * 1), protein: Math.round(kg * 0.3) };
  return { startTime: startTime || null, durationMin: min, pre, during: { ...during, totalCarbs }, post, gels: during.carbsPerHour ? Math.ceil(totalCarbs / 25) : 0 };
}

/**
 * Piano alimentare della giornata, adattato a carico, obiettivo, diario già registrato
 * e fase (normale, carico, gara). Restituisce anche i pasti rimanenti ricalcolati.
 */
export function dailyPlan({ targets, weightKg, load, events = [], intake = { kcal: 0, protein: 0, carbs: 0, fat: 0, meals: 0 }, goal = 'performance', phase = 'normal' }) {
  const kg = num(weightKg);
  if (!(kg > 0) || targets?.available === false || !(num(targets?.kcal) > 0)) return null;
  const t = targets || {};
  let kcal = num(t.kcal) || Math.round(kg * 35);
  let carbs = num(t.carbs) || Math.round(kg * 5);
  const protein = num(t.protein) || Math.round(kg * 1.8);
  const fat = num(t.fat) || Math.round(kg * 0.9);
  const hard = (num(load) || 0) >= 60;
  if (hard) carbs = Math.round(carbs * 1.15);
  if (goal === 'cut') { kcal = Math.max(Math.round(kg * 25), kcal - 400); carbs = Math.max(Math.round(kg * 3), Math.round(carbs * 0.85)); }
  if (goal === 'gain') { kcal += 250; carbs = Math.round(carbs * 1.1); }
  if (phase === 'load') { carbs = Math.round(kg * 9); }
  if (phase === 'race') { carbs = Math.round(kg * 10); }
  const macroKcal = protein * 4 + carbs * 4 + fat * 9;
  const daily = { kcal: r0(macroKcal), protein: r0(protein), carbs: r0(carbs), fat: r0(fat) };
  const total = buildMealPlan(daily);
  const consumed = { kcal: r0(intake.kcal), protein: r0(intake.protein), carbs: r0(intake.carbs), fat: r0(intake.fat) };
  const remaining = {
    kcal: Math.max(0, daily.kcal - consumed.kcal),
    protein: Math.max(0, daily.protein - consumed.protein),
    carbs: Math.max(0, daily.carbs - consumed.carbs),
    fat: Math.max(0, daily.fat - consumed.fat)
  };
  // Ricalcolo dei pasti non ancora registrati sui macro rimasti.
  const mealCount = num(intake.meals) || 0;
  const pending = total.slice(Math.min(mealCount, total.length));
  const pendingShare = pending.reduce((s, m) => s + m.kcal, 0) || 1;
  const adjusted = pending.map((m) => {
    const factor = pendingShare > 0 ? remaining.kcal / pendingShare : 1;
    const scale = clamp(factor, 0.6, 1.4);
    return { ...m, kcal: r0(m.kcal * scale), protein: r1(m.protein * scale), carbs: r1(m.carbs * scale), fat: r1(m.fat * scale), adjusted: Math.abs(scale - 1) > 0.02 };
  });
  const session = events[0] || null;
  return {
    date: null,
    goal,
    phase,
    daily,
    meals: adjusted.length ? adjusted : total,
    allMeals: total,
    consumed,
    remaining,
    training: session ? aroundTraining({ durationMin: session.movingMin, load: session.load ?? load, weightKg: kg, startTime: session.startTime }) : null,
    notes: [
      hard ? 'Giorno duro: carboidrati alzati del 15%.' : null,
      goal === 'cut' ? 'Cut con deficit massimo 500 kcal/giorno (−0,5 kg a settimana).' : null,
      phase === 'load' ? 'Carico carboidrati: 8-10 g/kg.' : null,
      phase === 'race' ? 'Giorno gara: carboidrati 10 g/kg, colazione 3 h prima.' : null,
      mealCount ? null : 'Nessun pasto registrato: il piano usa i macro interi.'
    ].filter(Boolean),
    source: 'piano calcolato (stima)'
  };
}

/** Strategia gara: carb loading nei giorni prima, piano del giorno gara e recupero. */
export function raceStrategy({ raceDate, distanceKm, durationMin, weightKg, startTime, intensity = 'race' }) {
  const kg = num(weightKg);
  if (!(kg > 0)) return null;
  const km = num(distanceKm) || 0;
  const min = num(durationMin) || Math.round(km * (km > 60 ? 2.2 : km > 20 ? 3.5 : 5.5));
  const days = [];
  if (raceDate) {
    const base = new Date(`${raceDate}T12:00:00`);
    for (let i = 2; i >= 1; i--) {
      const d = new Date(base);
      d.setDate(d.getDate() - i);
      days.push({ date: d.toISOString().slice(0, 10), carbsPerKg: i === 2 ? 8 : 10, carbs: Math.round(kg * (i === 2 ? 8 : 10)), note: i === 2 ? 'Carico: 8 g/kg, cena ricca di carboidrati.' : 'Carico: 10 g/kg, pochi fibre e grassi.' });
    }
  }
  const carbsPerHour = min >= 180 ? 90 : min >= 120 ? 75 : min >= 60 ? 60 : 30;
  const pre = { when: startTime ? `3 h prima (${startTime})` : '3 h prima', carbs: Math.round(kg * 2), protein: Math.round(kg * 0.3) };
  const during = { carbsPerHour, totalCarbs: Math.round((carbsPerHour * min) / 60), fluidMlPerHour: min >= 180 ? 750 : 600, sodiumMgPerHour: min >= 180 ? 800 : 600, gels: Math.ceil((carbsPerHour * min) / 60 / 25) };
  const post = { when: 'entro 60 min', carbs: Math.round(kg * 1.2), protein: Math.round(kg * 0.35), fluidMl: Math.round(kg * 10) };
  return { raceDate: raceDate || null, distanceKm: km || null, durationMin: min, intensity, loadDays: days, pre, during, post, source: 'linee guida sport nutrition (stima)' };
}

function addIsoDays(date, count) {
  const parsed = new Date(`${date}T12:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + count);
  return parsed.toISOString().slice(0, 10);
}

/** Aderenza alimentare su un intervallo di date (estremi inclusi). */
export function adherenceRange(state, from, to, today = undefined) {
  const empty = { days: [], loggedDays: 0, of: 0, avgKcal: null, proteinTarget: null, proteinDaysHit: null, avgWaterMl: null, source: 'diario utente' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(from || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(to || '')) || from > to) return empty;
  const nut = state?.nutrition || {};
  const rows = [];
  let cursor = from;
  let guard = 0;
  while (cursor <= to && guard < 400) {
    const day = nut[cursor];
    const meals = Array.isArray(day?.meals) ? day.meals : [];
    const kcal = meals.reduce((sum, meal) => sum + (Number(meal?.kcal) || 0), 0);
    const protein = meals.reduce((sum, meal) => sum + (Number(meal?.protein) || 0), 0);
    rows.push({ date: cursor, logged: meals.length > 0, meals: meals.length, kcal: r0(kcal), protein: r0(protein), waterMl: r0(day?.waterMl) });
    cursor = addIsoDays(cursor, 1);
    guard += 1;
  }
  const logged = rows.filter((row) => row.logged);
  const weightKg = resolveWeight(state, today).kg;
  const target = num(state?.diet?.proteinPerKg) && weightKg ? Math.round(num(state.diet.proteinPerKg) * weightKg) : null;
  return {
    days: rows,
    loggedDays: logged.length,
    of: rows.length,
    avgKcal: logged.length ? Math.round(logged.reduce((sum, row) => sum + row.kcal, 0) / logged.length) : null,
    proteinTarget: target,
    proteinDaysHit: target ? logged.filter((row) => row.protein >= target * 0.9).length : null,
    avgWaterMl: logged.length ? Math.round(rows.reduce((sum, row) => sum + row.waterMl, 0) / logged.length) : null,
    source: 'diario utente'
  };
}

/** Aderenza settimanale: giorni registrati, media kcal, proteine a target, acqua. */
export function adherence(state, days = 7) {
  const timezone = resolveTimezone(state?.profile);
  const count = Math.max(1, Math.round(Number(days) || 7));
  return adherenceRange(state, isoDayInTimezone(-(count - 1), timezone), isoDayInTimezone(0, timezone));
}

export const FOCUS_PLANS = [
  {
    id: 'smart-cut',
    name: 'Smart Weight Loss',
    goal: 'cut',
    steps: [
      { id: 'weigh', title: 'Pesati 4 volte a settimana', detail: 'Stessa ora, a digiuno. Conta la media, non il giorno.' },
      { id: 'protein', title: 'Proteine a 1,8-2,2 g/kg', detail: 'Proteggi la massa magra mentre sei in deficit.' },
      { id: 'fuel-hard', title: 'Giorni duri a carboidrati pieni', detail: 'Il deficit si applica ai giorni facili, non alle sedute chiave.' },
      { id: 'cap', title: 'Deficit massimo 500 kcal', detail: 'Oltre, il calo supera 0,5 kg a settimana e paghi in prestazione.' }
    ]
  },
  {
    id: 'race-fuel',
    name: 'Race Day Fueling',
    goal: 'performance',
    steps: [
      { id: 'load', title: 'Carb loading 48 h', detail: '8-10 g/kg nei due giorni prima, fibre basse.' },
      { id: 'breakfast', title: 'Colazione 3 h prima', detail: '2 g/kg di carboidrati, proteine leggere, caffè se lo usi in gara.' },
      { id: 'during', title: '60-90 g/h in gara', detail: 'Gel o bevanda ogni 20-30 minuti; prova il piano in allenamento.' },
      { id: 'sodium', title: 'Sodio 600-800 mg/h', detail: 'Se sudi molto o fa caldo, sali in alto.' }
    ]
  },
  {
    id: 'body-comp',
    name: 'Recomposition',
    goal: 'performance',
    steps: [
      { id: 'surplus', title: 'Leggero surplus nei giorni duri', detail: '+250 kcal solo nei giorni di qualità o forza.' },
      { id: 'protein', title: 'Proteine 2 g/kg', detail: 'Distribuite in 4-5 pasti da 0,4 g/kg.' },
      { id: 'sleep', title: 'Sonno 8 h', detail: 'La ricomposizione si gioca di notte.' },
      { id: 'track', title: 'Misure oltre al peso', detail: 'Vita e torace ogni due settimane.' }
    ]
  },
  {
    id: 'gut-training',
    name: 'Gut Training',
    goal: 'performance',
    steps: [
      { id: 'start', title: 'Parti da 30 g/h', detail: 'Una settimana a 30 g/h nelle uscite lunghe.' },
      { id: 'ramp', title: '+15 g/h a settimana', detail: 'Fino a 90 g/h senza problemi gastrici.' },
      { id: 'mix', title: 'Miscela glucosio+fruttosio', detail: '2:1 per assorbire più carboidrati.' },
      { id: 'test', title: 'Prova in gara simulata', detail: 'Mai una novità il giorno della gara.' }
    ]
  }
];

/** Prossimo passo del focus: primo non completato. */
export function focusProgress(plan, done = []) {
  const dones = new Set(Array.isArray(done) ? done : []);
  const steps = (plan?.steps || []).map((s) => ({ ...s, done: dones.has(s.id) }));
  const next = steps.find((s) => !s.done) || null;
  return { ...plan, steps, completed: steps.filter((s) => s.done).length, total: steps.length, next };
}

/** Suggerimenti nutrizionali dalle regole: usati dal coach locale e dagli insight. */
export function nutritionInsights({ plan, adherence: ad, weightTrendKg, goal }) {
  const out = [];
  if (ad && ad.loggedDays < 4) out.push(`Diario registrato ${ad.loggedDays} giorni su ${ad.of}: servono 4 giorni per una stima TDEE affidabile.`);
  if (ad?.proteinTarget && ad.proteinDaysHit != null && ad.proteinDaysHit < Math.ceil(ad.of / 2)) out.push(`Proteine a target solo ${ad.proteinDaysHit} giorni: porta almeno un pasto proteico a colazione e uno a merenda.`);
  if (plan?.daily && plan?.consumed && plan.daily.protein - plan.consumed.protein > 40) out.push(`Mancano ${r0(plan.daily.protein - plan.consumed.protein)} g di proteine: yogurt greco o proteine in polvere chiudono il gap.`);
  if (goal === 'cut' && Number(weightTrendKg) < -0.6) out.push('Calo oltre 0,5 kg a settimana: alza di 200-300 kcal nei giorni duri per non perdere potenza.');
  if (goal === 'gain' && Number(weightTrendKg) > 0.5) out.push('Aumento oltre 0,5 kg a settimana: riduci di 200 kcal, soprattutto nei giorni di riposo.');
  if (plan?.training?.during?.carbsPerHour >= 60 && !plan?.training?.gels) out.push('Seduta lunga: prepara 60-90 g/h di carboidrati e 600-750 ml/h di liquidi.');
  return out;
}
