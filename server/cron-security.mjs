import crypto from 'node:crypto';

/** Trim difensivo: whitespace/newline da copia-incolla non devono rompere il cron. */
export function trimmedCronSecret(value) {
  return String(value || '').trim();
}

/** Solo lunghezze per diagnostica: mai valori o hash nei log/health. */
export function cronSecretLengths(req, secret) {
  return {
    expectedChars: trimmedCronSecret(secret).length,
    suppliedChars: trimmedCronSecret(req?.headers?.['x-cron-key']).length
  };
}

export function isAuthorizedCronRequest(req, secret) {
  if (req?.method !== 'POST') return false;
  const expected = Buffer.from(trimmedCronSecret(secret));
  const supplied = Buffer.from(trimmedCronSecret(req?.headers?.['x-cron-key']));
  if (expected.length < 32 || supplied.length !== expected.length) return false;
  return crypto.timingSafeEqual(supplied, expected);
}
