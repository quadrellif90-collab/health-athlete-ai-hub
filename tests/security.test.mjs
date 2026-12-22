import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const moduleUrl = new URL('../server/security.mjs', import.meta.url).href;
const imports = `import { encryptionStatus, encryptSecret, decryptSecret } from ${JSON.stringify(moduleUrl)};`;

function evaluate(env, code) {
  const childEnv = { ...process.env };
  for (const name of ['TOKEN_ENCRYPTION_KEY', 'TOKEN_ENCRYPTION_KEY_OVERRIDE', 'DATABASE_URL', 'NHOST_DB_URL', 'NODE_ENV']) delete childEnv[name];
  return execFileSync(process.execPath, ['--input-type=module', '-e', `${imports}\n${code}`], {
    env: { ...childEnv, ...env },
    encoding: 'utf8'
  }).trim();
}

test('la chiave AES esplicita in formato hex cifra e decifra', () => {
  const out = JSON.parse(evaluate({ NODE_ENV: 'production', TOKEN_ENCRYPTION_KEY: 'a'.repeat(64) }, `
    const ciphertext = encryptSecret('test-session');
    console.log(JSON.stringify({ status: encryptionStatus(), plaintext: decryptSecret(ciphertext) }));
  `));
  assert.deepEqual(out.status, { ephemeral: false, configured: true });
  assert.equal(out.plaintext, 'test-session');
});

test('la chiave AES esplicita accetta Base64 di 32 byte', () => {
  const out = JSON.parse(evaluate({ NODE_ENV: 'production', TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') }, `
    const ciphertext = encryptSecret('provider-secret');
    console.log(JSON.stringify({ status: encryptionStatus(), plaintext: decryptSecret(ciphertext) }));
  `));
  assert.equal(out.status.configured, true);
  assert.equal(out.plaintext, 'provider-secret');
});

test('in produzione la chiave dedicata è obbligatoria, ma i cifrati legacy restano leggibili', () => {
  const dbUrl = 'postgres://' + 'postgres' + ':' + 'sample-pass' + '@db.example.test:5432/nhost';
  const out = JSON.parse(evaluate({ NODE_ENV: 'production', DATABASE_URL: dbUrl }, `
    import crypto from 'node:crypto';
    const key = crypto.createHash('sha256').update('hah-token-key:' + process.env.DATABASE_URL).digest();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update('legacy-secret', 'utf8'), cipher.final()]);
    const legacy = [iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join('.');
    let writeBlocked = false;
    try { encryptSecret('new-secret'); } catch { writeBlocked = true; }
    console.log(JSON.stringify({ status: encryptionStatus(), writeBlocked, legacy: decryptSecret(legacy) }));
  `));
  assert.equal(out.status.configured, false);
  assert.equal(out.writeBlocked, true);
  assert.equal(out.legacy, 'legacy-secret');
});

test('una chiave esplicita malformata non abilita una chiave di ripiego', () => {
  const dbUrl = 'postgres://' + 'postgres' + ':' + 'sample-pass' + '@db.example.test:5432/nhost';
  const out = JSON.parse(evaluate({ NODE_ENV: 'production', DATABASE_URL: dbUrl, TOKEN_ENCRYPTION_KEY: 'invalid-key' }, `
    console.log(JSON.stringify({ status: encryptionStatus(), writeBlocked: (() => { try { encryptSecret('x'); return false; } catch { return true; } })() }));
  `));
  assert.equal(out.status.configured, false);
  assert.equal(out.writeBlocked, true);
});

test('la chiave sostitutiva prevale su quella originale non valida', () => {
  const out = JSON.parse(evaluate({ NODE_ENV: 'production', TOKEN_ENCRYPTION_KEY: 'invalid-key', TOKEN_ENCRYPTION_KEY_OVERRIDE: 'b'.repeat(64) }, `
    const ciphertext = encryptSecret('replacement-key');
    console.log(JSON.stringify({ status: encryptionStatus(), plaintext: decryptSecret(ciphertext) }));
  `));
  assert.deepEqual(out.status, { ephemeral: false, configured: true });
  assert.equal(out.plaintext, 'replacement-key');
});

test('una chiave sostitutiva malformata blocca la cifratura invece di ripiegare', () => {
  const out = JSON.parse(evaluate({ NODE_ENV: 'production', TOKEN_ENCRYPTION_KEY: 'a'.repeat(64), TOKEN_ENCRYPTION_KEY_OVERRIDE: 'invalid-key' }, `
    console.log(JSON.stringify({ status: encryptionStatus(), writeBlocked: (() => { try { encryptSecret('x'); return false; } catch { return true; } })() }));
  `));
  assert.equal(out.status.configured, false);
  assert.equal(out.writeBlocked, true);
});

test('un segreto casuale generato dall host (>=32 caratteri) viene derivato in chiave stabile', () => {
  const env = { TOKEN_ENCRYPTION_KEY: 'valore-casuale-generato-da-render-0123456789' };
  const out = JSON.parse(evaluate(env, `
    const payload = encryptSecret('token-provider');
    console.log(JSON.stringify({ status: encryptionStatus(), roundTrip: decryptSecret(payload) }));
  `));
  assert.equal(out.status.configured, true);
  assert.equal(out.roundTrip, 'token-provider');
  // Stesso valore in un altro processo: stessa chiave derivata, decifra il payload.
  const payload = evaluate(env, `console.log(encryptSecret('token-provider'));`);
  const out2 = evaluate(env, `console.log(decryptSecret(${JSON.stringify(payload)}));`);
  assert.equal(out2, 'token-provider');
});
