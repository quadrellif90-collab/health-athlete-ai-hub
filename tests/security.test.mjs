import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const moduleUrl = new URL('../server/security.mjs', import.meta.url).href;
const imports = `import { encryptionStatus, encryptSecret, decryptSecret } from ${JSON.stringify(moduleUrl)};`;

function evaluate(env, code) {
  const childEnv = { ...process.env };
  for (const name of ['TOKEN_ENCRYPTION_KEY', 'NODE_ENV']) delete childEnv[name];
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

test('in produzione senza TOKEN_ENCRYPTION_KEY la cifratura resta bloccata', () => {
  const out = JSON.parse(evaluate({ NODE_ENV: 'production' }, `
    let writeBlocked = false;
    try { encryptSecret('new-secret'); } catch { writeBlocked = true; }
    console.log(JSON.stringify({ status: encryptionStatus(), writeBlocked, plaintext: decryptSecret('x.y.z') }));
  `));
  assert.equal(out.status.configured, false);
  assert.equal(out.status.problem, 'missing');
  assert.equal(out.writeBlocked, true);
  assert.equal(out.plaintext, null);
});

test('una chiave esplicita malformata non abilita una chiave di ripiego', () => {
  const out = JSON.parse(evaluate({ NODE_ENV: 'production', TOKEN_ENCRYPTION_KEY: 'invalid-key' }, `
    console.log(JSON.stringify({ status: encryptionStatus(), writeBlocked: (() => { try { encryptSecret('x'); return false; } catch { return true; } })() }));
  `));
  assert.equal(out.status.configured, false);
  assert.equal(out.status.problem, 'format');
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
