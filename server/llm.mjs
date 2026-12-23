import { readResponseText } from './provider-http.mjs';
import { parseTokenBlob } from './mcp-oauth.mjs';

import { recoveryTrends, latestCheckin, SUBJECTIVE, SOURCE_LABELS, sourceKind } from './recovery.mjs';

const fmt = (v, d = 0) => v === null || v === undefined || !Number.isFinite(Number(v)) ? 'n/d' : new Intl.NumberFormat('it-IT', { maximumFractionDigits: d }).format(Number(v));

function recoveryText(state) {
  const checkins = Array.isArray(state?.checkins) ? state.checkins : [];
  const last = latestCheckin(checkins);
  const lines = [];
  if (last) {
    const parts = SUBJECTIVE.flatMap(({ key, label, options }) => {
      const score = Number(last[key]);
      if (!Number.isInteger(score) || score < 1 || score > 5) return [];
      return [`${label} ${options[score - 1].toLowerCase()} (${score}/5)`];
    });
    const scale = SUBJECTIVE.map(({ label, options }) => `${label.toLowerCase()} 1=${options[0].toLowerCase()}, 5=${options[4].toLowerCase()}`).join('; ');
    lines.push(`Check-in manuale ${last.date}: ${parts.join(', ') || 'nessuna voce valida'}. Scala 1–5: ${scale}. Valori soggettivi dell’atleta, non misure.`);
  } else {
    lines.push('Check-in soggettivo: nessuno registrato.');
  }
  const trends = recoveryTrends(state?.intervals?.wellness || []);
  for (const metric of Object.values(trends.metrics)) {
    const parts = trends.windows.map((w) => {
      const cell = metric.windows[w];
      return cell.n ? `${w}g ${fmt(cell.avg, metric.digits)} ${metric.unit} (${cell.sourceLabel})` : `${w}g n/d`;
    });
    lines.push(`${metric.label}: ${parts.join(', ')}.`);
  }
  return lines.join(' ');
}
function wellnessValue(wellness, key, unit, digits = 0) {
  const value = wellness?.[key];
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) return 'n/d';
  const kind = wellness.estimated === true ? 'estimate' : sourceKind(wellness.source);
  const label = SOURCE_LABELS[kind] || SOURCE_LABELS.unknown;
  const source = kind === 'measured' && wellness.source ? `${label} · ${wellness.source}` : label;
  return `${fmt(value, digits)} ${unit} (${source})`;
}
const today = () => new Date().toISOString().slice(0, 10);
const dayOffset = (d) => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };

