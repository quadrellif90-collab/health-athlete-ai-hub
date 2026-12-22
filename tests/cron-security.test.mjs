import test from 'node:test';
import assert from 'node:assert/strict';
import { isAuthorizedCronRequest, cronSecretLengths } from '../server/cron-security.mjs';

const secret = 'a'.repeat(64);

test('il cron accetta solo POST con segreto nell’header dedicato', () => {
  assert.equal(isAuthorizedCronRequest({ method: 'POST', headers: { 'x-cron-key': secret } }, secret), true);
  assert.equal(isAuthorizedCronRequest({ method: 'GET', headers: { 'x-cron-key': secret } }, secret), false);
  assert.equal(isAuthorizedCronRequest({ method: 'POST', headers: {} }, secret), false);
  assert.equal(isAuthorizedCronRequest({ method: 'POST', url: `/api/cron?key=${secret}`, headers: {} }, secret), false);
});

test('il cron rifiuta segreti mancanti, deboli o errati', () => {
  const req = { method: 'POST', headers: { 'x-cron-key': secret } };
  assert.equal(isAuthorizedCronRequest(req, ''), false);
  assert.equal(isAuthorizedCronRequest(req, 'short'), false);
  assert.equal(isAuthorizedCronRequest({ ...req, headers: { 'x-cron-key': 'b'.repeat(64) } }, secret), false);
});

test('il cron tollera whitespace/newline da copia-incolla su entrambi i lati', () => {
  assert.equal(isAuthorizedCronRequest({ method: 'POST', headers: { 'x-cron-key': `  ${secret}\n` } }, secret), true);
  assert.equal(isAuthorizedCronRequest({ method: 'POST', headers: { 'x-cron-key': secret } }, `\n${secret}  `), true);
  assert.deepEqual(cronSecretLengths({ headers: { 'x-cron-key': ` ${secret}\n` } }, ` ${secret} `), { expectedChars: 64, suppliedChars: 64 });
});

test('il cron rifiuta segreto atteso corto anche dopo trim', () => {
  const short = 'a'.repeat(31);
  assert.equal(isAuthorizedCronRequest({ method: 'POST', headers: { 'x-cron-key': short } }, `  ${short}\n`), false);
});
