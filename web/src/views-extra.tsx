import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api';

type Any = Record<string, any>;
const pad = (n: number) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmt = (v: any, digits = 0) => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? '—' : new Intl.NumberFormat('it-IT', { maximumFractionDigits: digits }).format(Number(v));
const dateIt = (s: string) => { try { return new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${s}T12:00:00`)); } catch { return s; } };
const clock = (sec: any) => { const s = Math.round(Number(sec) || 0); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60; return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`; };

/* ---------------- Allenamento: settimana, piano vs fatto ---------------- */

export function WeekPlanPanel({ state, toast, refresh }: { state: Any; toast: (s: string) => void; refresh: () => Promise<void> }) {
  const [week, setWeek] = useState<Any>(null);
  const [proposal, setProposal] = useState<Any>(null);
  const [busy, setBusy] = useState(false);
  const [ev, setEv] = useState({ date: todayStr(), name: '', category: 'WORKOUT', type: 'Ride', startTime: '18:00', movingMin: '60', description: '' });
  async function load() {
    try { const d = await api('/api/plan/week?days=7'); setWeek(d); } catch (e: any) { toast(e.message); }
  }
  useEffect(() => { load(); }, []);
  async function propose() {
    setBusy(true);
    try { const d = await api('/api/plan/propose', { method: 'POST', body: JSON.stringify({}) }); setProposal(d); if (!d.changes?.length) toast('Nessuna violazione da correggere'); }
    catch (e: any) { toast(e.message); } finally { setBusy(false); }
  }
  async function pushProposal() {
    if (!proposal?.preview?.length) return;
    setBusy(true);
    let ok = 0;
    try {
      for (const c of proposal.changes) {
        const target = proposal.preview.find((p: Any) => p.date === c.date);
        if (!target) continue;
        await api('/api/plan/event', { method: 'POST', body: JSON.stringify({ date: target.date, name: target.name, category: 'WORKOUT', type: target.type || 'Ride', movingMin: target.movingMin, description: target.description }) });
        ok += 1;
      }
      toast(`${ok} modifiche inviate al calendario`);
      setProposal(null); await refresh();
    } catch (e: any) { toast(e.message || 'Invio non riuscito'); } finally { setBusy(false); }
  }
  async function addEvent(e: FormEvent) {
    e.preventDefault();
    if (!ev.name.trim()) { toast('Scrivi il nome dell’evento'); return; }
    try {
      await api('/api/plan/event', { method: 'POST', body: JSON.stringify({ ...ev, movingMin: Number(ev.movingMin) || 0 }) });
      toast('Evento creato nel calendario'); setEv({ ...ev, name: '', description: '' }); await refresh(); await load();
    } catch (err: any) { toast(err.message); }
  }
  async function del(evId: string) {
    try { await api(`/api/plan/event/${encodeURIComponent(evId)}`, { method: 'DELETE' }); toast('Evento rimosso'); await refresh(); await load(); }
    catch (err: any) { toast(err.message); }
  }
  const rows = week?.comparison?.rows || [];
  const findings = week?.check?.findings || [];
  const statusLabel: Record<string, string> = { done: 'fatto', partial: 'parziale', missed: 'mancato', longer: 'oltre' };
  return (
    <div>
      <article className="card">
        <div className="card-head"><span className="kicker">Piano contro fatto · questa settimana</span><span className="pill">{week?.comparison?.compliance != null ? `${fmt((Number(week.comparison.compliance) - 1) * 100)}%` : '—'}</span></div>
        {rows.length ? rows.map((r: Any) => (
          <div className="meal" key={`${r.date}-${r.planned?.name}`}>
            <div>
              <strong>{dateIt(r.date)} · {r.planned?.name}</strong>
              <span>{statusLabel[r.status] || r.status}{r.actual ? ` · ${fmt(r.actual.minutes)}′ vs ${fmt(r.planned?.minutes)}′ previsti` : ''}{r.actual ? ` · carico ${fmt(r.actual.load)} vs ${fmt(r.planned?.load)}` : ''}</span>
              {r.flags?.map((f: string) => <span key={f} className="flag">{f}</span>)}
            </div>
            {r.actual ? <span className={`state ${r.status}`}>{r.status === 'done' ? '✓' : r.status === 'partial' ? '~' : '↑'}</span> : <span className="state missed">✕</span>}
          </div>
        )) : <p className="empty-mini">Nessun evento in calendario questa settimana: crea un evento o sincronizza Intervals.icu.</p>}
        <p className="hint">Pianificato {fmt(week?.comparison?.plannedLoad)} · svolto {fmt(week?.comparison?.actualLoad)}. Stato stimato da durata e carico; la derivazione FC compare se hai analizzato l’attività.</p>
      </article>

      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Regole del coach</span><button className="btn small" onClick={propose} disabled={busy}>{busy ? '…' : 'Proponi settimana'}</button></div>
          {findings.length ? findings.map((f: Any) => <div className="meal" key={f.rule}><div><strong>{f.rule === 'no-two-hard' ? 'Due giorni duri di fila' : f.rule === 'rest-day' ? 'Nessun giorno di riposo' : f.rule === 'ramp' ? 'Rampa di carico' : f.rule === 'sleep' ? 'Sonno basso' : f.rule === 'protein' ? 'Proteine basse' : f.rule === 'long-day' ? 'Nessun giorno lungo' : f.rule}</strong><span>{f.message}</span></div><span className={`state ${f.severity === 'high' ? 'missed' : 'partial'}`}>{f.severity === 'high' ? '!' : '·'}</span></div>) : <p className="empty-mini">Nessuna violazione rilevata sui giorni in calendario.</p>}
          {proposal && <div style={{ marginTop: 12 }}>
            <div className="card-head"><span className="kicker">Anteprima proposta</span><span className="pill">{proposal.changes?.length || 0} modifiche</span></div>
            {proposal.changes?.length ? proposal.changes.map((c: Any) => <p className="hint" key={`${c.date}-${c.to}`}>{dateIt(c.date)}: {c.from} → <strong>{c.to}</strong> ({c.reason}).</p>) : <p className="hint">La settimana rispetta già le regole.</p>}
            {!!proposal.changes?.length && <div className="row" style={{ marginTop: 8 }}><button className="btn primary small" onClick={pushProposal} disabled={busy}>Approva e invia</button><button className="btn small" onClick={() => setProposal(null)}>Annulla</button></div>}
            <p className="hint">Le modifiche vengono scritte nel calendario Intervals.icu solo dopo l’approvazione.</p>
          </div>}
          <ul className="rules">{week?.rules?.map((r: Any) => <li key={r.id}><strong>{r.label}</strong> <span>{r.detail}</span></li>)}</ul>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Nuovo evento in calendario</span><span className="mini">Intervals.icu</span></div>
          <form className="form" onSubmit={addEvent}>
            <div className="form-row"><label>Data<input type="date" value={ev.date} onChange={(e) => setEv({ ...ev, date: e.target.value })} /></label><label>Ora<input type="time" value={ev.startTime} onChange={(e) => setEv({ ...ev, startTime: e.target.value })} /></label></div>
            <label>Nome<input value={ev.name} onChange={(e) => setEv({ ...ev, name: e.target.value })} placeholder="Es. Soglia 3 × 10 / Gara / Influenza" /></label>
            <div className="form-row"><label>Categoria<select value={ev.category} onChange={(e) => setEv({ ...ev, category: e.target.value })}><option value="WORKOUT">Allenamento</option><option value="RACE_A">Gara A</option><option value="RACE_B">Gara B</option><option value="RACE_C">Gara C</option><option value="SICK">Malattia</option><option value="INJURED">Infortunio</option><option value="HOLIDAY">Ferie</option><option value="NOTE">Nota</option></select></label><label>Durata min<input type="number" value={ev.movingMin} onChange={(e) => setEv({ ...ev, movingMin: e.target.value })} /></label></div>
            <label>Descrizione<input value={ev.description} onChange={(e) => setEv({ ...ev, description: e.target.value })} placeholder="Opzionale" /></label>
            <button className="btn primary" type="submit">Crea evento</button>
          </form>
          <p className="hint">Malattia, infortunio e ferie sono eventi con disponibilità: i piani li rispettano.</p>
        </article>
      </div>

      <article className="card">
        <div className="card-head"><span className="kicker">Prossimi eventi</span><span className="mini">{(state?.intervals?.events || []).filter((e: Any) => e.date >= todayStr()).length}</span></div>
        {(state?.intervals?.events || []).filter((e: Any) => e.date >= todayStr()).sort((a: Any, b: Any) => String(a.date + (a.startTime || '')).localeCompare(String(b.date + (b.startTime || '')))).slice(0, 14).map((e: Any) => (
          <div className="meal" key={e.id || `${e.date}-${e.name}`}>
            <div><strong>{dateIt(e.date)} · {e.name}</strong><span>{e.category || 'WORKOUT'}{e.startTime ? ` · ${e.startTime}` : ''}{e.load ? ` · carico ${fmt(e.load)}` : ''}{e.movingMin ? ` · ${fmt(e.movingMin)}′` : ''}</span></div>
            {String(e.sourceId || '').startsWith('hah-') || e.source === 'intervals' ? <button className="x" onClick={() => del(String(e.sourceId || e.id))} aria-label={`Elimina ${e.name}`}>×</button> : null}
          </div>
        ))}
      </article>
    </div>
  );
}

/* ---------------- Allenamento: builder ---------------- */

type Step = { kind: string; label: string; durationMin: number; repeat: number; target: { kind: string; from: number | null; to: number | null }; note: string };

export function WorkoutBuilder({ state, toast, refresh }: { state: Any; toast: (s: string) => void; refresh: () => Promise<void> }) {
  const [library, setLibrary] = useState<Any[]>([]);
  const [saved, setSaved] = useState<Any[]>([]);
  const [name, setName] = useState('');
  const [type, setType] = useState('Ride');
  const [steps, setSteps] = useState<Step[]>([
    { kind: 'warmup', label: 'Riscaldamento', durationMin: 15, repeat: 1, target: { kind: 'power', from: 55, to: 75 }, note: '' },
    { kind: 'work', label: 'Lavoro', durationMin: 10, repeat: 3, target: { kind: 'power', from: 95, to: 100 }, note: '' },
    { kind: 'recovery', label: 'Recupero', durationMin: 5, repeat: 2, target: { kind: 'power', from: 50, to: 60 }, note: '' },
    { kind: 'cooldown', label: 'Defaticamento', durationMin: 10, repeat: 1, target: { kind: 'power', from: 50, to: 60 }, note: '' }
  ]);
  const [date, setDate] = useState(todayStr());
  const [startTime, setStartTime] = useState('18:00');
  const [preview, setPreview] = useState<Any>(null);
  const [estimate, setEstimate] = useState<Any>(null);
  const [busy, setBusy] = useState(false);
  async function load() {
    try { const d = await api('/api/workouts'); setLibrary(d.library || []); setSaved(d.saved || []); } catch (e: any) { toast(e.message); }
  }
  useEffect(() => { load(); }, []);
  async function estimateNow() {
    try { const d = await api('/api/workouts', { method: 'POST', body: JSON.stringify({ name: name || 'Bozza', type, steps }) }); setEstimate(d.workout); toast(`Carico stimato ${d.workout.load} · ${d.workout.minutes}′`); }
    catch (e: any) { toast(e.message); }
  }
  async function saveWorkout() {
    if (!name.trim()) { toast('Dai un nome alla seduta'); return; }
    setBusy(true);
    try { const d = await api('/api/workouts', { method: 'POST', body: JSON.stringify({ name, type, steps }) }); toast('Seduta salvata in libreria'); setEstimate(d.workout); await load(); }
    catch (e: any) { toast(e.message); } finally { setBusy(false); }
  }
  async function push(workoutId?: string) {
    setBusy(true); setPreview(null);
    try {
      const d = await api('/api/plan/push', { method: 'POST', body: JSON.stringify(workoutId ? { workoutId, date, startTime } : { workout: { name, type, steps }, date, startTime }) });
      setPreview(d); toast('Anteprima pronta: approva per scrivere in calendario');
    } catch (e: any) { toast(e.message); } finally { setBusy(false); }
  }
  async function approve() {
    setBusy(true);
    try { await api('/api/plan/push', { method: 'POST', body: JSON.stringify({ ...(preview.workoutId ? { workoutId: preview.workoutId } : { workout: { name, type, steps } }), date, startTime, approved: true }) }); toast('Seduta scritta nel calendario Intervals.icu'); setPreview(null); await refresh(); }
    catch (e: any) { toast(e.message); } finally { setBusy(false); }
  }
  function loadTemplate(w: Any) {
    setName(w.name); setType(w.type || 'Ride');
    setSteps((w.steps || []).map((s: Any) => ({ kind: s.kind, label: s.label || s.kind, durationMin: s.durationMin, repeat: s.repeat || 1, target: { kind: s.target?.kind || 'power', from: s.target?.from ?? null, to: s.target?.to ?? null }, note: s.note || '' })));
    setEstimate(w); setPreview(null);
  }
  function update(i: number, patch: Partial<Step>) { setSteps(steps.map((s, idx) => idx === i ? { ...s, ...patch } : s)); }
  function updateTarget(i: number, patch: Partial<Step['target']>) { setSteps(steps.map((s, idx) => idx === i ? { ...s, target: { ...s.target, ...patch } } : s)); }
  const previewText = (() => {
    const lines: string[] = [];
    steps.forEach((s) => lines.push(`${s.kind === 'work' ? (s.repeat > 1 ? `${s.repeat}× ` : '') : ''}${s.durationMin}′ ${s.label}${s.target.from != null ? ` · ${s.target.kind === 'power' ? `${s.target.from}${s.target.to && s.target.to !== s.target.from ? `-${s.target.to}` : ''}% FTP` : s.target.kind === 'hr' ? `${s.target.from}${s.target.to && s.target.to !== s.target.from ? `-${s.target.to}` : ''}% LTHR` : s.target.kind === 'rpe' ? `RPE ${s.target.from}` : `passo ${s.target.from}s`}` : ''}`));
    return lines.join('\n');
  })();
  return (
    <div>
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Builder seduta</span><span className="pill">{estimate ? `carico ${estimate.load} · ${estimate.minutes}′` : 'stima al salvataggio'}</span></div>
          <div className="form">
            <div className="form-row"><label>Nome<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Es. Soglia 4 × 8" /></label><label>Sport<select value={type} onChange={(e) => setType(e.target.value)}><option value="Ride">Bici</option><option value="Run">Corsa</option><option value="Swim">Nuoto</option><option value="WeightTraining">Forza</option></select></label></div>
            {steps.map((s, i) => (
              <div className="step" key={i}>
                <div className="step-head"><strong>Passo {i + 1}</strong><button className="x" onClick={() => setSteps(steps.filter((_, idx) => idx !== i))} aria-label="Rimuovi passo">×</button></div>
                <div className="form-row">
                  <label>Tipo<select value={s.kind} onChange={(e) => update(i, { kind: e.target.value })}><option value="warmup">Riscaldamento</option><option value="work">Lavoro</option><option value="recovery">Recupero</option><option value="cooldown">Defaticamento</option><option value="rest">Pausa</option></select></label>
                  <label>Durata min<input type="number" min="0.5" step="0.5" value={s.durationMin} onChange={(e) => update(i, { durationMin: Number(e.target.value) || 1 })} /></label>
                </div>
                <div className="form-row three">
                  <label>Ripetizioni<input type="number" min="1" value={s.repeat} onChange={(e) => update(i, { repeat: Math.max(1, Number(e.target.value) || 1) })} /></label>
                  <label>Target<select value={s.target.kind} onChange={(e) => updateTarget(i, { kind: e.target.value })}><option value="power">% FTP</option><option value="hr">% LTHR</option><option value="pace">Passo s/km</option><option value="rpe">RPE</option></select></label>
                  <label>Da<input type="number" value={s.target.from ?? ''} onChange={(e) => updateTarget(i, { from: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                  <label>A<input type="number" value={s.target.to ?? ''} onChange={(e) => updateTarget(i, { to: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                </div>
                <input className="note" value={s.note} onChange={(e) => update(i, { note: e.target.value })} placeholder="Nota (es. cadenza 85)" />
              </div>
            ))}
            <div className="row"><button className="btn small" onClick={() => setSteps([...steps, { kind: 'work', label: 'Lavoro', durationMin: 10, repeat: 1, target: { kind: 'power', from: 90, to: 95 }, note: '' }])}>+ Passo</button><button className="btn small" onClick={estimateNow}>Stima carico</button><button className="btn primary small" onClick={saveWorkout} disabled={busy}>Salva in libreria</button></div>
          </div>
          <pre className="workout-text" aria-label="Anteprima seduta">{previewText}</pre>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Invia al calendario</span><span className="mini">Intervals.icu → Garmin, Wahoo, Zwift…</span></div>
          <div className="form">
            <div className="form-row"><label>Data<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label><label>Ora<input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label></div>
            <div className="row"><button className="btn primary" onClick={() => push(estimate?.id)} disabled={busy}>{busy ? '…' : 'Anteprima invio'}</button></div>
            {preview?.preview && <div className="code-box"><span style={{ fontSize: 14, letterSpacing: 0 }}>{preview.preview.name} · {dateIt(preview.preview.start_date_local?.slice(0, 10) || date)}</span><small>{preview.preview.type} · carico {preview.preview.icu_training_load} · {Math.round((preview.preview.moving_time || 0) / 60)}′</small><pre className="workout-text">{preview.description}</pre><div className="row"><button className="btn primary small" onClick={approve} disabled={busy}>Approva e scrivi</button><button className="btn small" onClick={() => setPreview(null)}>Annulla</button></div></div>}
            <p className="hint">Nulla viene scritto finché non approvi. Intervals.icu accetta l’evento e lo distribuisce ai dispositivi collegati.</p>
          </div>
          <div className="card-head" style={{ marginTop: 16 }}><span className="kicker">Libreria sedute</span><span className="mini">{saved.length} personali · {library.length} pronte</span></div>
          {saved.map((w: Any) => <div className="link-row" key={w.id}><div><strong>{w.name}</strong><span>{w.type} · {w.minutes}′ · carico {w.load} · IF {fmt(w.intensity, 2)}</span></div><div className="row"><button className="btn small" onClick={() => loadTemplate(w)}>Modifica</button><button className="btn small" onClick={() => push(w.id)}>Invia</button></div></div>)}
          {library.map((w: Any) => <div className="link-row" key={w.id}><div><strong>{w.name}</strong><span>{w.type} · {w.minutes}′ · carico {w.load} · IF {fmt(w.intensity, 2)}</span></div><button className="btn small" onClick={() => loadTemplate(w)}>Usa</button></div>)}
        </article>
      </div>
    </div>
  );
}

/* ---------------- Allenamento: analisi ---------------- */

export function AnalysisPanel({ state, toast, refresh }: { state: Any; toast: (s: string) => void; refresh: () => Promise<void> }) {
  const [summary, setSummary] = useState<Any>(null);
  const [sessions, setSessions] = useState<Any[]>([]);
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  async function load() {
    try { const d = await api('/api/analysis'); setSummary(d.summary); setSessions(d.sessions || []); } catch (e: any) { toast(e.message); }
  }
  useEffect(() => { load(); }, []);
  async function analyze(activityId: string) {
    setBusy(activityId);
    try { const d = await api('/api/analyze', { method: 'POST', body: JSON.stringify({ activityId }) }); setSummary(d.summary); setSessions((prev) => [d.analysis, ...prev.filter((x) => x.activityId !== d.analysis.activityId)]); setOpen(d.analysis.activityId); toast('Attività analizzata dagli stream'); await refresh(); }
    catch (e: any) { toast(e.message); } finally { setBusy(''); }
  }
  const acts = (state?.intervals?.activities || []).slice(0, 12);
  const analyzed = new Set(sessions.map((s) => s.activityId));
  const bests = summary?.criticalPower;
  return (
    <div>
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Potenza e soglia</span><span className="pill">stima da stream</span></div>
          {bests ? <div className="metrics"><div><strong>{fmt(bests.cp)} W</strong><span>Potenza critica</span></div><div><strong>{fmt(bests.wPrime / 1000, 1)} kJ</strong><span>W′</span></div><div><strong>{fmt(summary?.vo2max?.value, 1)}</strong><span>VO2max ml/kg/min</span></div></div> : <p className="empty-mini">Analizza almeno un’attività con potenza per stimare CP, W′ e VO2max.</p>}
          {summary?.powerCurve?.length ? <table className="data"><thead><tr><th>Durata</th><th>Potenza</th><th>W/kg</th></tr></thead><tbody>{summary.powerCurve.map((p: Any) => <tr key={p.seconds}><td>{p.seconds >= 3600 ? `${p.seconds / 3600} h` : `${p.seconds / 60}′`}</td><td>{fmt(p.value)} W</td><td>{fmt(Number(p.value) / (Number(state?.profile?.weightKg) || 75), 2)}</td></tr>)}</tbody></table> : null}
          <p className="hint">Curva potenza: il valore migliore su tutte le sedute analizzate. CP e W′ dal modello bicomponente su 2-5′ e 10-20′. VO2max: da W/kg a 5′ (bici) o da passo (corsa), ±10%.</p>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Previsioni gara</span><span className="pill">stima Riegel</span></div>
          {summary?.racePredictions?.length ? summary.racePredictions.map((p: Any) => <div className="link-row" key={p.distance}><div><strong>{p.distance >= 1000 ? `${(p.distance / 1000).toFixed(p.distance % 1000 === 0 ? 0 : 1)} km` : `${p.distance} m`}</strong><span>{p.source}</span></div><span className="mono">{clock(p.seconds)}</span></div>) : <p className="empty-mini">Le previsioni compaiono dopo aver analizzato una corsa con distanza.</p>}
          <p className="hint">Riegel con esponente 1,06 da una prestazione di riferimento (5 km se presente). È una stima, non una promessa.</p>
        </article>
      </div>
      <article className="card">
        <div className="card-head"><span className="kicker">Attività da analizzare</span><span className="mini">{sessions.length} analizzate</span></div>
        {acts.length ? acts.map((a: Any) => <div className="meal" key={a.id}><div><strong>{dateIt(a.date)} · {a.name}</strong><span>{fmt(a.movingMin)}′ · {fmt(a.distanceKm, 1)} km · {fmt(a.avgHr)} bpm · {fmt(a.avgPower)} W{a.load ? ` · carico ${fmt(a.load)}` : ''}</span></div><button className="btn small" onClick={() => analyze(a.id)} disabled={busy === a.id}>{busy === a.id ? 'Analizzo…' : analyzed.has(a.id) ? 'Rianalizza' : 'Analizza'}</button></div>) : <p className="empty-mini">Nessuna attività recente: sincronizza Intervals.icu.</p>}
      </article>
      {sessions.map((s: Any) => (
        <article className="card" key={s.activityId} style={{ marginTop: 12 }}>
          <div className="card-head"><span className="kicker">{dateIt(s.date)} · {s.name}</span><button className="btn small" onClick={() => setOpen(open === s.activityId ? null : s.activityId)}>{open === s.activityId ? 'Chiudi' : 'Dettaglio'}</button></div>
          <div className="metrics"><div><strong>{fmt(s.avgPower)} W</strong><span>Potenza media{s.wattsPerKg ? ` · ${fmt(s.wattsPerKg, 2)} W/kg` : ''}</span></div><div><strong>{fmt(s.avgHr)}</strong><span>FC media</span></div><div><strong>{s.decoupling ? `${s.decoupling.pct > 0 ? '+' : ''}${fmt(s.decoupling.pct, 1)}%` : '—'}</strong><span>Deriva</span></div></div>
          {open === s.activityId && <div>
            {s.powerBests?.length ? <table className="data"><thead><tr><th>Durata</th><th>Best effort</th></tr></thead><tbody>{s.powerBests.map((b: Any) => <tr key={b.seconds}><td>{b.seconds >= 3600 ? `${b.seconds / 3600} h` : `${b.seconds / 60}′`}</td><td>{fmt(b.value)} W</td></tr>)}</tbody></table> : null}
            {s.paceBests?.length ? <table className="data"><thead><tr><th>Distanza</th><th>Tempo</th><th>Passo</th></tr></thead><tbody>{s.paceBests.map((b: Any) => <tr key={b.distance}><td>{b.distance >= 1000 ? `${b.distance / 1000} km` : `${b.distance} m`}</td><td>{clock(b.seconds)}</td><td>{clock(Math.round(b.seconds / (b.distance / 1000)))} /km</td></tr>)}</tbody></table> : null}
            {s.criticalPower && <p className="hint">CP {fmt(s.criticalPower.cp)} W · W′ {fmt(s.criticalPower.wPrime / 1000, 1)} kJ · stimati da {s.criticalPower.from.short / 60}′ e {s.criticalPower.from.long / 60}′.</p>}
            {s.vo2max && <p className="hint">VO2max {fmt(s.vo2max.value, 1)} ml/kg/min — {s.vo2max.source}.</p>}
            {s.decoupling && <p className="hint">Deriva aerobica {fmt(s.decoupling.pct, 1)}% tra prima e seconda metà: oltre +5% la seconda parte è in calo; sotto −5% hai chiuso più forte.</p>}
            <p className="hint">Fonte: {s.source} · analizzata il {String(s.analyzedAt).slice(0, 10)}.</p>
          </div>}
        </article>
      ))}
    </div>
  );
}

/* ---------------- Forza ---------------- */

export function StrengthPanel({ state, toast, refresh }: { state: Any; toast: (s: string) => void; refresh: () => Promise<void> }) {
  const [sessions, setSessions] = useState<Any[]>([]);
  const [prog, setProg] = useState<Any>(null);
  const [exercises, setExercises] = useState<Any[]>([]);
  const [date, setDate] = useState(todayStr());
  const [name, setName] = useState('Forza gambe');
  const [rows, setRows] = useState<Any[]>([{ exercise: 'Squat', sets: 4, reps: 6, loadKg: 60, rpe: 7 }]);
  const [busy, setBusy] = useState(false);
  async function load() {
    try { const d = await api('/api/strength'); setSessions(d.sessions || []); setProg(d.progression); setExercises(d.exercises || []); } catch (e: any) { toast(e.message); }
  }
  useEffect(() => { load(); }, []);
  async function save() {
    setBusy(true);
    try {
      await api('/api/strength', { method: 'POST', body: JSON.stringify({ date, name, sets: rows.filter((r) => Number(r.reps) > 0 || Number(r.seconds) > 0) }) });
      toast('Sessione di forza salvata'); await load(); await refresh();
    } catch (e: any) { toast(e.message); } finally { setBusy(false); }
  }
  async function del(id: string) { try { await api(`/api/strength/${encodeURIComponent(id)}`, { method: 'DELETE' }); await load(); } catch (e: any) { toast(e.message); } }
  function update(i: number, patch: Any) { setRows(rows.map((r, idx) => idx === i ? { ...r, ...patch } : r)); }
  return (
    <div className="grid two">
      <article className="card">
        <div className="card-head"><span className="kicker">Registra sessione</span><span className="mini">serie, ripetizioni, carico</span></div>
        <div className="form">
          <div className="form-row"><label>Data<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label><label>Nome<input value={name} onChange={(e) => setName(e.target.value)} /></label></div>
          {rows.map((r, i) => (
            <div className="step" key={i}>
              <div className="step-head"><strong>Esercizio {i + 1}</strong><button className="x" onClick={() => setRows(rows.filter((_, idx) => idx !== i))} aria-label="Rimuovi esercizio">×</button></div>
              <input className="note" value={r.exercise} list="exercise-list" onChange={(e) => update(i, { exercise: e.target.value })} placeholder="Es. Squat" />
              <div className="form-row four">
                <label>Serie<input type="number" min="1" value={r.sets} onChange={(e) => update(i, { sets: Number(e.target.value) || 1 })} /></label>
                <label>Rip<input type="number" min="0" value={r.reps ?? ''} onChange={(e) => update(i, { reps: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                <label>Kg<input type="number" step="0.5" value={r.loadKg ?? ''} onChange={(e) => update(i, { loadKg: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                <label>RPE<input type="number" min="1" max="10" step="0.5" value={r.rpe ?? ''} onChange={(e) => update(i, { rpe: e.target.value === '' ? null : Number(e.target.value) })} /></label>
              </div>
            </div>
          ))}
          <datalist id="exercise-list">{exercises.map((x: Any) => <option key={x.id} value={x.name} />)}</datalist>
          <div className="row"><button className="btn small" onClick={() => setRows([...rows, { exercise: '', sets: 3, reps: 8, loadKg: null, rpe: null }])}>+ Esercizio</button><button className="btn primary small" onClick={save} disabled={busy}>{busy ? '…' : 'Salva sessione'}</button></div>
          <p className="hint">Le serie possono arrivare anche dal Garmin via MCP: qui resta il log manuale. Volume = serie × ripetizioni × carico.</p>
        </div>
      </article>
      <article className="card">
        <div className="card-head"><span className="kicker">Progressione</span><span className="pill">{prog?.trend != null ? `${prog.trend > 0 ? '+' : ''}${fmt(prog.trend, 1)}% volume` : '—'}</span></div>
        {prog?.records?.length ? prog.records.slice(0, 6).map((r: Any) => <div className="link-row" key={r.exercise}><div><strong>{r.exercise}</strong><span>e1RM {fmt(r.e1rm)} kg ({r.loadKg} kg × {r.reps}) · {dateIt(r.date)}</span></div></div>) : <p className="empty-mini">Nessun carico registrato: il massimo stimato (Epley) compare dopo la prima sessione con carico e ripetizioni.</p>}
        {prog?.weeks?.length ? <table className="data"><thead><tr><th>Settimana</th><th>Sessioni</th><th>Volume kg</th></tr></thead><tbody>{prog.weeks.slice(-6).map((w: Any) => <tr key={w.week}><td>{dateIt(w.week)}</td><td>{w.sessions}</td><td>{fmt(w.volume)}</td></tr>)}</tbody></table> : null}
        {sessions.slice(0, 6).map((s: Any) => <div className="meal" key={s.id}><div><strong>{dateIt(s.date)} · {s.name}</strong><span>{s.sets?.length || 0} esercizi · {fmt(s.volume)} kg·rip · {s.source}</span></div><button className="x" onClick={() => del(s.id)} aria-label="Elimina sessione">×</button></div>)}
      </article>
    </div>
  );
}

/* ---------------- Nutrizione: piano, gara, aderenza, focus ---------------- */

export function NutritionPlanPanel({ state, save, toast }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void }) {
  const [plan, setPlan] = useState<Any>(null);
  const [insights, setInsights] = useState<string[]>([]);
  const [adherence, setAdherence] = useState<Any>(null);
  const [focus, setFocus] = useState<Any[]>([]);
  const [race, setRace] = useState<any>({ raceDate: todayStr(), distanceKm: '100', durationMin: '', startTime: '08:00' });
  const [strategy, setStrategy] = useState<Any>(null);
  const [busy, setBusy] = useState(false);
  async function load() {
    try {
      const [p, a, f] = await Promise.all([api('/api/nutrition/plan'), api('/api/nutrition/adherence'), api('/api/focus')]);
      setPlan(p.plan); setInsights(p.insights || []); setAdherence(a.adherence); setFocus(f.plans || []);
    } catch (e: any) { toast(e.message); }
  }
  useEffect(() => { load(); }, []);
  async function computeRace(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    try { const d = await api('/api/nutrition/race', { method: 'POST', body: JSON.stringify(race) }); setStrategy(d.strategy); }
    catch (err: any) { toast(err.message); } finally { setBusy(false); }
  }
  async function toggleStep(planId: string, stepId: string) {
    try { const d = await api('/api/focus', { method: 'POST', body: JSON.stringify({ planId, stepId }) }); setFocus(d.plans || []); await load(); }
    catch (e: any) { toast(e.message); }
  }
  async function setPhase(phase: string) {
    const next = { ...state, diet: { ...(state.diet || {}), phase } };
    await save(next); toast(phase === 'load' ? 'Fase carico carboidrati' : phase === 'race' ? 'Fase gara' : 'Fase normale'); await load();
  }
  return (
    <div>
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Piano pasti di oggi</span><span className="pill">{plan?.daily ? `${fmt(plan.daily.kcal)} kcal` : '—'}</span></div>
          {plan ? <div>
            <div className="row"><span className="mini">Fase:</span>{[['normal', 'Normale'], ['load', 'Carico'], ['race', 'Gara']].map(([id, label]) => <button key={id} className={`chip${plan.phase === id ? ' active' : ''}`} onClick={() => setPhase(id)}>{label}</button>)}</div>
            <p className="hint">P {fmt(plan.daily.protein)} g · C {fmt(plan.daily.carbs)} g · G {fmt(plan.daily.fat)} g · consumato {fmt(plan.consumed?.kcal)} kcal, restano {fmt(plan.remaining?.kcal)} kcal, {fmt(plan.remaining?.protein)} g proteine.</p>
            {plan.notes?.map((n: string) => <p className="hint" key={n}>• {n}</p>)}
            {plan.meals?.map((m: Any) => <div className="plan-meal" key={m.meal}><strong>{m.meal}{m.adjusted ? ' · ricalcolato' : ''}</strong><span>{fmt(m.kcal)} kcal · P {fmt(m.protein)} · C {fmt(m.carbs)} · G {fmt(m.fat)}</span>{m.items?.map((it: Any) => <span className="plan-item" key={it.id}>{it.name} {it.grams} g</span>)}</div>)}
          </div> : <p className="empty-mini">Carico il piano…</p>}
          <p className="hint">Il piano ricalcola i pasti non ancora registrati sui macro rimasti. È una stima: gli alimenti si possono selezionare nel diario qui sotto.</p>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Cosa mangiare attorno all’allenamento</span><span className="pill">fueling</span></div>
          {plan?.training ? <div>
            <div className="metrics"><div><strong>{plan.training.pre.carbs} g</strong><span>Prima · {plan.training.pre.when}</span></div><div><strong>{plan.training.during.carbsPerHour} g/h</strong><span>Durante · {plan.training.during.fluidMlPerHour} ml/h</span></div><div><strong>{plan.training.post.carbs} g</strong><span>Dopo · {plan.training.post.when}</span></div></div>
            <p className="hint">Totale durante la seduta: {plan.training.during.totalCarbs} g di carboidrati ({plan.training.during.sodiumMgPerHour} mg/h di sodio){plan.training.gels ? ` ≈ ${plan.training.gels} gel da 25 g` : ''}. Proteine dopo: {plan.training.post.protein} g.</p>
          </div> : <p className="empty-mini">Nessuna seduta in calendario oggi: il piano usa i macro standard.</p>}
          {insights.length > 0 && <div className="card-head" style={{ marginTop: 14 }}><span className="kicker">Consigli dai tuoi dati</span></div>}
          {insights.map((i) => <p className="hint" key={i}>• {i}</p>)}
        </article>
      </div>

      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Strategia gara</span><span className="mini">carb loading + gara</span></div>
          <form className="form" onSubmit={computeRace}>
            <div className="form-row"><label>Data gara<input type="date" value={race.raceDate} onChange={(e) => setRace({ ...race, raceDate: e.target.value })} /></label><label>Partenza<input type="time" value={race.startTime} onChange={(e) => setRace({ ...race, startTime: e.target.value })} /></label></div>
            <div className="form-row"><label>Distanza km<input type="number" value={race.distanceKm} onChange={(e) => setRace({ ...race, distanceKm: e.target.value })} /></label><label>Durata stimata min<input type="number" value={race.durationMin} onChange={(e) => setRace({ ...race, durationMin: e.target.value })} placeholder="calcolata" /></label></div>
            <button className="btn primary" type="submit" disabled={busy}>{busy ? '…' : 'Calcola strategia'}</button>
          </form>
          {strategy && <div style={{ marginTop: 12 }}>
            {strategy.loadDays?.map((d: Any) => <p className="hint" key={d.date}>{dateIt(d.date)}: <strong>{d.carbs} g</strong> di carboidrati ({d.carbsPerKg} g/kg) — {d.note}</p>)}
            <p className="hint">Colazione {strategy.pre.when}: {strategy.pre.carbs} g carboidrati, {strategy.pre.protein} g proteine.</p>
            <p className="hint">Durante ({fmt(strategy.durationMin)}′): {strategy.during.carbsPerHour} g/h = {strategy.during.totalCarbs} g totali, {strategy.during.fluidMlPerHour} ml/h, {strategy.during.sodiumMgPerHour} mg/h di sodio, ≈ {strategy.during.gels} gel.</p>
            <p className="hint">Dopo ({strategy.post.when}): {strategy.post.carbs} g carboidrati, {strategy.post.protein} g proteine, {strategy.post.fluidMl} ml di liquidi.</p>
            <p className="hint">{strategy.source}</p>
          </div>}
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Aderenza · ultimi 7 giorni</span><span className="pill">{adherence ? `${adherence.loggedDays}/${adherence.of} giorni` : '—'}</span></div>
          {adherence ? <div>
            <div className="metrics"><div><strong>{fmt(adherence.avgKcal)}</strong><span>Media kcal</span></div><div><strong>{adherence.proteinDaysHit != null ? `${adherence.proteinDaysHit}/${adherence.loggedDays}` : '—'}</strong><span>Proteine a target</span></div><div><strong>{fmt(adherence.avgWaterMl)}</strong><span>Acqua media ml</span></div></div>
            <div className="bars small">{adherence.days.map((d: Any) => <div className={`bar-day${d.date === todayStr() ? ' today' : ''}`} key={d.date} title={`${dateIt(d.date)}: ${d.kcal} kcal`}><span className="bar-val">{d.kcal ? fmt(d.kcal) : ''}</span><div className="bar-track"><span style={{ height: `${d.logged ? Math.max(8, Math.min(100, (d.kcal / Math.max(1, adherence.avgKcal || 1)) * 100)) : 0}%` }} /></div><span className="bar-label">{d.date.slice(8)}</span></div>)}</div>
          </div> : <p className="empty-mini">Il diario registra i giorni: l’aderenza compare con almeno un pasto.</p>}
          <div className="card-head" style={{ marginTop: 14 }}><span className="kicker">Filtri dieta</span></div>
          <div className="row">{[['onnivoro', 'Onnivoro'], ['vegetariano', 'Vegetariano'], ['vegano', 'Vegano'], ['senza_glutine', 'Senza glutine']].map(([id, l]) => <button key={id} className={`chip${(state?.diet?.dietStyle || 'onnivoro') === id ? ' active' : ''}`} onClick={async () => { await save({ ...state, diet: { ...(state.diet || {}), dietStyle: id } }); toast(`Filtro: ${l}`); }}>{l}</button>)}</div>
          <p className="hint">Il filtro limita i suggerimenti di cibo; il diario accetta qualsiasi alimento.</p>
        </article>
      </div>

      <article className="card">
        <div className="card-head"><span className="kicker">Focus e piani</span><span className="mini">passi da spuntare</span></div>
        <div className="grid two">
          {focus.map((p: Any) => <div className="plan-meal" key={p.id}>
            <strong>{p.name} · {p.completed}/{p.total}</strong>
            {p.steps?.map((s: Any) => <button key={s.id} className={`step-check${s.done ? ' done' : ''}`} onClick={() => toggleStep(p.id, s.id)}><span aria-hidden="true">{s.done ? '✓' : '○'}</span><span><strong>{s.title}</strong> — {s.detail}</span></button>)}
          </div>)}
        </div>
      </article>
    </div>
  );
}

/* ---------------- Appunti coach: meteo, gear, gare, regole ---------------- */

export function CoachBoard({ state, save, toast, refresh }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void; refresh: () => Promise<void> }) {
  const [gear, setGear] = useState<any>(null);
  const [races, setRaces] = useState<Any[]>(state?.races || []);
  const [availability, setAvailability] = useState<Any>(state?.availability || {});
  const [g, setG] = useState<any>({ name: '', kind: 'bike', match: '', serviceEveryKm: '3000', offsetKm: '0', sinceServiceKm: '0' });
  const [r, setR] = useState<any>({ name: '', date: todayStr(), priority: 'B', distanceKm: '', type: 'Ride' });
  useEffect(() => { loadGear(); }, []);
  async function loadGear() { try { const d = await api('/api/gear'); setGear(d); } catch (e: any) { toast(e.message); } }
  async function addGear(e: FormEvent) {
    e.preventDefault();
    if (!g.name.trim()) { toast('Dai un nome al componente'); return; }
    try { const d = await api('/api/gear', { method: 'POST', body: JSON.stringify({ ...g, serviceEveryKm: g.serviceEveryKm === '' ? null : Number(g.serviceEveryKm), offsetKm: Number(g.offsetKm) || 0, sinceServiceKm: Number(g.sinceServiceKm) || 0 }) }); setGear(d); setG({ ...g, name: '', match: '' }); toast('Componente aggiunto'); }
    catch (err: any) { toast(err.message); }
  }
  async function delGear(id: string) { try { const d = await api(`/api/gear/${encodeURIComponent(id)}`, { method: 'DELETE' }); setGear(d); } catch (e: any) { toast(e.message); } }
  async function addRace(e: FormEvent) {
    e.preventDefault();
    if (!r.name.trim()) { toast('Dai un nome alla gara'); return; }
    try { const d = await api('/api/races', { method: 'POST', body: JSON.stringify({ ...r, distanceKm: r.distanceKm === '' ? null : Number(r.distanceKm) }) }); setRaces(d.races || []); setR({ ...r, name: '', distanceKm: '' }); toast('Gara aggiunta'); await refresh(); }
    catch (err: any) { toast(err.message); }
  }
  async function delRace(id: string) { try { const d = await api(`/api/races/${encodeURIComponent(id)}`, { method: 'DELETE' }); setRaces(d.races || []); } catch (e: any) { toast(e.message); } }
  async function saveAvailability() {
    const next = { ...availability };
    for (const d of ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) next[d] = next[d] || { available: true, minutes: 0 };
    try { await api('/api/availability', { method: 'PUT', body: JSON.stringify({ availability: next }) }); await save({ ...state, availability: next }); toast('Disponibilità salvata'); }
    catch (e: any) { toast(e.message); }
  }
  const dayNames: [string, string][] = [['mon', 'Lun'], ['tue', 'Mar'], ['wed', 'Mer'], ['thu', 'Gio'], ['fri', 'Ven'], ['sat', 'Sab'], ['sun', 'Dom']];
  return (
    <div>
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Gear e manutenzione</span><span className="pill">{gear?.due?.length ? `${gear.due.length} in scadenza` : 'ok'}</span></div>
          {gear?.items?.length ? gear.items.map((x: Any) => <div className="meal" key={x.id}><div><strong>{x.name}</strong><span>{fmt(x.km, 1)} km{x.serviceEveryKm ? ` · tagliando ogni ${fmt(x.serviceEveryKm)} km` : ''}{x.dueInKm != null ? ` · ${x.due ? `${fmt(Math.abs(x.dueInKm))} km oltre` : `${fmt(x.dueInKm)} km`}` : ''}</span><div className="progress"><span style={{ width: `${Math.min(100, x.wearPct || 0)}%`, background: x.due ? '#c0392b' : 'var(--moss)' }} /></div></div><button className="x" onClick={() => delGear(x.id)} aria-label={`Elimina ${x.name}`}>×</button></div>) : <p className="empty-mini">Nessun componente: aggiungi bici o scarpe; i km si calcolano dalle attività con il nome corrispondente.</p>}
          <form className="form" onSubmit={addGear}>
            <div className="form-row"><label>Nome<input value={g.name} onChange={(e) => setG({ ...g, name: e.target.value })} placeholder="Es. Bici da strada" /></label><label>Tipo<select value={g.kind} onChange={(e) => setG({ ...g, kind: e.target.value })}><option value="bike">Bici</option><option value="shoes">Scarpe</option><option value="chain">Catena</option><option value="tires">Gomme</option><option value="brakes">Pastiglie</option><option value="other">Altro</option></select></label></div>
            <div className="form-row"><label>Corrispondenza nel nome attività<input value={g.match} onChange={(e) => setG({ ...g, match: e.target.value })} placeholder="Es. Canyon" /></label><label>Tagliando ogni km<input type="number" value={g.serviceEveryKm} onChange={(e) => setG({ ...g, serviceEveryKm: e.target.value })} /></label></div>
            <div className="form-row"><label>Km già percorsi (offset)<input type="number" value={g.offsetKm} onChange={(e) => setG({ ...g, offsetKm: e.target.value })} /></label><label>Km dall’ultimo tagliando<input type="number" value={g.sinceServiceKm} onChange={(e) => setG({ ...g, sinceServiceKm: e.target.value })} /></label></div>
            <button className="btn primary" type="submit">Aggiungi componente</button>
          </form>
          <p className="hint">I chilometri vengono dalle attività sincronizzate; l’offset copre i km percorsi prima di collegare Intervals.icu.</p>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Gare A/B/C</span><span className="pill">{races.length}</span></div>
          {races.length ? races.map((x: Any) => <div className="meal" key={x.id}><div><strong>{dateIt(x.date)} · {x.name}</strong><span>Priorità {x.priority}{x.distanceKm ? ` · ${fmt(x.distanceKm)} km` : ''}{x.type ? ` · ${x.type}` : ''}</span></div><button className="x" onClick={() => delRace(x.id)} aria-label={`Elimina ${x.name}`}>×</button></div>) : <p className="empty-mini">Nessuna gara in programma: A è l’obiettivo, B una prova, C un test.</p>}
          <form className="form" onSubmit={addRace}>
            <div className="form-row"><label>Nome<input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="Es. Gran Fondo" /></label><label>Data<input type="date" value={r.date} onChange={(e) => setR({ ...r, date: e.target.value })} /></label></div>
            <div className="form-row three"><label>Priorità<select value={r.priority} onChange={(e) => setR({ ...r, priority: e.target.value })}><option value="A">A</option><option value="B">B</option><option value="C">C</option></select></label><label>Km<input type="number" value={r.distanceKm} onChange={(e) => setR({ ...r, distanceKm: e.target.value })} /></label><label>Sport<select value={r.type} onChange={(e) => setR({ ...r, type: e.target.value })}><option value="Ride">Bici</option><option value="Run">Corsa</option><option value="Swim">Nuoto</option></select></label></div>
            <button className="btn primary" type="submit">Aggiungi gara</button>
          </form>
          <div className="card-head" style={{ marginTop: 14 }}><span className="kicker">Disponibilità settimanale</span><button className="btn small" onClick={saveAvailability}>Salva</button></div>
          {dayNames.map(([id, label]) => {
            const d = availability[id] || { available: true, minutes: 0 };
            return <div className="avail-row" key={id}><label><input type="checkbox" checked={d.available} onChange={(e) => setAvailability({ ...availability, [id]: { ...d, available: e.target.checked } })} />{label}</label><input type="number" value={d.minutes || ''} placeholder="min" onChange={(e) => setAvailability({ ...availability, [id]: { ...d, minutes: Number(e.target.value) || 0 } })} /></div>;
          })}
          <p className="hint">I giorni non disponibili sono esclusi dalle proposte del coach.</p>
        </article>
      </div>
    </div>
  );
}

/* ---------------- Meteo in Oggi ---------------- */

export function WeatherCard({ state, save, toast }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void }) {
  const w = state?.weather;
  const [busy, setBusy] = useState(false);
  const current = w?.current;
  async function fetchWeather() {
    if (!navigator.geolocation) { toast('Posizione non disponibile'); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try {
        const d = await api(`/api/weather?lat=${pos.coords.latitude.toFixed(3)}&lon=${pos.coords.longitude.toFixed(3)}`);
        await save({ ...state, weather: d });
        toast('Meteo aggiornato');
      } catch (e: any) { toast(e.message); }
      finally { setBusy(false); }
    }, (err) => { toast(err.message || 'Permesso posizione negato'); setBusy(false); }, { timeout: 10000 });
  }
  const code = Number(current?.weather_code);
  const label = code === 0 ? 'Sereno' : code <= 3 ? 'Poco nuvoloso' : code <= 48 ? 'Nebbia' : code <= 67 ? 'Pioggia' : code <= 77 ? 'Neve' : code <= 82 ? 'Rovesci' : 'Temporale';
  return (
    <article className="card">
      <div className="card-head"><span className="kicker">Meteo per uscire</span><button className="btn small" onClick={fetchWeather} disabled={busy}>{busy ? '…' : w ? 'Aggiorna' : 'Usa posizione'}</button></div>
      {current ? <div>
        <div className="display sm">{fmt(current.temperature_2m)}°<span className="unit">{label} · percepita {fmt(current.apparent_temperature)}°</span></div>
        <div className="metrics"><div><strong>{fmt(current.precipitation, 1)} mm</strong><span>Pioggia</span></div><div><strong>{fmt(current.wind_speed_10m)} km/h</strong><span>Vento</span></div><div><strong>{w.daily?.temperature_2m_max?.[0] != null ? `${fmt(w.daily.temperature_2m_min?.[0])}–${fmt(w.daily.temperature_2m_max?.[0])}°` : '—'}</strong><span>Oggi</span></div></div>
        {w.daily?.precipitation_probability_max?.[0] != null && <p className="hint">Pioggia probabile {fmt(w.daily.precipitation_probability_max[0])}% · vento max {fmt(w.daily.wind_speed_10m_max?.[0])} km/h. Con pioggia o vento forte meglio una seduta indoor o sposta di un giorno.</p>}
        <p className="hint">Fonte Open-Meteo (senza chiave), aperto il {String(w.fetchedAt || '').slice(0, 10)}.</p>
      </div> : <p className="empty-mini">Tocca «Usa posizione» per meteo, pioggia e vento di oggi: serve per decidere seduta all’aperto o rullo.</p>}
    </article>
  );
}
