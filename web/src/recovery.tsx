import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api';

type Any = Record<string, any>;
const pad = (n: number) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmt = (v: any, digits = 0) => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? '—' : new Intl.NumberFormat('it-IT', { maximumFractionDigits: digits }).format(Number(v));
const dateIt = (s: any) => { try { return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' }).format(new Date(`${String(s)}T12:00:00`)); } catch { return String(s || '—'); } };

const FIELDS: [string, string, string[]][] = [
  ['fatigue', 'Fatica', ['Fresco', 'Leggero', 'Medio', 'Molto', 'Distrutto']],
  ['soreness', 'Indolenzimento', ['Nessuno', 'Leggero', 'Medio', 'Forte', 'Molto forte']],
  ['stress', 'Stress', ['Calmo', 'Basso', 'Medio', 'Alto', 'Molto alto']],
  ['mood', 'Umore', ['Basso', 'Così così', 'Buono', 'Ottimo', 'Eccellente']]
];

/** Check-in giornaliero e tendenze 7/28/42 giorni con la fonte di ogni valore. */
export function RecoveryPanel({ save, state, toast }: { save: (s: Any) => Promise<void>; state: Any; toast: (s: string) => void }) {
  const [data, setData] = useState<Any>(null);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function load() {
    try { const d = await api('/api/recovery'); setData(d); }
    catch (e: any) { toast(e.message || 'Recupero non disponibile'); }
  }
  useEffect(() => { load(); }, []);

  function setField(key: string, value: string) {
    setFieldValues((prev) => ({ ...prev, [key]: prev[key] === value ? '' : value }));
  }

  async function saveCheckin(e: FormEvent) {
    e.preventDefault();
    if (!FIELDS.some(([k]) => fieldValues[k])) { toast('Compila almeno una voce del check-in'); return; }
    setBusy(true);
    try {
      const body: Any = { date: todayStr() };
      for (const [k] of FIELDS) if (fieldValues[k]) body[k] = Number(fieldValues[k]);
      const d = await api('/api/recovery/checkin', { method: 'POST', body: JSON.stringify(body) });
      setData((prev: Any) => ({ ...(prev || {}), checkin: d.checkin, checkins: d.checkins, trends: d.trends, subjective: d.subjective }));
      await save({ ...(state || {}), checkins: d.checkins });
      toast('Check-in salvato');
    } catch (err: any) { toast(err.message || 'Check-in non salvato'); }
    finally { setBusy(false); }
  }

  const trends = data?.trends;
  const latestCheck = data?.checkin;
  const checkins: Any[] = data?.checkins || [];

  return (
    <article className="card">
      <div className="card-head">
        <span className="kicker">Check-in di recupero</span>
        <span className="pill">{latestCheck ? `ultimo ${dateIt(latestCheck.date)}` : 'oggi'}</span>
      </div>
      <form onSubmit={saveCheckin} className="form">
        {
          FIELDS.map(([key, label, options]) => (
            <div className="row" key={key}>
              <span className="mini" style={{ minWidth: 92 }}>{label}</span>
              {options.map((opt, i) => (
                <button
                  type="button"
                  key={opt}
                  className={`chip${fieldValues[key] === String(i + 1) ? ' active' : ''}`}
                  onClick={() => setField(key, String(i + 1))}
                  aria-pressed={fieldValues[key] === String(i + 1)}
                  aria-label={`${label}: ${opt}`}
                >
                  {opt}
                </button>
              ))}
            </div>
          ))
        }
        <div className="row">
          <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Salvo…' : 'Salva check-in di oggi'}</button>
          <span className="mini">Scala 1–5: fatica (fresco → distrutto), indolenzimento (nessuno → molto forte), stress (calmo → molto alto), umore (basso → eccellente).</span>
        </div>
      </form>
      {checkins.length > 0 && (
        <div>
          <div className="card-head" style={{ marginTop: 14 }}><span className="kicker">Check-in recenti</span><span className="mini">{checkins.length}</span></div>
          {checkins.slice(-7).reverse().map((c: Any) => (
            <div className="link-row" key={c.date}>
              <div>
                <strong>{dateIt(c.date)}</strong>
                <span>{FIELDS.filter(([k]) => c[k] != null).map(([k, label]) => `${label} ${c[k]}/5`).join(' · ') || 'nessuna voce'}</span>
                <span>fonte: manuale (non misurato)</span>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="card-head" style={{ marginTop: 14 }}><span className="kicker">Tendenze 7 · 28 · 42 giorni</span><span className="mini">fonti per cella</span></div>
      {trends ? (
        <div className="table-scroll wide">
        <table className="data">
          <thead><tr><th>Metrica</th>{trends.windows.map((w: number) => <th key={w}>{w} g</th>)}</tr></thead>
          <tbody>
            {Object.keys(trends.metrics || {}).map((key) => {
              const m = trends.metrics[key];
              return (
                <tr key={key}>
                  <td><strong>{m.label}</strong><span className="mini" style={{ display: 'block' }}>{m.unit}</span></td>
                  {trends.windows.map((w: number) => {
                    const cell = m.windows[w];
                    return (
                      <td key={w}>
                        {cell.n ? `${fmt(cell.avg, m.digits)} ${m.unit}` : '—'}
                        <span className="mini" style={{ display: 'block' }}>{cell.sourceLabel}{cell.n ? ` · ${cell.n}g` : ''}</span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      ) : <p className="empty-mini">Servono dati di sonno, HRV e FC a riposo: le medie compaiono qui.</p>}
      <p className="hint">{trends?.note || 'Le medie usano solo i giorni con un valore disponibile e dichiarano la fonte: i misurati restano misurati, le stime sono marcate come stime.'}</p>
    </article>
  );
}
