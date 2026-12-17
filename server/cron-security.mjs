import crypto from 'node:crypto';

export function isAuthorizedCronRequest(req, secret) {
  if (req?.method !== 'POST') return false;
  const expected = Buffer.from(String(secret || ''));
  const supplied = Buffer.from(String(req?.headers?.['x-cron-key'] || ''));
  if (expected.length < 32 || supplied.length !== expected.length) return false;
  return crypto.timingSafeEqual(supplied, expected);
}
