import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Smoke demo estesi (P1-09 parziale senza browser/dipendenze): percorsi
// critici via HTTP reale sul server vero in DEMO_MODE. Niente rete esterna:
// /api/weather è esclusa di proposito (chiama Open-Meteo). La suite browser
// E2E resta fuori: qui si blocca il contratto HTTP che la UI consuma.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let child;
let base;
const auth = { Authorization: 'Bearer demo:athlete' };

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('NHOST_') || key.startsWith('TOKEN_ENCRYPTION') || key.startsWith('VAPID_') || key === 'APP_URL' || key === 'SENTRY_DSN' || key === 'RESEND_API_KEY') delete env[key];
  }
  Object.assign(env, { NODE_ENV: 'development', DEMO_MODE: 'true', PORT: String(port) });
  child = spawn(process.execPath, ['server.mjs'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const deadline = Date.now() + 15000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`Server demo uscito subito (${child.exitCode}): ${stderr.slice(0, 500)}`);
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) break;
    } catch { /* non ancora in ascolto */ }
    if (Date.now() > deadline) throw new Error(`Server demo non raggiungibile entro 15s: ${stderr.slice(0, 500)}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
});

after(async () => {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 3000)).then(() => child.kill('SIGKILL'))
  ]);
});

function mutatingHeaders(extra = {}) {
  return { 'Content-Type': 'application/json', Origin: base, ...extra };
}

test('smoke esteso: route di lettura critiche autenticate rispondono ok', async () => {
  const paths = [
    '/api/me', '/api/state', '/api/plan/week', '/api/plan/weeks', '/api/plan/month', '/api/recovery',
    '/api/strength', '/api/recipes', '/api/saved-meals', '/api/connections',
    '/api/coach/roster', '/api/coach/links', '/api/teams', '/api/analysis',
    '/api/foods/library', '/api/workouts', '/api/gear', '/api/races', '/api/focus',
    '/api/chat/threads', '/api/ai/providers', '/api/nutrition/plan',
    '/api/nutrition/adherence', '/api/export', '/api/push/status'
  ];
  for (const p of paths) {
    const res = await fetch(`${base}${p}`, { headers: auth });
    assert.equal(res.status, 200, p);
    const body = await res.json();
    assert.equal(body.ok, true, p);
    assert.ok(!JSON.stringify(body).includes('encryptedSecret'), `${p}: niente segreti cifrati`);
  }
});

test('smoke esteso: le stesse route senza sessione sono 401, ignote 404 italiano', async () => {
  for (const p of ['/api/plan/week', '/api/plan/month', '/api/recovery', '/api/connections', '/api/export', '/api/push/status']) {
    const res = await fetch(`${base}${p}`);
    assert.equal(res.status, 401, p);
  }
  const missing = await fetch(`${base}/api/inesistente`, { headers: auth });
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.message, 'Endpoint non trovato.');
});

test('smoke esteso: MCP initialize/tools/list con token, rotazione revoca il vecchio', async () => {
  const me = await (await fetch(`${base}/api/me`, { headers: auth })).json();
  const oldToken = me.mcp.token;
  assert.ok(oldToken);
  const call = (token, method) => fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {} })
  });
  const init = await (await call(oldToken, 'initialize')).json();
  assert.equal(init.result.serverInfo.name, 'health-athlete-ai-hub');
  const tools = await (await call(oldToken, 'tools/list')).json();
  assert.ok(Array.isArray(tools.result.tools) && tools.result.tools.length > 0);

  const rotated = await fetch(`${base}/api/mcp-token/rotate`, {
    method: 'POST', headers: mutatingHeaders(auth), body: '{}'
  });
  assert.equal(rotated.status, 200);
  const rotatedBody = await rotated.json();
  assert.notEqual(rotatedBody.mcp.token, oldToken);
  const revoked = await call(oldToken, 'tools/list');
  assert.equal(revoked.status, 401, 'vecchio token revocato dopo rotazione');
  const fresh = await call(rotatedBody.mcp.token, 'tools/list');
  assert.equal(fresh.status, 200);
});

test('smoke esteso: errori body (JSON invalido 400, content-type 415) e client-error', async () => {
  const invalid = await fetch(`${base}/api/state`, {
    method: 'PUT', headers: mutatingHeaders(auth), body: '{non-json'
  });
  assert.equal(invalid.status, 400);
  const wrongType = await fetch(`${base}/api/state`, {
    method: 'PUT', headers: { 'Content-Type': 'text/plain', Origin: base, ...auth }, body: '{}'
  });
  assert.equal(wrongType.status, 415);
  const clientError = await fetch(`${base}/api/client-error`, {
    method: 'POST', headers: mutatingHeaders(), body: JSON.stringify({ message: 'smoke', where: 'test' })
  });
  assert.equal(clientError.status, 200);
  assert.equal((await clientError.json()).forwarded, false, 'senza SENTRY_DSN niente inoltro');
});

test('smoke esteso: checkin recupero valido/invalido e logout azzera cookie', async () => {
  const bad = await fetch(`${base}/api/recovery/checkin`, {
    method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ date: 'non-una-data' })
  });
  assert.equal(bad.status, 400);
  const good = await fetch(`${base}/api/recovery/checkin`, {
    method: 'POST', headers: mutatingHeaders(auth),
    body: JSON.stringify({ date: new Date().toISOString().slice(0, 10), sleepQuality: 3, energy: 3, soreness: 2, mood: 4 })
  });
  assert.equal(good.status, 200, await good.clone().text().catch(() => ''));
  const recovery = await (await fetch(`${base}/api/recovery`, { headers: auth })).json();
  assert.ok(recovery.checkins.some((item) => item.date === new Date().toISOString().slice(0, 10)));

  const logout = await fetch(`${base}/api/auth/logout`, {
    method: 'POST', headers: mutatingHeaders(), body: '{}'
  });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie') || '', /hah_session=;.*Max-Age=0/);
});