function last7(state) {
  const iv = state.intervals || {};
  const acts = Array.isArray(iv.activities) ? iv.activities : [];
  return acts.filter((a) => a.date >= dayOffset(-6) && a.date <= today());
}
function todayEvents(state) {
  return ((state.intervals && state.intervals.events) || []).filter((e) => e.date === today());
}
function todayNut(state) {
  const day = (state.nutrition && state.nutrition[today()]) || {};
  const meals = Array.isArray(day.meals) ? day.meals : [];
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  meals.forEach((m) => { t.kcal += Number(m.kcal) || 0; t.protein += Number(m.protein) || 0; t.carbs += Number(m.carbs) || 0; t.fat += Number(m.fat) || 0; });
  return { ...t, kcal: Math.round(t.kcal), protein: Math.round(t.protein), carbs: Math.round(t.carbs), fat: Math.round(t.fat), count: meals.length, waterMl: Number(day.waterMl) || 0 };
}
function latestWellness(state) {
  const w = ((state.intervals && state.intervals.wellness) || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return w[w.length - 1] || null;
}
function latestWeight(state) {
  const ws = ((state.intervals && state.intervals.wellness) || []).filter((w) => w.weightKg != null);
  const bm = ((state.body && state.body.measurements) || []).filter((m) => m.weightKg != null);
  const all = [...ws.map((w) => ({ date: w.date, kg: Number(w.weightKg) })), ...bm.map((m) => ({ date: m.date, kg: Number(m.weightKg) }))].sort((a, b) => a.date.localeCompare(b.date));
  return all[all.length - 1] || null;
}
function readiness(state) {
  const w = latestWellness(state) || {};
  const numOrNull = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const sleep = numOrNull(w.sleepHours);
  const hrv = numOrNull(w.hrv);
  const rhr = numOrNull(w.restingHr);
  const ctl = numOrNull(w.ctl);
  const atl = numOrNull(w.atl);
  const form = ctl !== null && atl !== null ? Math.round((ctl - atl) * 10) / 10 : null;
  const measured = numOrNull(w.readiness);
  if (measured !== null && measured >= 0 && measured <= 100) {
    return { score: Math.round(measured), source: 'intervals', sleep, hrv, rhr, ctl, atl, form };
  }
  const hasSleep = sleep !== null && sleep > 0;
  const hasHrv = hrv !== null && hrv > 0;
  const hasRhr = rhr !== null && rhr > 0;
  // Nessun input: readiness non disponibile (null), mai un valore inventato.
  if (!hasSleep && !hasHrv && !hasRhr && form === null) {
    return { score: null, source: 'non disponibile', sleep, hrv, rhr, ctl, atl, form };
  }
  let s = 72;
  if (hasSleep) s += sleep >= 7.5 ? 10 : sleep >= 6.5 ? 4 : sleep < 6 ? -18 : -6;
  if (hasHrv) s += hrv >= 65 ? 6 : hrv < 55 ? -10 : 0;
  if (hasRhr && rhr > 55) s -= 8;
  if (form !== null) {
    if (form < -15) s -= 8;
    else if (form > 8) s += 6;
  }
  return { score: Math.max(0, Math.min(100, Math.round(s))), source: 'stima', sleep, hrv, rhr, ctl, atl, form };
}

export function buildContext(state, name) {
  const r = readiness(state);
  const w = latestWellness(state) || {};
  const acts7 = last7(state);
  const load7 = acts7.reduce((s, a) => s + (Number(a.load) || 0), 0);
  const min7 = acts7.reduce((s, a) => s + (Number(a.movingMin) || 0), 0);
  const km7 = acts7.reduce((s, a) => s + (Number(a.distanceKm) || 0), 0);
  const nut = todayNut(state);
  const wt = latestWeight(state);
  const todayEv = todayEvents(state);
  const upcoming = ((state.intervals && state.intervals.events) || [])
    .filter((e) => e.date >= today() && e.date <= dayOffset(7))
    .sort((a, b) => (a.date + (a.startTime || '')).localeCompare(b.date + (b.startTime || '')));
  const sport = new Map();
  acts7.forEach((a) => { const g = a.sportGroup || 'Altro'; sport.set(g, (sport.get(g) || 0) + (Number(a.load) || 0)); });
  const sportText = [...sport.entries()].map(([g, l]) => `${g} ${Math.round(l)}`).join(', ') || 'nessuno';
  const sessionText = todayEv.map((e) => `${e.name} (${e.category || 'WORKOUT'}${e.load ? `, carico ${e.load}` : ''})`).join('; ') || 'nessuna sessione pianificata';
  const b = {
    name: name || (state.profile && state.profile.name) || 'Atleta',
    today: today(),
    readiness: r,
    sleepHours: w.sleepHours ?? null,
    hrv: w.hrv ?? null,
    restingHr: w.restingHr ?? null,
    weightKg: wt?.kg ?? (state.profile && state.profile.weightKg) ?? null,
    load7: Math.round(load7),
    min7: Math.round(min7),
    km7: Math.round(km7 * 10) / 10,
    sportText,
    sessionText,
    upcoming: upcoming.map((e) => `${e.date} ${e.name}${e.load ? ` (${e.load})` : ''}`).join('; ') || 'niente in calendario',
    nutrition: { kcal: nut.kcal, protein: nut.protein, carbs: nut.carbs, fat: nut.fat, count: nut.count, waterMl: nut.waterMl },
    rules: state.rules || '',
    diet: state.diet || {}
  };
  const recovery = recoveryText(state);
  b.recovery = recovery;
  b.summary = [
    `Atleta: ${b.name}. Data: ${b.today}.`,
    `Pronto: ${r.score === null ? 'non disponibile' : `${r.score}/100 (${r.source === 'intervals' ? 'Intervals' : 'stima plancia'})`}. Sonno ${wellnessValue(w, 'sleepHours', 'h', 1)}, HRV ${wellnessValue(w, 'hrv', 'ms')}, FC a riposo ${wellnessValue(w, 'restingHr', 'bpm')}.`,
    `Forma: fitness ${fmt(r.ctl, 1)}, fatica ${fmt(r.atl, 1)}, forma ${r.form !== null && r.form > 0 ? '+' : ''}${fmt(r.form, 1)}.`,
    `Ultimi 7 giorni: carico ${b.load7}, ${fmt(b.min7)} min, ${fmt(b.km7, 1)} km; per sport: ${b.sportText}.`,
    `Oggi in programma: ${b.sessionText}.`,
    `Prossimi 7 giorni: ${b.upcoming}.`,
    `Nutrizione oggi: ${b.nutrition.kcal} kcal, P ${b.nutrition.protein} g, C ${b.nutrition.carbs} g, G ${b.nutrition.fat} g, acqua ${b.nutrition.waterMl} ml; pasti registrati ${b.nutrition.count}.`,
    `Peso: ${b.weightKg != null ? fmt(b.weightKg, 1) + ' kg' : 'n/d'}.`,
    `Recupero: ${recovery}`,
    `Regole di coaching: ${b.rules ? b.rules.replace(/\s+/g, ' ').slice(0, 700) : '(nessuna)'}.`
  ].join(' ');
  return b;
}

export function localCoach(ctx) {
  const r = ctx.readiness;
  const lines = [];
  lines.push(`Check-in del ${ctx.today} per ${ctx.name}.`);
  lines.push(r.score === null
    ? 'Pronto: non disponibile (nessun dato di recupero registrato).'
    : `Pronto ${r.source === 'intervals' ? 'misurato' : 'stimato'} ${r.score}/100: ${r.score >= 80 ? 'puoi spingere' : r.score >= 65 ? 'buon giorno per lavorare' : r.score >= 50 ? 'tieni la seduta controllata' : 'meglio scaricare o Z2'}.`);
  lines.push(`Sonno ${ctx.sleepHours != null ? fmt(ctx.sleepHours, 1) + ' h' : 'non disponibile'}, HRV ${ctx.hrv != null ? fmt(ctx.hrv) + ' ms' : 'n/d'}, FC a riposo ${ctx.restingHr != null ? fmt(ctx.restingHr) + ' bpm' : 'n/d'}.`);
  if (ctx.recovery) lines.push(`Recupero: ${ctx.recovery}`);
  lines.push(`Oggi: ${ctx.sessionText}.`);
  if (ctx.upcoming && ctx.upcoming !== 'niente in calendario') lines.push(`Prossimi 7 giorni: ${ctx.upcoming}.`);
  if (ctx.rules) lines.push(`Rispetto le tue regole: ${ctx.rules.replace(/\s+/g, ' ').slice(0, 240)}...`);
  if (r.score !== null && r.score < 55) lines.push('Suggerimento: riduci l’intensità, resta in Z1/Z2 o accorcia la seduta; recupera sonno e idratazione.');
  else if (r.form !== null && r.form < -15) lines.push('Suggerimento: carico molto alto; niente qualità oggi, meglio recupero attivo.');
  else lines.push('Suggerimento: puoi fare la seduta prevista, con riscaldamento progressivo e controllo del passo; bevi e mangia carboidrati se dura oltre 75 minuti.');
  if (ctx.nutrition && ctx.nutrition.count === 0) lines.push('Diario di oggi vuoto: registra colazione e pranzo per avere numeri utili.');
  else if (ctx.nutrition && ctx.nutrition.kcal > 0) lines.push(`Diario di oggi: ${ctx.nutrition.kcal} kcal, P ${ctx.nutrition.protein} g, C ${ctx.nutrition.carbs} g, G ${ctx.nutrition.fat} g.`);
  if (ctx.weightKg != null) lines.push(`Peso: ${fmt(ctx.weightKg, 1)} kg.`);
  lines.push('Non sono un medico: sono suggerimenti generali; per sintomi o dubbi clinici parla con un professionista.');
  return lines.join('\n');
}

function systemPrompt(ctx) {
  return [
    'Sei il coach AI di Health Athlete AI Hub.',
    'Rispondi in italiano, in modo breve e concreto, con numeri e prossimi passi.',
    'Usa i dati forniti; non inventare valori mancanti; dichiara le stime come stime.',
    'Non fare diagnosi, non prescrivere farmaci o terapie; per sintomi clinici suggerisci un professionista.',
    'Puoi proporre allenamenti, diete, recupero e aggiustamenti; non scrivere nulla nel profilo senza che l’utente lo chieda.',
    'Rispetta le regole di coaching dell’utente quando presenti.',
    `Dati: ${ctx.summary}`
  ].join(' ');
}

const PROVIDER_BASES = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta',
  openrouter: 'https://openrouter.ai/api/v1',
  groq: 'https://api.groq.com/openai/v1',
  mistral: 'https://api.mistral.ai/v1'
};

