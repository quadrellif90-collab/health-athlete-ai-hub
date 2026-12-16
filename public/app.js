let ui = { tab: 'oggi', nutDate: todayStr(), syncing: false };
let modalOpen = false;
let syncBusy = false;
let toastTimer = null;

// ---------- charts & small components ----------
function ring(value, size = 64, stroke = 6, color = '#0e5a44', track = 'rgba(17,25,32,.1)') {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = clamp(Number(value) || 0, 0, 100) / 100;
  const off = c * (1 - pct);
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">` +
    `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${track}" stroke-width="${stroke}"/>` +
    `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 ${size / 2} ${size / 2})"/>` +
    `</svg>`;
}

function svgChart(series, lines, opts = {}) {
  const data = Array.isArray(series) ? series : [];
  const all = [];
  data.forEach((s) => lines.forEach((l) => {
    const v = s[l.key];
    if (Number.isFinite(Number(v))) all.push(Number(v));
  }));
  if (!all.length) return '';
  const W = 360;
  const H = 122;
  const P = 8;
  let min = Math.min(...all);
  let max = Math.max(...all);
  if (min === max) { min -= 1; max += 1; }
  const x = (i) => P + (i / Math.max(1, data.length - 1)) * (W - 2 * P);
  const y = (v) => H - P - ((v - min) / (max - min)) * (H - 2 * P);
  let grid = '';
  for (const frac of [0.25, 0.5, 0.75]) {
    const gy = P + frac * (H - 2 * P);
    grid += `<line x1="${P}" y1="${gy.toFixed(1)}" x2="${W - P}" y2="${gy.toFixed(1)}" stroke="rgba(17,25,32,.08)" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
  }
  const paths = lines.map((l) => {
    let d = '';
    let started = false;
    data.forEach((s, i) => {
      const raw = s[l.key];
      if (raw !== null && raw !== undefined && Number.isFinite(Number(raw))) {
        const px = x(i).toFixed(1);
        const py = y(Number(raw)).toFixed(1);
        d += `${started ? 'L' : 'M'}${px} ${py} `;
        started = true;
      } else {
        started = false;
      }
    });
    if (!d) return '';
    return `<path d="${d.trim()}" fill="none" stroke="${l.color}" stroke-width="${l.width || 2}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(opts.label || 'Grafico')}">${grid}${paths}</svg>`;
}

function macroBar(label, value, target, color) {
  const pct = target > 0 ? clamp((Number(value) || 0) / target * 100, 0, 100) : 0;
  return `<div class="macro-row"><div class="macro-label"><span class="mini">${esc(label)}</span><span class="mini">${fmtNum(value)} / ${fmtNum(target)} g</span></div><div class="progress"><span style="width:${pct}%;background:${color}"></span></div></div>`;
}

function weekBarsHtml(dates, opts = {}) {
  const infos = dates.map((d) => ({ date: d, info: dayLoadInfo(d) }));
  const max = Math.max(60, ...infos.map(({ info }) => Math.max(info.actual, info.planned)));
  const today = ctx.today || todayStr();
  return `<div class="wbars" role="img" aria-label="Carico per giorno">${infos.map(({ date, info }) => {
    const val = info.actual > 0 ? info.actual : info.planned;
    const pct = val > 0 ? Math.max(5, Math.round(val / max * 100)) : 0;
    const isToday = date === today;
    const cls = `wfill${info.actual > 0 ? '' : (info.planned > 0 ? ' planned' : '')}${isToday ? ' today' : ''}`;
    const kind = info.actual > 0 ? 'fatto' : 'pianificato';
    const title = `${dayShort(date)} ${dayNum(date)}, ${kind} ${fmtNum(val)}`;
    return `<div class="wday${isToday ? ' today' : ''}" title="${esc(title)}">` +
      `${opts.values ? `<span class="wval">${val > 0 ? fmtNum(val) : ''}</span>` : ''}` +
      `<div class="wtrack"><span class="${cls}" style="height:${pct}%"></span></div>` +
      `<span class="wlabel">${esc(dayNum(date))}</span>` +
      `</div>`;
  }).join('')}</div>`;
}

function sportBadge(group) {
  const g = SPORTS[group] ? group : 'Altro';
  return `<span class="sport-badge" style="--c:${SPORTS[g].color}">${initials(g)}</span>`;
}
function signalsHtml(list) {
  return `<ul class="signal-list">${list.map((s) =>
    `<li class="signal ${esc(s.tone || '')}"><span class="signal-dot"></span><div><strong>${esc(s.title)}</strong><p>${esc(s.text)}</p></div></li>`
  ).join('')}</ul>`;
}

// ---------- topbar / tabs ----------
function renderTopbar() {
  const el = $('#topbar');
  if (!el) return;
  const syncing = syncBusy || cloud.status === 'saving';
  let status = 'Locale';
  if (state.demo) status = 'Demo';
  else if (state.intervals && state.intervals.fetchedAt) status = `Sync ${timeAgo(state.intervals.fetchedAt)}`;
  const cls = syncing ? 'busy' : (state.intervals && state.intervals.fetchedAt && !state.demo ? 'ok' : '');
  el.innerHTML =
    `<button class="brand" data-action="tab" data-tab="oggi" aria-label="Siviglino Cycling, vai a Oggi">` +
      `<span class="brand-mark" aria-hidden="true">S</span>` +
      `<span class="brand-text"><span class="brand-name">Siviglino</span><span class="brand-sub">CYCLING</span></span>` +
    `</button>` +
    `<div class="top-right">` +
      `<span class="sync-pill ${cls}" title="Stato sincronizzazione"><span class="dot"></span>${esc(syncing ? 'Sincronizzo…' : status)}</span>` +
      `<button class="icon-btn" data-action="tab" data-tab="integrazioni" aria-label="Integrazioni e impostazioni">${icon('settings', 20)}</button>` +
    `</div>`;
}

const TABS = [
  ['oggi', 'Oggi', 'sun'],
  ['allenamento', 'Allenamento', 'bolt'],
  ['nutrizione', 'Nutrizione', 'bowl'],
  ['corpo', 'Corpo', 'heart'],
  ['coach', 'Coach', 'compass']
];
function renderTabbar() {
  const el = $('#tabbar');
  if (!el) return;
  el.innerHTML = TABS.map(([id, label, ic]) =>
    `<button class="tab-btn${ui.tab === id ? ' active' : ''}" data-action="tab" data-tab="${id}"${ui.tab === id ? ' aria-current="page"' : ''}>${icon(ic, 20)}<span>${label}</span></button>`
  ).join('');
}

function renderMain() {
  const el = $('#main');
  if (!el) return;
  const tab = ui.tab || 'oggi';
  let html = '';
  if (tab === 'oggi') html = oggiView();
  else if (tab === 'allenamento') html = allenamentoView();
  else if (tab === 'nutrizione') html = nutrizioneView();
  else if (tab === 'corpo') html = corpoView();
  else if (tab === 'coach') html = coachView();
  else html = integrazioniView();
  el.innerHTML = html;
}
function render() {
  prepare();
  renderTopbar();
  renderMain();
  renderTabbar();
}

// ---------- modal & toast ----------
function openModal(html, onMount) {
  const root = $('#modal-root');
  if (!root) return;
  root.innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  document.body.classList.add('modal-open');
  modalOpen = true;
  if (onMount) {
    const m = $('.modal', root);
    if (m) onMount(m);
  }
}
function closeModal() {
  const root = $('#modal-root');
  if (root) root.innerHTML = '';
  document.body.classList.remove('modal-open');
  modalOpen = false;
}
function toast(msg) {
  const root = $('#toast-root');
  if (!root) return;
  root.innerHTML = `<div class="toast">${esc(msg)}</div>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { root.innerHTML = ''; }, 3400);
}
async function copyText(text, okMsg = 'Copiato') {
  try { await navigator.clipboard.writeText(text); toast(okMsg); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast(okMsg); }
    catch { toast('Copia non riuscita'); }
    ta.remove();
  }
}

