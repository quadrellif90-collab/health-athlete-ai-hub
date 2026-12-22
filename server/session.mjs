/**
 * Scadenza assoluta della sessione applicativa: il payload del cookie cifrato
 * porta `iat`/`exp` (secondi Unix) e il server rifiuta sessioni oltre 30 giorni
 * dal login, anche se il refresh token Nhost fosse ancora valido. I cookie
 * emessi prima di questa modifica (senza iat/exp) non sono più validi: serve
 * un nuovo login. Il refresh dei token Nhost conserva iat/exp originali.
 */

export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/** Aggiunge iat/exp a una nuova sessione; se già presenti e coerenti li conserva. */
export function stampSession(session, nowSeconds = Math.floor(Date.now() / 1000)) {
  const iat = Number(session?.iat);
  const exp = Number(session?.exp);
  if (Number.isFinite(iat) && Number.isFinite(exp) && exp > iat) return { ...session, iat, exp };
  const start = Math.round(Number(nowSeconds) || Math.floor(Date.now() / 1000));
  return { ...session, iat: start, exp: start + SESSION_MAX_AGE_SECONDS };
}

/** Vero solo con iat/exp presenti, coerenti e non scaduti (con tolleranza di clock skew). */
export function isSessionCurrent(session, nowSeconds = Math.floor(Date.now() / 1000)) {
  const iat = Number(session?.iat);
  const exp = Number(session?.exp);
  const now = Number(nowSeconds);
  if (!Number.isFinite(iat) || !Number.isFinite(exp) || !Number.isFinite(now)) return false;
  if (exp <= iat || exp - iat > SESSION_MAX_AGE_SECONDS + 60) return false;
  if (iat > now + 60) return false;
  return now < exp;
}