function providerBase(kind, configured) {
  const defaultBase = PROVIDER_BASES[kind];
  if (!defaultBase) throw new Error('Provider custom o Ollama non supportato dal server hosted.');
  if (!configured) return defaultBase;
  let url;
  try { url = new URL(configured); } catch { throw new Error('URL provider non valido.'); }
  const allowed = new URL(defaultBase);
  if (url.protocol !== 'https:' || url.hostname !== allowed.hostname || (url.port && url.port !== '443') || url.username || url.password || url.search || url.hash) {
    throw new Error('Il server accetta solo HTTPS verso il dominio ufficiale del provider selezionato.');
  }
  return url.toString().replace(/\/+$/, '');
}

export function validateProviderBase(kind, configured) {
  return providerBase(String(kind || '').toLowerCase(), configured);
}

function providerError(message, status = 502, code = 'ai_provider') {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

async function fetchJson(url, options, timeout = 45000, meta = {}) {
  let res;
  try {
    res = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(timeout) });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw providerError('Il provider AI non ha risposto in tempo: riprova.', 504, 'ai_timeout');
    }
    throw providerError('Il provider AI non è raggiungibile: controlla la rete e riprova.', 502, 'ai_network');
  }
  let text = '';
  try {
    text = await readResponseText(res, { label: 'del provider AI' });
  } catch (err) {
    if (err?.status) throw err;
    throw providerError('Risposta del provider AI non leggibile: riprova.', 502, 'ai_response');
  }
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    // Messaggi in italiano senza riportare il testo grezzo del provider:
    // può citare la chiave API, che resta solo sul server.
    if (res.status === 401 || res.status === 403) {
      if (meta.oauth) throw providerError(`Collegamento OAuth non più valido o scaduto (HTTP ${res.status}): ricollega il provider in Coach → I tuoi coach AI.`, 502, 'ai_oauth');
      throw providerError(`Chiave API rifiutata dal provider (HTTP ${res.status}): controllala in Coach → I tuoi coach AI.`, 502, 'ai_key');
    }
    if (res.status === 429) throw providerError('Il provider AI ha raggiunto il limite di richieste (HTTP 429): riprova tra qualche minuto.', 502, 'ai_rate_limit');
    if (res.status === 404) throw providerError('Provider o modello non trovato (HTTP 404): controlla il modello in Coach → I tuoi coach AI.', 502, 'ai_model');
    if (res.status >= 500) throw providerError(`Il provider AI non è disponibile al momento (HTTP ${res.status}): riprova tra poco.`, 502, 'ai_unavailable');
    throw providerError(`Il provider AI ha rifiutato la richiesta (HTTP ${res.status}): controlla il provider e riprova.`, 502, 'ai_request');
  }
  if (data === null && text.trim()) throw providerError('Il provider AI ha risposto in un formato non leggibile: riprova.', 502, 'ai_response');
  return data;
}