// ---------- onboarding & views ----------
function onboardingHtml() {
  const saved = !!(settings.athleteId && settings.apiKey);
  return `
<section class="onboard">
  <div class="hero">
    <p class="kicker">LA TUA PLANCIA, TUTTO GRATIS</p>
    <h1>Ogni sport.<br>Ogni pasto.<br>Una plancia.</h1>
    <p>Allenamento multi-sport, sonno e recupero, diario alimentare, diete e peso. Con i dati di Intervals.icu, Garmin e HUAWEI, e il coach di FreeMilk.</p>
    <div class="feature-row"><span class="feature-chip">Intervals.icu</span><span class="feature-chip">Garmin MCP</span><span class="feature-chip">Nutrizione</span><span class="feature-chip">HUAWEI Health</span></div>
    <svg class="hero-route" viewBox="0 0 400 80" aria-hidden="true"><path d="M0 62 C60 50 85 22 135 36 S220 66 270 40 340 20 400 34" fill="none" stroke="rgba(237,241,233,.35)" stroke-width="2"/><circle cx="270" cy="40" r="4" fill="#d9f24a"/><path d="M0 70 H400" stroke="rgba(237,241,233,.18)" stroke-width="1" stroke-dasharray="3 5"/></svg>
    <div class="hero-actions">
      <button class="btn full" data-action="tab" data-tab="integrazioni">${icon('bolt', 18)} ${saved ? 'Controlla Intervals.icu' : 'Collega Intervals.icu'}</button>
      ${saved ? `<button class="btn ghost full" data-action="sync-now">${icon('refresh', 18)} Sincronizza ora</button>` : ''}
      <button class="btn ghost full" data-action="load-demo">${icon('compass', 18)} Guarda con dati demo</button>
    </div>
  </div>
  <div class="grid two-col">
    <article class="card onboard-feature">
      <p class="kicker">Allenamento</p>
      <h2 class="display sm">Tutte le discipline</h2>
      <p class="hint" style="margin-top:8px">Bici, corsa, nuoto, forza e cammino: carico, ore, calendario e workout insieme, non solo ciclismo.</p>
    </article>
    <article class="card onboard-feature">
      <p class="kicker">Nutrizione & diete</p>
      <h2 class="display sm">Il cibo segue il carico</h2>
      <p class="hint" style="margin-top:8px">Diario, obiettivi kcal e macro, carboidrati legati all’allenamento, peso e acqua. La dieta non è un numero fisso.</p>
    </article>
  </div>
  <article class="card plain">
    <p class="hint">Tutto gratis: API key personale di Intervals.icu, nessun Supporter, nessun abbonamento. Garmin MCP e Nutrition MCP li usi dalla chat di FreeMilk; la plancia salva in locale (e in Supabase se la tabella cloud è attiva).</p>
  </article>
</section>`;
}

function needDataHtml(title) {
  return `
<section class="view-head"><p class="kicker">Ancora nessun dato</p><h1 class="title">${esc(title)}</h1></section>
<article class="card">
  <div class="empty">
    <strong>Collega Intervals.icu</strong>
    <p>Quando sincronizzi, qui arrivano allenamenti, sonno, wellness e calendario. Garmin MCP e Nutrition MCP restano nella chat.</p>
    <div class="form-actions" style="justify-content:center">
      <button class="btn primary" data-action="tab" data-tab="integrazioni">Integrazioni</button>
      <button class="btn" data-action="load-demo">Dati demo</button>
    </div>
  </div>
</article>`;
}

function sessionTodayHtml(info) {
  const acts = info.activities || [];
  const planned = (info.events || []).filter((e) => !isNoteEvent(e));
  if (acts.length) {
    const list = acts.slice(0, 2).map((a) =>
      `<div class="row-btn" style="cursor:default">${sportBadge(a.group)}<div class="row-main"><div class="row-title row-name">${esc(a.name)}</div><div class="row-meta">${esc(a.group)}, ${fmtDur(a.movingMin)}, carico ${fmtNum(a.load)}</div></div></div>`
    ).join('');
    const extra = planned.length ? `<p class="hint" style="margin-top:8px">Pianificato: ${esc(planned[0].name)}${planned[0].load ? `, carico ${fmtNum(planned[0].load)}` : ''}</p>` : '';
    return `<div class="list">${list}</div>${extra}`;
  }
  if (planned.length) {
    const list = planned.slice(0, 2).map((e) =>
      `<div class="row-btn" style="cursor:default">${sportBadge(e.group || sportGroup(e.type))}<div class="row-main"><div class="row-title row-name">${esc(e.name)}</div><div class="row-meta">${esc(eventCategoryLabel(e.category))}${e.movingMin ? `, ${fmtDur(e.movingMin)}` : ''}${e.load ? `, carico ${fmtNum(e.load)}` : ''}</div></div></div>`
    ).join('');
    return `<div class="list">${list}</div>`;
  }
  return `<div class="empty-mini">Nessuna sessione pianificata.<br>Giorno di riposo: puoi aggiungere un allenamento nel calendario Intervals.icu.</div>`;
}

function oggiView() {
  if (!hasData()) return onboardingHtml();
  const today = ctx.today;
  const w = ctx.wByDate.get(today) || {};
  const r = readinessInfo(today);
  const fit = getFitness(today);
  const info = dayLoadInfo(today);
  const t = targetsFor(today);
  const nut = nutritionTotals(today);
  const remaining = t.kcalTarget - nut.kcal;
  const pct = t.kcalTarget ? clamp(nut.kcal / t.kcalTarget * 100, 0, 100) : 0;
  const week = [];
  const ws = weekStart(today);
  for (let i = 0; i < 7; i++) week.push(addDaysStr(ws, i));
  const weekInfo = week.map((d) => dayLoadInfo(d));
  const weekActual = weekInfo.reduce((s, x) => s + x.actual, 0);
  const weekPlanned = weekInfo.reduce((s, x) => s + (x.actual > 0 ? 0 : x.planned), 0);
  const weekMin = weekInfo.reduce((s, x) => s + (x.isActual ? x.movingMin : 0), 0);
  const signals = buildSignals();
  const wi = weightInfo();
  const windowLabel = (state.diet && state.diet.waterTargetMl) || 2500;
  return `
<section class="view-head">
  <p class="kicker">${esc(fmtDate(today))}</p>
  <h1 class="title">Oggi</h1>
</section>
<div class="grid oggi-grid">
  <article class="card ink">
    <div class="card-head"><span class="kicker">Pronto</span><span class="pill" style="background:rgba(237,241,233,.12);color:#edf1e9">${esc(readinessLabel(r.score))}</span></div>
    <div class="ring-wrap">
      <div>${ring(r.score, 78, 7, '#d9f24a', 'rgba(237,241,233,.18)')}</div>
      <div>
        <div class="display">${r.score}<span class="unit">/100</span></div>
        <p class="mini" style="margin-top:4px">${r.source === 'intervals' ? 'Readiness Intervals' : 'Stima della plancia'}</p>
      </div>
    </div>
    <div class="metric-grid">
      <div class="metric"><div class="metric-value">${w.sleepHours != null ? fmtNum(w.sleepHours, 1) + ' h' : '—'}</div><div class="metric-label">Sonno</div></div>
      <div class="metric"><div class="metric-value">${w.hrv != null ? fmtNum(w.hrv) + ' ms' : '—'}</div><div class="metric-label">HRV</div></div>
      <div class="metric"><div class="metric-value">${w.restingHr != null ? fmtNum(w.restingHr) + ' bpm' : '—'}</div><div class="metric-label">FC riposo</div></div>
    </div>
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Sessione di oggi</span><button class="link-btn" data-action="tab" data-tab="allenamento">Tutte</button></div>
    ${sessionTodayHtml(info)}
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Bilancio energetico</span><button class="link-btn" data-action="tab" data-tab="nutrizione">Diario</button></div>
    <div class="ring-wrap">
      ${ring(pct, 64, 6, '#0e5a44', 'rgba(17,25,32,.09)')}
      <div>
        <div class="display sm">${remaining >= 0 ? fmtNum(remaining) : '+' + fmtNum(Math.abs(remaining))}<span class="unit">kcal ${remaining >= 0 ? 'rimaste' : 'oltre'}</span></div>
        <p class="mini" style="margin-top:4px">${fmtNum(nut.kcal)} / ${fmtNum(t.kcalTarget)} kcal, P ${fmtNum(nut.protein)}/${fmtNum(t.proteinTarget)}, C ${fmtNum(nut.carbs)}/${fmtNum(t.carbsTarget)}, G ${fmtNum(nut.fat)}/${fmtNum(t.fatTarget)}</p>
      </div>
    </div>
    <div class="macro-list" style="margin-top:14px">
      ${macroBar('Proteine', nut.protein, t.proteinTarget, '#ff5233')}
      ${macroBar('Carboidrati', nut.carbs, t.carbsTarget, '#0e5a44')}
      ${macroBar('Grassi', nut.fat, t.fatTarget, '#dfa93a')}
    </div>
    ${t.extraCarbs > 0 ? `<p class="hint" style="margin-top:10px">${icon('bolt', 13)} Carico di oggi: +${fmtNum(t.extraCarbs)} g di carboidrati rispetto a un giorno senza allenamento.</p>` : ''}
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Forma</span><span class="mini">${fit.source === 'intervals' ? 'Intervals' : 'stima'}</span></div>
    <div class="metric-grid" style="margin-top:0">
      <div class="metric"><div class="metric-value">${fmtNum(fit.ctl, 1)}</div><div class="metric-label">Fitness</div></div>
      <div class="metric"><div class="metric-value">${fmtNum(fit.atl, 1)}</div><div class="metric-label">Fatica</div></div>
      <div class="metric"><div class="metric-value" style="color:${fit.form >= 0 ? '#0e5a44' : '#ff5233'}">${fit.form > 0 ? '+' : ''}${fmtNum(fit.form, 1)}</div><div class="metric-label">Forma</div></div>
    </div>
    <div class="row wrap" style="margin-top:12px;gap:8px"><span class="pill ${fit.form >= 5 ? 'good' : fit.form > -10 ? 'muted' : 'alert'}">${esc(formLabel(fit.form))}</span><span class="mini">Ramp 7g: ${ramp7(today) > 0 ? '+' : ''}${fmtNum(ramp7(today), 1)}</span></div>
  </article>
</div>
<div class="grid two-col">
  <article class="card">
    <div class="card-head"><span class="kicker">Questa settimana</span><span class="mini">${fmtNum(weekActual)} carico, ${fmtDur(weekMin)}</span></div>
    ${weekBarsHtml(week, { values: true })}
    <div class="row between" style="margin-top:12px"><span class="mini">Fatto</span><span class="mini">Pianificato ${fmtNum(weekPlanned)}</span></div>
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Segnali</span></div>
    ${signalsHtml(signals)}
  </article>
</div>
<div class="grid two-col">
  <article class="card">
    <div class="card-head"><span class="kicker">Diario di oggi</span><button class="link-btn" data-action="tab" data-tab="nutrizione">Apri</button></div>
    <div class="row between" style="align-items:flex-end">
      <div><div class="display sm">${nut.count}</div><p class="mini">pasti registrati</p></div>
      <div style="text-align:right"><div class="display sm">${fmtNum(nut.waterMl / 1000, 1)}<span class="unit">L</span></div><p class="mini">acqua su ${fmtNum(windowLabel / 1000, 1)} L</p></div>
    </div>
    <div class="row" style="margin-top:14px;gap:8px">
      <button class="btn small" data-action="open-meal" data-meal="${defaultMealForNow()}" data-date="${today}">${icon('plus', 15)} Pasto</button>
      <button class="btn small" data-action="water-add" data-date="${today}">${icon('drop', 15)} +250 ml</button>
    </div>
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Peso</span><button class="link-btn" data-action="tab" data-tab="corpo">Corpo</button></div>
    <div class="row between" style="align-items:flex-end">
      <div><div class="display sm">${wi.weight != null ? fmtNum(wi.weight, 1) : '—'}<span class="unit">kg</span></div><p class="mini">${wi.latest ? esc(fmtDate(wi.latest.date, { day: 'numeric', month: 'short' })) : 'nessuna misura'}</p></div>
      <span class="pill ${wi.delta7 == null ? 'muted' : wi.delta7 <= 0 ? 'good' : 'alert'}">${wi.delta7 != null ? (wi.delta7 > 0 ? '+' : '') + fmtNum(wi.delta7, 1) + ' kg, 7g' : '—'}</span>
    </div>
  </article>
</div>`;
}

