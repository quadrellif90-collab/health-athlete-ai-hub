const pad = (value) => String(value).padStart(2, '0');
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Mese precedente/successivo in formato AAAA-MM; null se il mese non è valido. */
export function shiftMonth(month, delta) {
  if (typeof month !== 'string' || !MONTH_RE.test(month)) return null;
  const [year, m] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, m - 1 + Math.round(Number(delta) || 0), 1));
  const y = date.getUTCFullYear();
  if (y < 2000 || y > 2200) return null;
  return `${y}-${pad(date.getUTCMonth() + 1)}`;
}

/** Titolo italiano del mese (es. «Dicembre 2026»). */
export function monthTitle(month) {
  if (typeof month !== 'string' || !MONTH_RE.test(month)) return '';
  try {
    const text = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' }).format(new Date(`${month}-01T12:00:00`));
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : month;
  } catch { return month; }
}