export async function chatWithProvider(provider, apiKey, messages, ctx) {
  const kind = String(provider?.kind || 'local').toLowerCase();
  if (kind === 'local') return localCoach(ctx);
  const parsed = parseTokenBlob(apiKey);
  const oauth = parsed?.kind === 'oauth';
  const credential = parsed?.accessToken || '';
  if (!credential) {
    if (oauth) throw providerError('Collegamento OAuth senza token: ricollega il provider in Coach → I tuoi coach AI.', 401, 'ai_oauth_expired');
    const who = provider?.name ? ` per «${provider.name}»` : '';
    throw providerError(`API key mancante${who}: ricollegalo in Coach → I tuoi coach AI.`, 422, 'ai_key_missing');
  }
  const base = providerBase(kind, provider.baseUrl);
  const system = systemPrompt(ctx);
  const history = (Array.isArray(messages) ? messages : []).slice(-14).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 6000) }));
  const emptyReply = () => providerError('Il provider AI ha risposto senza testo: riprova.', 502, 'ai_empty');

  if (kind === 'anthropic') {
    const headers = { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' };
    // Token OAuth di Claude (piano Pro/Max): Bearer + beta OAuth e identità
    // Claude Code nel primo blocco di sistema, come richiede il client pubblico.
    if (oauth) {
      headers.Authorization = `Bearer ${credential}`;
      headers['anthropic-beta'] = 'oauth-2025-04-20';
    } else {
      headers['x-api-key'] = credential;
    }
    const systemField = oauth
      ? [{ type: 'text', text: "You are Claude Code, Anthropic's official CLI for Claude." }, { type: 'text', text: system }]
      : system;
    const data = await fetchJson(`${base}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: provider.model || 'claude-3-5-haiku-latest', max_tokens: 900, system: systemField, messages: history })
    }, 45000, { oauth });
    const text = Array.isArray(data?.content) ? data.content.map((x) => x.text || '').join('') : '';
    if (!text.trim()) throw emptyReply();
    return text.trim();
  }
  if (kind === 'google') {
    const model = provider.model || 'gemini-2.5-flash';
    const contents = history.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
    const data = await fetchJson(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': credential },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { maxOutputTokens: 900, temperature: 0.5 } })
    }, 45000, { oauth });
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p) => p.text || '').join('');
    if (!text.trim()) throw emptyReply();
    return text.trim();
  }
  const data = await fetchJson(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${credential}` },
    body: JSON.stringify({ model: provider.model || 'gpt-4o-mini', temperature: 0.5, messages: [{ role: 'system', content: system }, ...history] })
  }, 45000, { oauth });
  const text = String(data?.choices?.[0]?.message?.content || '');
  if (!text.trim()) throw emptyReply();
  return text.trim();
}