function allenamentoView() {
  if (!hasData()) return needDataHtml('Allenamento');
  const today = ctx.today;
  const dates = [];
  for (let i = -6; i <= 7; i++) dates.push(addDaysStr(today, i));
  const infos = dates.map((d) => dayLoadInfo(d));
  const actual7 = infos.slice(0, 7).reduce((s, x) => s + x.actual, 0);
  const planned7 = infos.slice(7).reduce((s, x) => s + x.planned, 0);
  const weekActs = ctx.activities.filter((a) => a.date >= addDaysStr(today, -6) && a.date <= today);
  const km7 = weekActs.reduce((s, a) => s + (Number(a.distanceKm) || 0), 0);
  const min7 = weekActs.reduce((s, a) => s + (Number(a.movingMin) || 0), 0);
  const fs = fitnessSeries(28);
  const sp = sportTotals(28);
  const recent = ctx.activities.slice(0, 12);
  const upcoming = ctx.events
    .filter((e) => e.date >= today && e.date <= addDaysStr(today, 14))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const fitToday = getFitness(today);
  return `
<section class="view-head">
  <p class="kicker">CARICO & CALENDARIO</p>
  <h1 class="title">Allenamento</h1>
  <p class="subtitle">Tutte le discipline, non solo bici.</p>
</section>
<div class="grid">
  <article class="card">
    <div class="card-head"><span class="kicker">Ultimi 7 giorni</span><span class="mini">${fmtNum(actual7)} carico, ${fmtDur(min7)}, ${fmtNum(km7, 1)} km</span></div>
    ${weekBarsHtml(dates, { values: false })}
    <div class="row wrap" style="margin-top:10px;gap:8px"><span class="pill good">Fatto</span><span class="pill coral">Pianificato ${fmtNum(planned7)}</span></div>
  </article>
</div>
<div class="grid two-col">
  <article class="card">
    <div class="card-head"><span class="kicker">Forma, 28 giorni</span></div>
    <div class="row wrap" style="align-items:baseline;gap:16px">
      <span><span class="display sm">${fmtNum(fitToday.ctl, 1)}</span><span class="unit">fitness</span></span>
      <span><span class="display sm">${fmtNum(fitToday.atl, 1)}</span><span class="unit">fatica</span></span>
      <span><span class="display sm" style="color:${fitToday.form >= 0 ? '#0e5a44' : '#ff5233'}">${fitToday.form > 0 ? '+' : ''}${fmtNum(fitToday.form, 1)}</span><span class="unit">forma</span></span>
    </div>
    ${svgChart(fs, [{ key: 'ctl', color: '#0e5a44', width: 2.4 }, { key: 'atl', color: '#ff5233', width: 2 }], { label: 'Fitness e fatica negli ultimi 28 giorni' })}
    <div class="row wrap" style="gap:14px;margin-top:8px"><span class="mini"><span class="legend-dot" style="background:#0e5a44"></span>Fitness (CTL)</span><span class="mini"><span class="legend-dot" style="background:#ff5233"></span>Fatica (ATL)</span></div>
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Carico per sport, 28 giorni</span></div>
    ${sp.length ? sp.map((x) => {
      const pct = x.load && sp[0].load ? Math.round(x.load / sp[0].load * 100) : 0;
      return `<div class="sport-row"><div class="row between" style="margin-bottom:4px"><span class="row" style="gap:6px"><span class="mini" style="font-weight:600;color:var(--ink)">${esc(x.group)}</span><span class="mini">${fmtNum(x.load)}, ${fmtDur(x.min)}</span></span><span class="mini">${fmtNum(pct)}%</span></div><div class="progress"><span style="width:${Math.max(4, pct)}%;background:${SPORTS[x.group] ? SPORTS[x.group].color : '#0e5a44'}"></span></div></div>`;
    }).join('') : `<div class="empty-mini">Nessuna attività negli ultimi 28 giorni.</div>`}
  </article>
</div>
<div class="grid two-col">
  <article class="card">
    <div class="card-head"><span class="kicker">Prossimi allenamenti</span><span class="mini">${upcoming.length} in 14 giorni</span></div>
    ${upcoming.length ? upcoming.slice(0, 10).map((e) =>
      `<div class="event-row"><div class="event-date"><div class="event-day">${dayNum(e.date)}</div><div class="event-wd">${esc(dayShort(e.date))}</div></div><div class="grow"><div class="row between" style="align-items:flex-start;gap:8px"><div class="event-name">${esc(e.name)}</div><span class="pill ${eventPillClass(e)}">${esc(eventCategoryLabel(e.category))}</span></div><div class="event-desc">${esc([e.time, e.load ? 'carico ' + fmtNum(e.load) : '', e.movingMin ? fmtDur(e.movingMin) : ''].filter(Boolean).join(', '))}${e.description ? ', ' + esc(e.description) : ''}</div></div></div>`
    ).join('') : `<div class="empty-mini">Nessun allenamento pianificato nei prossimi 14 giorni.</div>`}
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Attività recenti</span><span class="mini">${recent.length}</span></div>
    ${recent.length ? `<div class="list">${recent.map((a) =>
      `<button class="row-btn" data-action="open-activity" data-id="${esc(a.id)}">${sportBadge(a.group)}<div class="row-main"><div class="row-title row-name">${esc(a.name)}</div><div class="row-meta">${esc(fmtDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' }))}${a.time ? ', ' + esc(a.time) : ''}, ${fmtDur(a.movingMin)}${a.distanceKm ? ', ' + fmtNum(a.distanceKm, 1) + ' km' : ''}</div></div><div class="row-right"><div class="row-title">${fmtNum(a.load)}</div><div class="row-meta">carico</div></div></button>`
    ).join('')}</div>` : `<div class="empty-mini">Nessuna attività recente. Sincronizza Intervals.icu.</div>`}
  </article>
</div>`;
}

function nutrizioneView() {
  const today = ctx.today;
  const date = ui.nutDate || today;
  const t = targetsFor(date);
  const nut = nutritionTotals(date);
  const remaining = t.kcalTarget - nut.kcal;
  const pct = t.kcalTarget ? clamp(nut.kcal / t.kcalTarget * 100, 0, 100) : 0;
  const waterTarget = Number(state.diet && state.diet.waterTargetMl) || 2500;
  const waterPct = clamp(nut.waterMl / waterTarget * 100, 0, 100);
  const quick = [
    ...PRESET_FOODS.map((f, i) => ({ ...f, id: 'preset-' + i })),
    ...(state.foods || []).map((f) => ({ ...f, id: 'custom-' + f.id }))
  ];
  let sumK = 0;
  let sumP = 0;
  let daysLogged = 0;
  for (let i = 0; i < 7; i++) {
    const tt = nutritionTotals(addDaysStr(today, -i));
    if (tt.count > 0) { sumK += tt.kcal; sumP += tt.protein; daysLogged++; }
  }
  const avg7 = { kcal: daysLogged ? sumK / daysLogged : 0, protein: daysLogged ? sumP / daysLogged : 0, days: daysLogged };
  const defaultMeal = defaultMealForNow();
  return `
<section class="view-head">
  <p class="kicker">CARBURANTE & DIETE</p>
  <h1 class="title">Nutrizione</h1>
  <p class="subtitle">Il cibo segue l’allenamento: più carico, più carboidrati.</p>
</section>
<article class="card" style="margin-bottom:12px">
  <div class="row between">
    <button class="icon-btn" data-action="day-prev" aria-label="Giorno prima">${icon('chevL')}</button>
    <div style="text-align:center"><p class="kicker">${esc(fmtDate(date))}</p>${date !== today ? `<button class="link-btn" data-action="day-today">Torna a oggi</button>` : `<span class="mini">Oggi</span>`}</div>
    <button class="icon-btn" data-action="day-next" aria-label="Giorno dopo">${icon('chevR')}</button>
  </div>
</article>
<div class="grid two-col">
  <article class="card">
    <div class="card-head"><span class="kicker">Bilancio</span><span class="mini">${fmtNum(nut.kcal)} / ${fmtNum(t.kcalTarget)} kcal</span></div>
    <div class="ring-wrap">
      ${ring(pct, 78, 7, '#0e5a44', 'rgba(17,25,32,.09)')}
      <div>
        <div class="display sm">${remaining >= 0 ? fmtNum(remaining) : '+' + fmtNum(Math.abs(remaining))}<span class="unit">kcal ${remaining >= 0 ? 'rimaste' : 'oltre'}</span></div>
        <p class="mini" style="margin-top:4px">Obiettivo ${fmtNum(t.kcalTarget)} kcal, carico ${fmtNum(t.load)}, ${fmtNum(t.steps)} passi</p>
      </div>
    </div>
    <div class="macro-list" style="margin-top:16px">
      ${macroBar('Proteine', nut.protein, t.proteinTarget, '#ff5233')}
      ${macroBar('Carboidrati', nut.carbs, t.carbsTarget, '#0e5a44')}
      ${macroBar('Grassi', nut.fat, t.fatTarget, '#dfa93a')}
    </div>
    ${t.extraCarbs > 0 ? `<p class="hint" style="margin-top:10px">${icon('bolt', 13)} Carico di oggi: +${fmtNum(t.extraCarbs)} g di carboidrati rispetto a un giorno senza allenamento.</p>` : ''}
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Acqua</span><span class="mini">${fmtNum(nut.waterMl)} / ${fmtNum(waterTarget)} ml</span></div>
    <div class="display sm">${fmtNum(nut.waterMl / 1000, 1)}<span class="unit">L</span></div>
    <div class="progress" style="margin-top:10px"><span style="width:${waterPct}%;background:#2a5fd0"></span></div>
    <div class="form-actions" style="margin-top:14px">
      <button class="btn small" data-action="water-add" data-date="${date}">${icon('plus', 15)} 250 ml</button>
      <button class="btn small ghost" data-action="water-sub" data-date="${date}">− 250 ml</button>
    </div>
    <div class="divider"></div>
    <div class="card-head" style="margin-bottom:8px"><span class="kicker">Diete</span></div>
    <form data-form="diet">
      <div class="field-row">
        <label class="field"><span>Obiettivo</span><select class="input" data-diet-field="goal">${[['performance', 'Performance'], ['maintain', 'Mantenimento'], ['cut', 'Cut'], ['gain', 'Massa']].map(([k, l]) => `<option value="${k}"${state.diet.goal === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field"><span>Proteine g/kg</span><input class="input" type="number" inputmode="decimal" step="0.1" min="0.6" max="3" value="${esc(state.diet.proteinPerKg)}" data-diet-field="proteinPerKg"></label>
      </div>
      <div class="field-row">
        <label class="field"><span>Grassi g/kg</span><input class="input" type="number" inputmode="decimal" step="0.1" min="0.4" max="2" value="${esc(state.diet.fatPerKg)}" data-diet-field="fatPerKg"></label>
        <label class="field"><span>Acqua ml</span><input class="input" type="number" inputmode="numeric" step="100" min="500" max="6000" value="${esc(state.diet.waterTargetMl || 2500)}" data-diet-field="waterTargetMl"></label>
      </div>
    </form>
    <p class="hint">P ${fmtNum(t.proteinTarget)} g, C ${fmtNum(t.carbsTarget)} g, G ${fmtNum(t.fatTarget)} g. Il fabbisogno parte dal metabolismo basale, più passi e carico di allenamento.</p>
  </article>
</div>
<div class="grid two-col">
  <article class="card">
    <div class="card-head"><span class="kicker">Pasti</span><span class="mini">${nut.count} registrati</span></div>
    ${MEALS.map((m) => {
      const ms = nut.meals.filter((x) => (x.meal || 'spuntino') === m.key);
      const sum = ms.reduce((s, x) => s + (Number(x.kcal) || 0), 0);
      return `<div class="meal-section"><div class="row between" style="margin-bottom:4px"><span class="kicker">${esc(m.label)}</span><span class="row" style="gap:8px"><span class="mini">${fmtNum(sum)} kcal</span><button class="btn small ghost" data-action="open-meal" data-meal="${m.key}" data-date="${date}" aria-label="Aggiungi ${esc(m.label)}">${icon('plus', 14)}</button></span></div>${ms.length ? `<ul class="meal-list">${ms.map((x) =>
        `<li class="meal-item"><div class="row-main"><div class="row-name">${esc(x.name)}</div><div class="row-meta">${fmtNum(x.kcal)} kcal, P ${fmtNum(x.protein)}, C ${fmtNum(x.carbs)}, G ${fmtNum(x.fat)}</div></div><button class="icon-btn small" data-action="delete-meal" data-id="${esc(x.id)}" data-date="${date}" aria-label="Elimina ${esc(x.name)}">${icon('trash', 16)}</button></li>`
      ).join('')}</ul>` : `<p class="empty-mini" style="padding:4px 0">Niente registrato.</p>`}</div>`;
    }).join('')}
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Aggiunta rapida</span><button class="link-btn" data-action="open-meal" data-meal="${defaultMeal}" data-date="${date}">Nuovo</button></div>
    <div class="quick-grid">${quick.slice(0, 18).map((f) =>
      `<button class="quick-food" data-action="open-meal" data-food="${esc(f.id)}" data-meal="${defaultMeal}" data-date="${date}"><span class="quick-name">${esc(f.name)}</span><span class="quick-kcal">${fmtNum(f.kcal)} kcal</span></button>`
    ).join('')}</div>
    <div class="divider"></div>
    <div class="card-head" style="margin-bottom:8px"><span class="kicker">Medie 7 giorni</span></div>
    <div class="metric-grid" style="margin-top:0">
      <div class="metric"><div class="metric-value">${daysLogged ? fmtNum(avg7.kcal) : '—'}</div><div class="metric-label">kcal/giorno</div></div>
      <div class="metric"><div class="metric-value">${daysLogged ? fmtNum(avg7.protein) + ' g' : '—'}</div><div class="metric-label">proteine</div></div>
      <div class="metric"><div class="metric-value">${avg7.days}/7</div><div class="metric-label">giorni</div></div>
    </div>
    <p class="hint" style="margin-top:10px">Cibi personalizzati e preferiti: quelli che salvi dal diario compaiono qui.</p>
  </article>
</div>`;
}

function corpoView() {
  const wi = weightInfo();
  const current = wi.weight;
  const ms = Array.isArray(state.body && state.body.measurements)
    ? [...state.body.measurements].sort((a, b) => String(b.date).localeCompare(String(a.date)))
    : [];
  const series = wi.series.map((s) => ({ date: s.date, kg: s.kg }));
  const profile = state.profile;
  return `
<section class="view-head">
  <p class="kicker">PESO, MISURE, PROFILO</p>
  <h1 class="title">Corpo</h1>
  <p class="subtitle">La tendenza conta più del singolo numero.</p>
</section>
<div class="grid two-col">
  <article class="card">
    <div class="card-head"><span class="kicker">Peso</span><span class="mini">${wi.latest ? esc(fmtDate(wi.latest.date, { day: 'numeric', month: 'short' })) : '—'}</span></div>
    <div class="row" style="align-items:baseline;gap:14px">
      <span class="display">${wi.weight != null ? fmtNum(wi.weight, 1) : '—'}<span class="unit">kg</span></span>
      <span class="pill ${wi.delta7 == null ? 'muted' : wi.delta7 <= 0 ? 'good' : 'alert'}">${wi.delta7 != null ? (wi.delta7 > 0 ? '+' : '') + fmtNum(wi.delta7, 1) + ' kg, 7g' : '—'}</span>
    </div>
    ${series.length >= 2 ? svgChart(series, [{ key: 'kg', color: '#0e5a44', width: 2.4 }], { label: 'Andamento del peso' }) : `<p class="empty-mini">Aggiungi almeno due misure per vedere la tendenza.</p>`}
    <div class="row between" style="margin-top:8px"><span class="mini">${series.length} misure</span><span class="mini">${wi.delta28 != null ? '28g: ' + (wi.delta28 > 0 ? '+' : '') + fmtNum(wi.delta28, 1) + ' kg' : ''}</span></div>
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Aggiungi misura</span></div>
    <form data-form="measurement">
      <div class="field-row">
        <label class="field"><span>Data</span><input class="input" type="date" name="date" value="${ctx.today}"></label>
        <label class="field"><span>Peso kg</span><input class="input" type="number" inputmode="decimal" step="0.1" name="weightKg" value="${current != null ? round1(current) : ''}" placeholder="75.0"></label>
      </div>
      <div class="field-row">
        <label class="field"><span>Vita cm</span><input class="input" type="number" inputmode="decimal" step="0.5" name="waistCm" placeholder="82"></label>
        <label class="field"><span>Torace cm</span><input class="input" type="number" inputmode="decimal" step="0.5" name="chestCm" placeholder="98"></label>
      </div>
      <label class="field"><span>Note</span><input class="input" name="notes" placeholder="Mattino, a digiuno"></label>
      <button class="btn primary full" type="submit">${icon('plus', 16)} Salva misura</button>
    </form>
  </article>
</div>
<div class="grid two-col">
  <article class="card">
    <div class="card-head"><span class="kicker">Misure recenti</span><span class="mini">${ms.length}</span></div>
    ${ms.length ? ms.slice(0, 12).map((m) =>
      `<div class="row between" style="padding:9px 0;border-bottom:1px solid var(--line)"><div><div class="row-title">${esc(fmtDate(m.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</div><div class="row-meta">${esc([m.weightKg != null ? fmtNum(m.weightKg, 1) + ' kg' : '', m.waistCm != null ? 'vita ' + fmtNum(m.waistCm, 1) + ' cm' : '', m.chestCm != null ? 'torace ' + fmtNum(m.chestCm, 1) + ' cm' : '', m.notes || ''].filter(Boolean).join(', '))}</div></div><button class="icon-btn small" data-action="delete-measurement" data-id="${esc(m.id)}" aria-label="Elimina misura">${icon('trash', 16)}</button></div>`
    ).join('') : `<div class="empty-mini">Nessuna misura manuale. Il peso sincronizzato da Intervals compare qui.</div>`}
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Profilo</span></div>
    <form data-form="profile">
      <div class="field-row">
        <label class="field"><span>Sesso</span><select class="input" data-profile-field="sex"><option value="M"${profile.sex === 'M' ? ' selected' : ''}>Uomo</option><option value="F"${profile.sex === 'F' ? ' selected' : ''}>Donna</option></select></label>
        <label class="field"><span>Anno di nascita</span><input class="input" type="number" inputmode="numeric" min="1940" max="2012" data-profile-field="birthYear" value="${esc(profile.birthYear)}"></label>
      </div>
      <label class="field"><span>Altezza cm</span><input class="input" type="number" inputmode="numeric" min="120" max="230" data-profile-field="heightCm" value="${esc(profile.heightCm)}"></label>
    </form>
    <p class="hint">Servono per stimare metabolismo basale, fabbisogno e obiettivi. Restano in questa plancia, non nel cloud pubblico.</p>
  </article>
</div>`;
}

function coachView() {
  const signals = buildSignals();
  const prompt = coachPromptText();
  return `
<section class="view-head">
  <p class="kicker">IL TUO METODO</p>
  <h1 class="title">Coach</h1>
  <p class="subtitle">Le regole valgono qui e nella chat di FreeMilk.</p>
</section>
<div class="grid two-col">
  <article class="card">
    <div class="card-head"><span class="kicker">Regole di coaching</span></div>
    <form data-form="rules">
      <label class="field"><span>Cosa devo sapere</span><textarea class="input textarea" name="rules" placeholder="Es. domenica uscita lunga, mai due giorni duri di fila, ...">${esc(state.rules || '')}</textarea></label>
      <button class="btn primary full" type="submit">${icon('check', 16)} Salva regole</button>
    </form>
    <p class="hint" style="margin-top:10px">Restano in Supabase e il coach le legge dalla plancia. Scrivile con calma: sono il tuo metodo.</p>
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Segnali di oggi</span></div>
    ${signalsHtml(signals)}
  </article>
</div>
<article class="card">
  <div class="card-head"><span class="kicker">Riepilogo per la chat</span></div>
  <p class="hint">Apri la chat di FreeMilk, incolla questo riepilogo e chiedi al coach. Garmin MCP e Nutrition MCP sono già collegati in chat.</p>
  <pre class="prompt-box">${esc(prompt)}</pre>
  <div class="form-actions"><button class="btn primary" data-action="copy-coach-prompt">${icon('copy', 16)} Copia riepilogo</button></div>
</article>`;
}

function integrazioniView() {
  const s = settings;
  const ws = getWorkspace();
  const errors = (state.intervals && state.intervals.errors) || [];
  const lastSync = state.intervals && state.intervals.fetchedAt;
  const cloudPill = cloud.status === 'error' ? 'coral' : cloud.status === 'ok' ? 'good' : cloud.status === 'off' ? 'muted' : 'muted';
  const cloudLabel = cloud.status === 'error' ? 'Errore' : cloud.status === 'ok' ? 'Salvato' : cloud.status === 'off' ? 'Non attivo' : 'In attesa';
  return `
<section class="view-head">
  <p class="kicker">COLLEGAMENTI & DATI</p>
  <h1 class="title">Integrazioni</h1>
  <p class="subtitle">Tutto gratis: API key personale, nessun abbonamento.</p>
</section>
<div class="grid two-col">
  <article class="card">
    <div class="card-head"><span class="kicker">Intervals.icu</span><span class="pill ${lastSync ? 'good' : 'muted'}">${lastSync ? 'Collegato' : 'Da collegare'}</span></div>
    <form data-form="settings">
      <label class="field"><span>Athlete ID</span><input class="input" name="athleteId" value="${esc(s.athleteId || '')}" placeholder="i123456" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <label class="field"><span>API key</span><input class="input" name="apiKey" type="password" value="${esc(s.apiKey || '')}" placeholder="La tua API key personale" autocomplete="off" spellcheck="false"></label>
      <p class="hint">In Intervals.icu, Settings → Developer trovi la API key; l’Athlete ID è nel profilo e inizia con <span class="code">i</span>. La API key resta su questo dispositivo e viene mandata solo al server della plancia per il sync; non finisce in Supabase.</p>
      <div class="form-actions">
        <button class="btn primary" type="submit">Salva</button>
        <button class="btn" type="button" data-action="test-sync"${syncBusy ? ' disabled' : ''}>${icon('check', 15)} Prova</button>
        <button class="btn" type="button" data-action="sync-now"${syncBusy ? ' disabled' : ''}>${icon('refresh', 15)} Sincronizza ora</button>
      </div>
    </form>
    ${lastSync ? `<p class="hint" style="margin-top:10px">Ultimo sync: ${esc(timeAgo(lastSync))} fa.</p>` : ''}
    ${errors.length ? `<div class="divider"></div><p class="kicker">Avvisi</p><ul class="list-clean">${errors.map((e) => `<li class="mini">• ${esc(e)}</li>`).join('')}</ul>` : ''}
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Cloud della plancia</span><span class="pill ${cloudPill}">${cloudLabel}</span></div>
    <p class="hint">I dati della plancia (allenamenti sincronizzati, diario, diete, misure, regole) vengono salvati in una riga privata Supabase. Senza la chiave workspace nessuno può leggere quella riga. Se la tabella non è ancora creata, la plancia salva solo in locale.</p>
    <div class="kv-list">
      <div class="kv"><span>Workspace</span><span><span class="code">${esc(ws.slice(0, 8))}…</span> <button class="link-btn" data-action="copy-workspace">Copia</button></span></div>
      <div class="kv"><span>Ultimo salvataggio</span><span>${cloud.last ? esc(timeAgo(cloud.last)) + ' fa' : '—'}</span></div>
    </div>
    ${cloud.error ? `<p class="hint" style="color:var(--flame);margin-top:8px">Cloud: ${esc(cloud.error)}</p>` : ''}
    ${cloud.disabled ? `<p class="hint" style="margin-top:8px">Per attivare il cloud, applica <span class="code">supabase/migrations/0001_sc_state.sql</span> al progetto Supabase. La plancia continua a funzionare in locale.</p>` : ''}
    <div class="form-actions"><button class="btn" data-action="push-cloud">${icon('cloud', 15)} Riprova cloud</button></div>
  </article>
</div>
<div class="grid two-col">
  <article class="card">
    <div class="card-head"><span class="kicker">Integrazioni in chat</span></div>
    <div class="kv-list">
      <div class="kv"><span>Garmin MCP (missingmcp)</span><span>Collegato in FreeMilk</span></div>
      <div class="kv"><span>Nutrition MCP</span><span>Collegato in FreeMilk</span></div>
      <div class="kv"><span>Intervals.icu REST</span><span>${lastSync ? 'Attivo' : 'Da collegare'}</span></div>
      <div class="kv"><span>Supabase</span><span>${cloud.status === 'error' ? 'Errore' : cloud.status === 'ok' ? 'Attivo' : cloud.disabled ? 'Non attivo' : 'Locale'}</span></div>
    </div>
    <p class="hint" style="margin-top:10px">Garmin MCP porta sonno, Body Battery, readiness, forza e diario Garmin; Nutrition MCP il cibo; intervals.icu REST allenamenti, wellness e calendario (anche HUAWEI Health).</p>
  </article>
  <article class="card">
    <div class="card-head"><span class="kicker">Dati</span></div>
    <div class="form-actions">
      <button class="btn" data-action="export-json">${icon('down', 15)} Esporta JSON</button>
      ${state.demo
        ? `<button class="btn ghost" data-action="clear-demo">${icon('x', 15)} Rimuovi demo</button>`
        : `<button class="btn ghost" data-action="load-demo">${icon('compass', 15)} Carica demo</button>`}
    </div>
    <p class="hint" style="margin-top:10px">L’export contiene solo i dati della plancia, nessuna API key. La API key di Intervals.icu non è mai salvata nel cloud.</p>
  </article>
</div>`;
}

// ---------- modals ----------
function openMealModal(mealType, food, date) {
  const f = food || {};
  const mtype = mealType || defaultMealForNow();
  const day = date || ui.nutDate || todayStr();
  const html = `
<div class="modal-head">
  <div><p class="kicker">Diario, ${esc(day)}</p><h2>${food ? 'Aggiungi pasto' : 'Nuovo pasto'}</h2></div>
  <button class="icon-btn" data-action="close-modal" aria-label="Chiudi">${icon('x')}</button>
</div>
<form data-form="meal" data-meal="${esc(mtype)}" data-date="${esc(day)}">
  <label class="field"><span>Alimento</span><input class="input" name="name" required placeholder="Es. Pasta al pomodoro" value="${esc(f.name || '')}" autocomplete="off"></label>
  <div class="field-row">
    <label class="field"><span>Kcal</span><input class="input" name="kcal" inputmode="decimal" type="number" step="1" min="0" placeholder="0" value="${f.kcal != null ? esc(f.kcal) : ''}"></label>
    <label class="field"><span>Proteine g</span><input class="input" name="protein" inputmode="decimal" type="number" step="0.1" min="0" placeholder="0" value="${f.protein != null ? esc(f.protein) : ''}"></label>
  </div>
  <div class="field-row">
    <label class="field"><span>Carboidrati g</span><input class="input" name="carbs" inputmode="decimal" type="number" step="0.1" min="0" placeholder="0" value="${f.carbs != null ? esc(f.carbs) : ''}"></label>
    <label class="field"><span>Grassi g</span><input class="input" name="fat" inputmode="decimal" type="number" step="0.1" min="0" placeholder="0" value="${f.fat != null ? esc(f.fat) : ''}"></label>
  </div>
  <label class="field"><span>Pasto</span><select class="input" name="meal">${MEALS.map((m) => `<option value="${m.key}"${m.key === mtype ? ' selected' : ''}>${m.label}</option>`).join('')}</select></label>
  <label class="row" style="gap:8px;margin:2px 0 12px"><input type="checkbox" name="save" style="width:18px;height:18px;accent-color:var(--moss)"><span class="mini">Salva tra i preferiti</span></label>
  <div class="form-actions"><button type="submit" class="btn primary full">Aggiungi pasto</button></div>
</form>`;
  openModal(html, (m) => {
    const input = m.querySelector('input[name="name"]');
    if (input && !food) input.focus();
  });
}

function openActivityModal(id) {
  const a = (ctx.activities || []).find((x) => String(x.id) === String(id));
  if (!a) return;
  const html = `
<div class="modal-head">
  <div><p class="kicker">${esc(a.group)}, ${esc(fmtDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</p><h2>${esc(a.name)}</h2></div>
  <button class="icon-btn" data-action="close-modal" aria-label="Chiudi">${icon('x')}</button>
</div>
<div class="metric-grid" style="margin-top:0">
  <div class="metric"><div class="metric-value">${fmtNum(a.distanceKm, 1)}</div><div class="metric-label">km</div></div>
  <div class="metric"><div class="metric-value">${fmtDur(a.movingMin)}</div><div class="metric-label">tempo</div></div>
  <div class="metric"><div class="metric-value">${fmtNum(a.load)}</div><div class="metric-label">carico</div></div>
</div>
${a.avgHr != null || a.avgPower != null || a.elevationM != null ? `<div class="kv-list" style="margin-top:14px">` +
  `${a.avgHr != null ? `<div class="kv"><span>FC media</span><span>${fmtNum(a.avgHr)} bpm</span></div>` : ''}` +
  `${a.avgPower != null ? `<div class="kv"><span>Potenza media</span><span>${fmtNum(a.avgPower)} W</span></div>` : ''}` +
  `${a.elevationM != null ? `<div class="kv"><span>Dislivello</span><span>${fmtNum(a.elevationM)} m</span></div>` : ''}` +
  `</div>` : ''}
${a.description ? `<p class="hint" style="margin-top:14px;white-space:pre-wrap">${esc(a.description)}</p>` : ''}
<div class="form-actions" style="margin-top:16px"><button class="btn full" data-action="close-modal">Chiudi</button></div>`;
  openModal(html);
}

// ---------- data actions ----------
function syncFormIfAny() {
  const f = document.querySelector('form[data-form="settings"]');
  if (f) readSettingsForm(f);
}
function readSettingsForm(form) {
  const fd = new FormData(form);
  settings.athleteId = String(fd.get('athleteId') || '').trim();
  settings.apiKey = String(fd.get('apiKey') || '').trim();
  saveSettings();
}
async function runTest() {
  if (syncBusy) return;
  syncFormIfAny();
  const athleteId = String(settings.athleteId || '').trim();
  const apiKey = String(settings.apiKey || '').trim();
  if (!athleteId || !apiKey) { toast('Inserisci Athlete ID e API key'); return; }
  syncBusy = true;
  renderTopbar();
  try {
    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ athleteId, apiKey, tz: settings.tz, test: true })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok) throw new Error((data && data.error && data.error.message) || `Errore ${res.status}`);
    toast(data.athleteName ? `Connessione ok, ${data.athleteName}` : `Connessione ok${data.wellnessCount ? ', ' + data.wellnessCount + ' wellness oggi' : ''}`);
  } catch (err) {
    toast('Prova fallita: ' + (err.message || 'errore'));
  } finally {
    syncBusy = false;
    renderTopbar();
  }
}
async function runSync() {
  if (syncBusy) return;
  syncFormIfAny();
  const athleteId = String(settings.athleteId || '').trim();
  const apiKey = String(settings.apiKey || '').trim();
  if (!athleteId || !apiKey) { toast('Inserisci Athlete ID e API key'); ui.tab = 'integrazioni'; render(); return; }
  syncBusy = true;
  renderTopbar();
  try {
    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ athleteId, apiKey, tz: settings.tz })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok) throw new Error((data && data.error && data.error.message) || `Errore ${res.status}`);
    if (state.demo) state = defaultState();
    state.intervals = {
      fetchedAt: data.fetchedAt || new Date().toISOString(),
      timezone: data.timezone || settings.tz || null,
      profile: data.profile || null,
      wellness: Array.isArray(data.wellness) ? data.wellness : [],
      activities: Array.isArray(data.activities) ? data.activities : [],
      events: Array.isArray(data.events) ? data.events : [],
      range: data.range || null,
      errors: Array.isArray(data.errors) ? data.errors : []
    };
    state.demo = false;
    saveState();
    const warn = data.errors && data.errors.length ? `, ${data.errors.length} avvisi` : '';
    toast(`Dati sincronizzati${warn}`);
    render();
  } catch (err) {
    toast('Sync fallita: ' + (err.message || 'errore'));
  } finally {
    syncBusy = false;
    renderTopbar();
  }
}
function maybeAutoSync() {
  if (state.demo) return;
  if (!settings.athleteId || !settings.apiKey) return;
  const last = state.intervals && state.intervals.fetchedAt ? new Date(state.intervals.fetchedAt).getTime() : 0;
  if (!last || Date.now() - last > 4 * 3600 * 1000) runSync();
}
function exportJson() {
  const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), state }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `siviglino-${ctx.today || todayStr()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  toast('Export pronto');
}
function loadDemo() {
  if (!state.demo && hasData()) {
    if (!window.confirm('Caricare i dati demo? I dati locali della plancia verranno sostituiti. La API key resta salvata.')) return;
  }
  const st = defaultState();
  st.demo = true;
  st.profile = { ...st.profile, name: 'Siviglino', sex: 'M', birthYear: 1988, heightCm: 178, weightKg: 75 };
  st.diet = { ...st.diet, goal: 'performance', proteinPerKg: 1.9, fatPerKg: 0.9, waterTargetMl: 2800 };
  st.rules = 'Domenica uscita lunga in Z2. Mai due giorni duri di fila. Mercoledì qualità: soglia o intervalli. Venerdì facile o riposo se la forma è sotto -10. ...';
  const today = todayStr();
  const rnd = (i, salt = 1) => {
    const x = Math.sin((i + 1) * 12.9898 * salt) * 43758.5453;
    return x - Math.floor(x);
  };
  const wellness = [];
  const activities = [];
  let ctl = 44;
  let atl = 44;
  for (let i = 59; i >= 0; i--) {
    const d = addDaysStr(today, -i);
    const dow = parseDate(d).getDay();
    let load = 0;
    let type = '';
    let name = '';
    let distanceKm = 0;
    let movingMin = 0;
    let elevationM = 0;
    let avgHr = null;
    let avgPower = null;
    if (i > 0) {
      if (dow === 0) {
        load = 100 + Math.round(rnd(i, 3) * 40);
        type = 'Ride'; name = 'Lungo Z2';
        distanceKm = 68 + Math.round(rnd(i, 4) * 22);
        movingMin = 175 + Math.round(rnd(i, 5) * 30);
        elevationM = 350 + Math.round(rnd(i, 6) * 450);
        avgHr = 128 + Math.round(rnd(i, 7) * 10);
        avgPower = 160 + Math.round(rnd(i, 8) * 30);
      } else if (dow === 3) {
        load = 65 + Math.round(rnd(i, 3) * 30);
        type = 'Ride'; name = 'Soglia 3 × 10';
        distanceKm = 36 + Math.round(rnd(i, 4) * 12);
        movingMin = 75 + Math.round(rnd(i, 5) * 20);
        elevationM = 80 + Math.round(rnd(i, 6) * 120);
        avgHr = 152 + Math.round(rnd(i, 7) * 8);
        avgPower = 205 + Math.round(rnd(i, 8) * 35);
      } else if (dow === 1 || dow === 5) {
        load = 28 + Math.round(rnd(i, 3) * 18);
        type = 'Ride'; name = 'Recupero Z1';
        distanceKm = 22 + Math.round(rnd(i, 4) * 10);
        movingMin = 50 + Math.round(rnd(i, 5) * 15);
        elevationM = 40 + Math.round(rnd(i, 6) * 80);
        avgHr = 118 + Math.round(rnd(i, 7) * 10);
        avgPower = 125 + Math.round(rnd(i, 8) * 25);
      } else if (dow === 6) {
        load = 42 + Math.round(rnd(i, 3) * 25);
        type = 'Run'; name = 'Corsa facile';
        distanceKm = 7 + Math.round(rnd(i, 4) * 5);
        movingMin = 40 + Math.round(rnd(i, 5) * 15);
        elevationM = 40 + Math.round(rnd(i, 6) * 90);
        avgHr = 142 + Math.round(rnd(i, 7) * 12);
      }
      if (i % 9 === 0 && load === 0) {
        load = 55; type = 'Run'; name = 'Corsa progressiva';
        distanceKm = 9 + Math.round(rnd(i, 4) * 3); movingMin = 48; elevationM = 45; avgHr = 148;
      }
      if (i % 11 === 0 && load === 0) {
        load = 30; type = 'WeightTraining'; name = 'Forza, gambe';
        movingMin = 45; avgHr = 112;
      }
      if (i % 13 === 0 && load === 0) {
        load = 22; type = 'Swim'; name = 'Nuoto tecnica';
        distanceKm = 1.8; movingMin = 40; avgHr = 126;
      }
    }
    ctl += (load - ctl) / 42;
    atl += (load - atl) / 7;
    const form = ctl - atl;
    const sleepHours = round1(7.1 + (rnd(i, 11) - 0.5) * 1.5 - (load > 100 ? 0.35 : 0));
    const q = rnd(i, 12);
    const sleepQuality = q < 0.32 ? 1 : q < 0.62 ? 2 : q < 0.85 ? 3 : 4;
    const hrv = Math.round(62 + (rnd(i, 13) - 0.5) * 14 - (form < -5 ? 4 : 0));
    const restingHr = Math.round(49 + (rnd(i, 14) - 0.5) * 5 + (form < -5 ? 2 : 0));
    let fatigue = 1 + Math.round(rnd(i, 15));
    if (form < -8) fatigue = 3;
    else if (load > 100) fatigue = 2;
    const weightKg = round1(75.9 - (59 - i) * 0.012 + (rnd(i, 16) - 0.5) * 0.25);
    wellness.push({
      date: d,
      sleepHours,
      sleepScore: sleepQuality === 1 ? 90 : sleepQuality === 2 ? 80 : sleepQuality === 3 ? 65 : 50,
      sleepQuality,
      hrv,
      restingHr,
      weightKg,
      bodyFatPct: round1(16.4 + (rnd(i, 17) - 0.5) * 0.8),
      systolic: 118 + Math.round(rnd(i, 18) * 8),
      diastolic: 74 + Math.round(rnd(i, 19) * 6),
      spo2: 96 + Math.round(rnd(i, 20) * 2),
      steps: 6500 + Math.round(rnd(i, 21) * 6000),
      ctl: round1(ctl),
      atl: round1(atl),
      rampRate: null,
      readiness: null,
      stress: 1 + Math.round(rnd(i, 22) * 2),
      mood: rnd(i, 23) < 0.65 ? 1 : (rnd(i, 23) < 0.9 ? 2 : 3),
      fatigue: clamp(fatigue, 1, 4),
      soreness: clamp(fatigue + (rnd(i, 24) < 0.3 ? 1 : 0), 1, 4),
      motivation: null,
      injury: 1,
      notes: null
    });
    if (load > 0 && i > 0) {
      activities.push({
        id: 'demo-a-' + i,
        date: d,
        time: dow === 0 ? '08:30' : (dow === 4 ? '18:30' : '07:30'),
        type,
        group: sportGroup(type),
        name,
        distanceKm: round1(distanceKm),
        movingMin: Math.round(movingMin),
        elevationM: elevationM || null,
        avgHr,
        avgPower,
        load: Math.round(load),
        intensity: null,
        description: ''
      });
    }
  }
  const events = [
    { id: 'demo-e-1', date: today, time: '18:00', name: 'Soglia 3 × 10', category: 'WORKOUT', type: 'Ride', group: 'Bici', description: 'Riscaldamento 20′, 3 × 10′ a soglia con 5′ recupero, defaticamento 15′.', load: 82, movingMin: 80 },
    { id: 'demo-e-2', date: addDaysStr(today, 1), time: '07:30', name: 'Recupero Z1', category: 'WORKOUT', type: 'Ride', group: 'Bici', description: '45 minuti facili in Z1, cadenza alta.', load: 25, movingMin: 45 },
    { id: 'demo-e-3', date: addDaysStr(today, 2), time: '08:30', name: 'Lungo Z2', category: 'WORKOUT', type: 'Ride', group: 'Bici', description: '3 ore in Z2, cadenza 85–90, due borracce e gel ogni 45′.', load: 115, movingMin: 180 },
    { id: 'demo-e-4', date: addDaysStr(today, 4), time: '18:30', name: 'Forza, gambe', category: 'WORKOUT', type: 'WeightTraining', group: 'Forza', description: 'Squat, affondi, hip thrust, core. Serie 4 × 6.', load: 38, movingMin: 50 },
    { id: 'demo-e-5', date: addDaysStr(today, 6), time: '08:00', name: 'Gravel del riso', category: 'RACE_B', type: 'GravelRide', group: 'Bici', description: 'Gara gravel tra le risaie: 85 km, 4 ore.', load: 165, movingMin: 240 }
  ];
  const preset = (idx, meal, seed) => {
    const f = PRESET_FOODS[idx];
    return { id: `demo-m-${seed}-${idx}`, name: f.name, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat, meal, time: '' };
  };
  const nutrition = {};
  for (let i = 6; i >= 0; i--) {
    const d = addDaysStr(today, -i);
    const meals = [];
    meals.push(preset(4, 'colazione', i), preset(6, 'colazione', i), preset(10, 'colazione', i), preset(3, 'colazione', i));
    meals.push(preset(0, 'pranzo', i), preset(5, 'pranzo', i), preset(7, 'pranzo', i));
    meals.push(preset(1, 'cena', i), preset(11, 'cena', i), preset(2, 'cena', i));
    meals.push(preset(6, 'spuntino', i));
    nutrition[d] = {
      meals: i === 0 ? meals.slice(0, 7) : meals,
      waterMl: i === 0 ? 1250 : 1900 + Math.round(rnd(i, 5) * 600)
    };
  }
  st.body.measurements = [{
    id: 'demo-mis-1', date: today, weightKg: wellness[wellness.length - 1].weightKg,
    waistCm: 82.5, chestCm: 98, hipsCm: 95, notes: 'mattino, a digiuno'
  }];
  st.foods = [];
  st.nutrition = nutrition;
  st.intervals = {
    fetchedAt: new Date().toISOString(),
    timezone: 'Europe/Rome',
    profile: { name: 'Siviglino', timezone: 'Europe/Rome' },
    wellness, activities, events, range: null, errors: []
  };
  state = st;
  saveState();
  render();
  toast('Dati demo caricati');
}
function clearDemo() {
  if (!window.confirm('Rimuovere i dati demo? La plancia tornerà vuota (la API key resta salvata).')) return;
  state = defaultState();
  saveState();
  render();
  toast('Demo rimossa');
}

// ---------- delegated events ----------
document.addEventListener('click', (e) => {
  if (e.target && e.target.classList && e.target.classList.contains('modal-backdrop')) {
    closeModal();
    return;
  }
  const btn = e.target.closest ? e.target.closest('[data-action]') : null;
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === 'close-modal') { closeModal(); return; }
  if (action === 'tab') {
    closeModal();
    ui.tab = btn.dataset.tab || 'oggi';
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (action === 'open-meal') {
    openMealModal(btn.dataset.meal || defaultMealForNow(), findFood(btn.dataset.food), btn.dataset.date || ui.nutDate || todayStr());
    return;
  }
  if (action === 'delete-meal') {
    const date = btn.dataset.date || ui.nutDate || todayStr();
    const day = state.nutrition && state.nutrition[date];
    if (day && Array.isArray(day.meals)) {
      day.meals = day.meals.filter((m) => String(m.id) !== String(btn.dataset.id));
      saveState();
      render();
      toast('Pasto eliminato');
    }
    return;
  }
  if (action === 'water-add' || action === 'water-sub') {
    const date = btn.dataset.date || ui.nutDate || ctx.today || todayStr();
    const day = ensureDay(date);
    const delta = action === 'water-add' ? 250 : -250;
    day.waterMl = clamp((Number(day.waterMl) || 0) + delta, 0, 8000);
    saveState();
    render();
    if (action === 'water-add') toast('Acqua +250 ml');
    return;
  }
  if (action === 'day-prev') { ui.nutDate = addDaysStr(ui.nutDate || todayStr(), -1); render(); return; }
  if (action === 'day-next') { ui.nutDate = addDaysStr(ui.nutDate || todayStr(), 1); render(); return; }
  if (action === 'day-today') { ui.nutDate = todayStr(); render(); return; }
  if (action === 'open-activity') { openActivityModal(btn.dataset.id); return; }
  if (action === 'copy-workspace') { copyText(getWorkspace(), 'Chiave workspace copiata'); return; }
  if (action === 'copy-coach-prompt') { copyText(coachPromptText(), 'Riepilogo copiato'); return; }
  if (action === 'load-demo') { loadDemo(); return; }
  if (action === 'clear-demo') { clearDemo(); return; }
  if (action === 'export-json') { exportJson(); return; }
  if (action === 'delete-measurement') {
    if (state.body && Array.isArray(state.body.measurements)) {
      state.body.measurements = state.body.measurements.filter((m) => String(m.id) !== String(btn.dataset.id));
      saveState();
      render();
      toast('Misura eliminata');
    }
    return;
  }
  if (action === 'test-sync') { runTest(); return; }
  if (action === 'sync-now') { runSync(); return; }
  if (action === 'push-cloud') {
    cloud.disabled = false;
    cloud.status = 'idle';
    cloud.error = null;
    pullCloud().then(() => {
      if (ui.tab === 'integrazioni') render();
      else renderTopbar();
      toast(cloud.status === 'ok' ? 'Cloud aggiornato' : (cloud.error || 'Cloud non disponibile'));
    });
    return;
  }
});

document.addEventListener('submit', (e) => {
  const form = e.target.closest ? e.target.closest('form[data-form]') : null;
  if (!form) return;
  e.preventDefault();
  const kind = form.dataset.form;
  if (kind === 'settings') {
    readSettingsForm(form);
    toast('Impostazioni salvate');
    render();
    return;
  }
  if (kind === 'meal') {
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    if (!name) { toast('Dai un nome al pasto'); return; }
    const date = form.dataset.date || ui.nutDate || todayStr();
    const meal = String(fd.get('meal') || form.dataset.meal || defaultMealForNow());
    const numOr0 = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
    const item = {
      id: uid(),
      name: name.slice(0, 80),
      kcal: numOr0(fd.get('kcal')),
      protein: numOr0(fd.get('protein')),
      carbs: numOr0(fd.get('carbs')),
      fat: numOr0(fd.get('fat')),
      meal,
      time: ''
    };
    const day = ensureDay(date);
    day.meals.push(item);
    if (fd.get('save')) {
      if (!Array.isArray(state.foods)) state.foods = [];
      if (!state.foods.some((f) => String(f.name).toLowerCase() === name.toLowerCase())) {
        state.foods.push({ id: uid(), name: item.name, kcal: item.kcal, protein: item.protein, carbs: item.carbs, fat: item.fat });
      }
    }
    saveState();
    closeModal();
    render();
    toast('Pasto aggiunto');
    return;
  }
  if (kind === 'measurement') {
    const fd = new FormData(form);
    const nval = (v) => {
      const s = String(v ?? '').trim();
      if (!s) return null;
      const n = Number(s);
      return Number.isFinite(n) ? n : null;
    };
    const date = String(fd.get('date') || ctx.today || todayStr());
    const weightKg = nval(fd.get('weightKg'));
    const waistCm = nval(fd.get('waistCm'));
    const chestCm = nval(fd.get('chestCm'));
    const notes = String(fd.get('notes') || '').trim().slice(0, 300);
    if (weightKg == null && waistCm == null && chestCm == null) {
      toast('Aggiungi almeno una misura');
      return;
    }
    if (!state.body) state.body = { measurements: [] };
    if (!Array.isArray(state.body.measurements)) state.body.measurements = [];
    state.body.measurements.push({ id: uid(), date, weightKg, waistCm, chestCm, hipsCm: null, notes });
    saveState();
    render();
    toast('Misura salvata');
    return;
  }
  if (kind === 'rules') {
    const fd = new FormData(form);
    state.rules = String(fd.get('rules') || '');
    saveState();
    render();
    toast('Regole salvate');
    return;
  }
  if (kind === 'diet' || kind === 'profile') return;
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (!t || !t.matches) return;
  if (t.matches('[data-diet-field]')) {
    const key = t.dataset.dietField;
    if (key === 'goal') {
      state.diet.goal = t.value;
    } else {
      const v = Number(t.value);
      if (Number.isFinite(v)) {
        if (key === 'waterTargetMl') state.diet[key] = clamp(v, 500, 6000);
        else if (key === 'proteinPerKg') state.diet[key] = clamp(v, 0.6, 3);
        else if (key === 'fatPerKg') state.diet[key] = clamp(v, 0.4, 2);
      }
    }
    saveState();
    render();
    return;
  }
  if (t.matches('[data-profile-field]')) {
    const key = t.dataset.profileField;
    if (key === 'sex') {
      state.profile.sex = t.value === 'F' ? 'F' : 'M';
    } else if (key === 'birthYear') {
      const v = Math.round(Number(t.value));
      if (Number.isFinite(v)) state.profile.birthYear = clamp(v, 1940, 2012);
    } else if (key === 'heightCm') {
      const v = Math.round(Number(t.value));
      if (Number.isFinite(v)) state.profile.heightCm = clamp(v, 120, 230);
    }
    saveState();
    render();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalOpen) closeModal();
});

// ---------- init ----------
function init() {
  settings = loadSettings();
  state = loadState();
  ui.nutDate = todayStr();
  render();
  pullCloud().then(() => { maybeAutoSync(); }).catch(() => { maybeAutoSync(); });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
