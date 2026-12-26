import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Rete di sicurezza HTTP: avvia il server vero in DEMO_MODE su porta effimera
// e verifica le route critiche via HTTP reale, senza rete esterna.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let child;
let base;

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
  Object.assign(env, {
    NODE_ENV: 'development',
    DEMO_MODE: 'true',
    PORT: String(port),
    CRON_SECRET: 'segreto-cron-di-test-lungo-almeno-32-caratteri'
  });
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

test('HTTP demo: /api/health e /api/config dichiarano demo', async () => {
  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);
  const healthBody = await health.json();
  assert.equal(healthBody.ok, true);
  assert.equal(healthBody.version, '1.2.0');
  assert.equal(healthBody.components.database, 'demo-in-memoria');
  assert.equal(typeof healthBody.uptimeSec, 'number');
  assert.ok(health.headers.get('x-request-id'));

  const config = await fetch(`${base}/api/config`);
  assert.equal(config.status, 200);
  const configBody = await config.json();
  assert.equal(configBody.demo, true);
  assert.equal(configBody.backendReady, true);
  assert.deepEqual(configBody.freeProviders, ['openfoodfacts', 'open-meteo', 'intervals', 'local-coach']);
  assert.ok(!configBody.freeProviders.includes('wellness-project'));
  assert.ok(!configBody.freeProviders.includes('ai-vitals'));
});

test('HTTP demo: /api/state senza sessione risponde 401', async () => {
  const res = await fetch(`${base}/api/state`);
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.ok, false);
});

test('HTTP demo: callback OAuth MCP senza sessione torna all’app con errore auth', async () => {
  const res = await fetch(`${base}/api/connections/mcp/oauth/callback?state=x&code=y`, { redirect: 'manual' });
  assert.equal(res.status, 302, 'niente 401 JSON: si torna all’app');
  assert.equal(res.headers.get('location'), '/?mcp=error&reason=auth');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(await res.text(), '', 'nessun corpo JSON nel redirect');
});

test('HTTP demo: callback OAuth MCP con sessione resta gestito dal server', async () => {
  const res = await fetch(`${base}/api/connections/mcp/oauth/callback?state=non-valido&code=y`, {
    headers: { Authorization: 'Bearer demo:athlete' },
    redirect: 'manual'
  });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/?mcp=error&reason=state');
});

test('HTTP demo: chat con il coach locale risponde senza chiave e salva i messaggi', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const created = await fetch(`${base}/api/chat/threads`, {
    method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ title: 'Coach' })
  });
  assert.equal(created.status, 200);
  const thread = (await created.json()).thread;
  const sent = await fetch(`${base}/api/chat/threads/${thread.id}/messages`, {
    method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ content: 'Come sto oggi?' })
  });
  assert.equal(sent.status, 200);
  const body = await sent.json();
  assert.equal(body.ok, true);
  assert.match(body.reply, /Check-in del/);
  assert.equal(body.messages.length, 2);
  assert.equal(body.messages[0].role, 'user');
  assert.equal(body.messages[1].role, 'assistant');
  assert.match(body.messages[1].content, /Check-in del/);
});

test('HTTP demo: provider AI senza chiave dà un errore italiano, non una risposta finta', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const saved = await fetch(`${base}/api/ai/providers`, {
    method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ name: 'Senza chiave', kind: 'openai', keepKey: true })
  });
  assert.equal(saved.status, 200);
  const provider = (await saved.json()).provider;
  assert.equal(provider.hasKey, false);
  assert.ok(!JSON.stringify(provider).includes('encryptedApiKey'), 'nessuna chiave cifrata al browser');
  const created = await fetch(`${base}/api/chat/threads`, {
    method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ title: 'Coach', providerId: provider.id })
  });
  const thread = (await created.json()).thread;
  const failed = await fetch(`${base}/api/chat/threads/${thread.id}/messages`, {
    method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ content: 'Come sto oggi?', providerId: provider.id })
  });
  assert.equal(failed.status, 422);
  const failedBody = await failed.json();
  assert.equal(failedBody.ok, false);
  assert.equal(failedBody.error.code, 'ai_key_missing');
  assert.match(failedBody.error.message, /API key mancante/);
  const afterFail = await (await fetch(`${base}/api/chat/threads/${thread.id}`, { headers: auth })).json();
  assert.deepEqual(afterFail.messages, [], 'nessun messaggio finto salvato nel thread');

  const local = await fetch(`${base}/api/chat/threads/${thread.id}/messages`, {
    method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ content: 'Come sto oggi?', providerId: '' })
  });
  assert.equal(local.status, 200);
  const localBody = await local.json();
  assert.equal(localBody.ok, true);
  assert.match(localBody.reply, /Check-in del/);
});

test('HTTP demo: chat con un provider inesistente risponde 404 italiano', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const created = await fetch(`${base}/api/chat/threads`, {
    method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ title: 'Coach' })
  });
  const thread = (await created.json()).thread;
  const res = await fetch(`${base}/api/chat/threads/${thread.id}/messages`, {
    method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ content: 'Ciao', providerId: 'non-esiste' })
  });
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'provider');
  assert.match(body.error.message, /Provider AI non trovato/);
  const msgs = await (await fetch(`${base}/api/chat/threads/${thread.id}`, { headers: auth })).json();
  assert.deepEqual(msgs.messages, []);
});

test('HTTP demo: /api/me dichiara i provider AI con OAuth e la lista non espone segreti', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const me = await (await fetch(`${base}/api/me`, { headers: auth })).json();
  assert.deepEqual(me.aiOAuthKinds, ['openrouter', 'anthropic']);
  assert.ok(Array.isArray(me.aiProviders));
  assert.ok(me.aiProviders.every((p) => p && !('encryptedApiKey' in p) && !('encryptedSecret' in p)));
  assert.ok(!JSON.stringify(me.aiProviders).includes('encryptedApiKey'));
});

test('HTTP demo: accesso OAuth AI — start PKCE per OpenRouter e Claude, provider non OAuth rifiutato', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const start = (body) => fetch(`${base}/api/ai/oauth/start`, { method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify(body) });
  const openrouter = await start({ name: 'OR OAuth', kind: 'openrouter', model: '' });
  assert.equal(openrouter.status, 200);
  const orBody = await openrouter.json();
  assert.equal(orBody.mode, 'redirect');
  assert.ok(!orBody.pending, 'OpenRouter torna con lo state sul callback');
  const orUrl = new URL(orBody.authorizeUrl);
  assert.equal(orUrl.origin + orUrl.pathname, 'https://openrouter.ai/auth');
  assert.equal(orUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(orUrl.searchParams.get('code_challenge'));
  assert.ok(orUrl.searchParams.get('state'));
  assert.equal(orUrl.searchParams.get('callback_url'), `${base}/api/ai/oauth/callback`);
  assert.ok(!orBody.authorizeUrl.includes('secret'));

  const anthropic = await start({ name: 'Claude OAuth', kind: 'anthropic', model: 'claude-test' });
  assert.equal(anthropic.status, 200);
  const anBody = await anthropic.json();
  assert.equal(anBody.mode, 'code');
  assert.ok(anBody.pending);
  const anUrl = new URL(anBody.authorizeUrl);
  assert.equal(anUrl.origin + anUrl.pathname, 'https://claude.ai/oauth/authorize');
  assert.equal(anUrl.searchParams.get('client_id'), '9d1c250a-e61b-44d9-88ed-5944d1962f5e');
  assert.equal(anUrl.searchParams.get('redirect_uri'), 'https://console.anthropic.com/oauth/code/callback');
  assert.equal(anUrl.searchParams.get('scope'), 'org:create_api_key user:profile user:inference');
  assert.equal(anUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.match(anUrl.searchParams.get('state'), /^[A-Za-z0-9_-]{43}$/);
  assert.ok(!anBody.authorizeUrl.includes('secret'));

  const bad = await start({ name: 'OpenAI', kind: 'openai' });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, 'oauth_kind');
  const noName = await start({ name: '', kind: 'openrouter' });
  assert.equal(noName.status, 400);
  assert.equal((await noName.json()).error.code, 'name');
});

test('HTTP demo: callback OAuth AI senza sessione torna all’app con errore auth', async () => {
  const res = await fetch(`${base}/api/ai/oauth/callback?code=x&state=y`, { redirect: 'manual' });
  assert.equal(res.status, 302, 'niente 401 JSON: si torna all’app');
  assert.equal(res.headers.get('location'), '/?ai=error&reason=auth');
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('HTTP demo: callback OAuth AI con sessione e state non valido torna all’app con reason=state', async () => {
  const res = await fetch(`${base}/api/ai/oauth/callback?code=x&state=non-valido`, { headers: { Authorization: 'Bearer demo:athlete' }, redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/?ai=error&reason=state');
});

test('HTTP demo: finish OAuth Claude rifiuta codice mancante, pending non valido o di un altro utente', async () => {
  const start = async (role, body) => {
    const res = await fetch(`${base}/api/ai/oauth/start`, { method: 'POST', headers: mutatingHeaders({ Authorization: `Bearer demo:${role}` }), body: JSON.stringify(body) });
    return res.json();
  };
  const athlete = await start('athlete', { name: 'Claude personale', kind: 'anthropic', model: 'claude-test' });
  const finish = (role, body) => fetch(`${base}/api/ai/oauth/finish`, { method: 'POST', headers: mutatingHeaders({ Authorization: `Bearer demo:${role}` }), body: JSON.stringify(body) });

  const noCode = await finish('athlete', { code: '', pending: athlete.pending });
  assert.equal(noCode.status, 400);
  assert.equal((await noCode.json()).error.code, 'code');

  const badPending = await finish('athlete', { code: 'abc#def', pending: 'non-valido' });
  assert.equal(badPending.status, 400);
  assert.equal((await badPending.json()).error.code, 'state');

  const otherUser = await finish('coach', { code: 'abc#def', pending: athlete.pending });
  assert.equal(otherUser.status, 403);
  assert.equal((await otherUser.json()).error.code, 'user');

  const wrongState = await finish('athlete', { code: 'abc#sbagliato', pending: athlete.pending });
  assert.equal(wrongState.status, 400);
  const wrongStateBody = await wrongState.json();
  assert.equal(wrongStateBody.error.code, 'state');
  assert.match(wrongStateBody.error.message, /codice incollato non corrisponde/);
});

test('HTTP demo: login demo, lettura e PUT stato valido/invalido', async () => {
  const login = await fetch(`${base}/api/demo-login`, {
    method: 'POST',
    headers: mutatingHeaders(),
    body: JSON.stringify({ role: 'athlete' })
  });
  assert.equal(login.status, 200);
  const loginBody = await login.json();
  assert.equal(loginBody.ok, true);
  assert.ok(loginBody.accessToken);
  const auth = { Authorization: `Bearer ${loginBody.accessToken}` };

  const get = await fetch(`${base}/api/state`, { headers: auth });
  assert.equal(get.status, 200);
  const { state, stateVersion } = await get.json();
  assert.equal(typeof state, 'object');
  assert.equal(typeof stateVersion, 'number', 'GET dichiara la versione CAS');

  const put = await fetch(`${base}/api/state`, {
    method: 'PUT',
    headers: mutatingHeaders(auth),
    body: JSON.stringify({ state, stateVersion })
  });
  assert.equal(put.status, 200);
  const putBody = await put.json();
  assert.equal(putBody.ok, true);
  assert.equal(typeof putBody.state, 'object');
  assert.equal(putBody.stateVersion, stateVersion + 1, 'PUT CAS avanza la versione');

  const stale = await fetch(`${base}/api/state`, {
    method: 'PUT',
    headers: mutatingHeaders(auth),
    body: JSON.stringify({ state, stateVersion })
  });
  assert.equal(stale.status, 409, 'tab rimasta indietro: conflitto, niente sovrascrittura');
  assert.equal((await stale.json()).error.code, 'state_conflict');

  const legacy = await fetch(`${base}/api/state`, {
    method: 'PUT',
    headers: mutatingHeaders(auth),
    body: JSON.stringify({ state })
  });
  assert.equal(legacy.status, 200, 'client senza versione: comportamento legacy');

  const invalid = await fetch(`${base}/api/state`, {
    method: 'PUT',
    headers: mutatingHeaders(auth),
    body: JSON.stringify({ state: [] })
  });
  assert.equal(invalid.status, 400);
});

test('HTTP demo: percorsi critici autenticati (me, piano nutrizione, export)', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const me = await fetch(`${base}/api/me`, { headers: auth });
  assert.equal(me.status, 200);
  const meBody = await me.json();
  assert.equal(meBody.ok, true);
  assert.ok(meBody.mcp?.url?.endsWith('/mcp'));

  const plan = await fetch(`${base}/api/nutrition/plan`, { headers: auth });
  assert.equal(plan.status, 200);
  const planBody = await plan.json();
  assert.equal(planBody.ok, true);
  assert.ok(planBody.targets, 'target dichiarati nella risposta piano');

  const exported = await fetch(`${base}/api/export`, { headers: auth });
  assert.equal(exported.status, 200);
  const exportBody = await exported.json();
  assert.equal(exportBody.ok, true);
  assert.ok(exportBody.export?.state, 'export contiene lo stato senza token');
  assert.ok(!JSON.stringify(exportBody).includes('encryptedSecret'));
});

test('HTTP demo: backup con note ed etichette ripristina e non tocca lo stato su errore', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const original = await (await fetch(`${base}/api/state`, { headers: auth })).json();
  const stateWithName = { ...original.state, profile: { ...(original.state.profile || {}), name: 'Prova Backup Note' } };
  const restored = await fetch(`${base}/api/state`, {
    method: 'PUT',
    headers: mutatingHeaders(auth),
    body: JSON.stringify({
      state: stateWithName,
      stateVersion: original.stateVersion,
      backupNotes: {
        analysisNotes: { 'demo-a-1': '  Nota analisi ripristinata  ' },
        weekNotes: { '2026-12-14': 'Nota settimana ripristinata' },
        weekTags: { '2026-12-14': ' race ' }
      }
    })
  });
  assert.equal(restored.status, 200);
  const restoredBody = await restored.json();
  assert.equal(restoredBody.ok, true);
  assert.deepEqual(restoredBody.backupNotes, { analysisNotes: 1, weekNotes: 1, weekTags: 1 });
  assert.equal(restoredBody.state.profile.name, 'Prova Backup Note');
  const exported = await (await fetch(`${base}/api/export`, { headers: auth })).json();
  assert.deepEqual(exported.export.analysisNotes, { 'demo-a-1': 'Nota analisi ripristinata' });
  assert.deepEqual(exported.export.weekNotes, { '2026-12-14': 'Nota settimana ripristinata' });
  assert.deepEqual(exported.export.weekTags, { '2026-12-14': 'race' });

  const tagsOnly = await fetch(`${base}/api/state`, {
    method: 'PUT',
    headers: mutatingHeaders(auth),
    body: JSON.stringify({ state: restoredBody.state, stateVersion: restoredBody.stateVersion, backupNotes: { weekTags: { '2026-12-21': 'recovery' } } })
  });
  assert.equal(tagsOnly.status, 200);
  const afterTags = await (await fetch(`${base}/api/export`, { headers: auth })).json();
  assert.deepEqual(afterTags.export.weekTags, { '2026-12-21': 'recovery' });
  assert.deepEqual(afterTags.export.weekNotes, { '2026-12-14': 'Nota settimana ripristinata' }, 'categorie non richieste restano');
  assert.deepEqual(afterTags.export.analysisNotes, { 'demo-a-1': 'Nota analisi ripristinata' });

  const invalid = await fetch(`${base}/api/state`, {
    method: 'PUT',
    headers: mutatingHeaders(auth),
    body: JSON.stringify({
      state: { ...restoredBody.state, profile: { ...(restoredBody.state.profile || {}), name: 'Da non salvare' } },
      stateVersion: restoredBody.stateVersion + 1,
      backupNotes: { weekTags: { '2026-12-21': 'boh' } }
    })
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, 'backup_notes');
  const afterInvalid = await (await fetch(`${base}/api/state`, { headers: auth })).json();
  assert.equal(afterInvalid.state.profile.name, 'Prova Backup Note');
  assert.equal(afterInvalid.stateVersion, restoredBody.stateVersion + 1, 'stato non riscritto su errore note');

  const cleanup = await fetch(`${base}/api/state`, {
    method: 'PUT',
    headers: mutatingHeaders(auth),
    body: JSON.stringify({
      state: { ...afterInvalid.state, profile: original.state.profile },
      stateVersion: afterInvalid.stateVersion,
      backupNotes: { analysisNotes: {}, weekNotes: {}, weekTags: {} }
    })
  });
  assert.equal(cleanup.status, 200);
  const finalExport = await (await fetch(`${base}/api/export`, { headers: auth })).json();
  assert.deepEqual(finalExport.export.analysisNotes, {});
  assert.deepEqual(finalExport.export.weekNotes, {});
  assert.deepEqual(finalExport.export.weekTags, {});
  const finalState = await (await fetch(`${base}/api/state`, { headers: auth })).json();
  assert.equal(finalState.state.profile.name, original.state.profile.name);
});

test('HTTP demo: cancellazione account con conferma forte (401, frase errata, successo)', async () => {
  const unauthenticated = await fetch(`${base}/api/account`, {
    method: 'DELETE',
    headers: mutatingHeaders(),
    body: JSON.stringify({ confirmation: 'ELIMINA IL MIO ACCOUNT' })
  });
  assert.equal(unauthenticated.status, 401);

  const coachAuth = { Authorization: 'Bearer demo:coach' };
  const wrong = await fetch(`${base}/api/account`, {
    method: 'DELETE',
    headers: mutatingHeaders(coachAuth),
    body: JSON.stringify({ confirmation: 'elimina il mio account' })
  });
  assert.equal(wrong.status, 400);
  const wrongBody = await wrong.json();
  assert.equal(wrongBody.error.code, 'account_confirmation');
  const coachStillThere = await fetch(`${base}/api/me`, { headers: coachAuth });
  assert.equal(coachStillThere.status, 200, 'frase errata: nessun dato cancellato');

  // Proprietario demo: cancella anche la squadra di cui è owner.
  const ownerAuth = { Authorization: 'Bearer demo:owner' };
  const ownerBefore = await (await fetch(`${base}/api/me`, { headers: ownerAuth })).json();
  assert.equal(ownerBefore.teams.length, 1);
  const deletion = await fetch(`${base}/api/account`, {
    method: 'DELETE',
    headers: mutatingHeaders(ownerAuth),
    body: JSON.stringify({ confirmation: 'ELIMINA IL MIO ACCOUNT' })
  });
  assert.equal(deletion.status, 200);
  const deletionBody = await deletion.json();
  assert.equal(deletionBody.ok, true);
  assert.equal(deletionBody.authIdentityDeleted, false, 'identità Auth: residuo dichiarato');
  assert.equal(deletionBody.deleted.profiles, 1);
  assert.equal(deletionBody.deleted.teams, 1);
  assert.equal(deletionBody.deleted.user_state, 1);
  assert.match(deletion.headers.get('set-cookie') || '', /hah_session=;.*Max-Age=0/, 'sessione corrente chiusa');

  // Residuo dichiarato: il token demo (come un nuovo accesso Auth) ricrea un
  // profilo vuoto, senza squadre, connessioni o dati precedenti.
  const recreated = await (await fetch(`${base}/api/me`, { headers: ownerAuth })).json();
  assert.deepEqual(recreated.teams, []);
  assert.deepEqual(recreated.connections, []);
  const recreatedState = await (await fetch(`${base}/api/state`, { headers: ownerAuth })).json();
  assert.equal(recreatedState.state.profile.name, '');
});

test('HTTP demo: mutazione da origine diversa rifiutata 403', async () => {
  const res = await fetch(`${base}/api/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://esempio-non-valido.invalid' },
    body: JSON.stringify({ role: 'athlete' })
  });
  assert.equal(res.status, 403);
});

test('HTTP demo: POST /api/cron senza chiave risponde 403', async () => {
  const res = await fetch(`${base}/api/cron`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(res.status, 403);
});

test('HTTP demo: POST /mcp senza token risponde 401', async () => {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
  });
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.error.code, -32001);
});

test('HTTP demo: asset statico con ETag, 304 e gzip se la build web esiste', async () => {
  const res = await fetch(`${base}/`, { headers: { 'Accept-Encoding': 'gzip' } });
  if (res.status === 404 || res.status === 503) return; // CI server senza web/dist: logica coperta dai test puri
  assert.equal(res.status, 200);
  const etag = res.headers.get('etag');
  assert.ok(etag);
  assert.equal(res.headers.get('vary'), 'Accept-Encoding');
  await res.arrayBuffer();
  const cached = await fetch(`${base}/`, { headers: { 'If-None-Match': etag } });
  assert.equal(cached.status, 304);
});

test('HTTP demo: auto-sync all’apertura salta demo e dichiara freschezza', async () => {
  const login = await fetch(`${base}/api/demo-login`, { method: 'POST', headers: mutatingHeaders(), body: JSON.stringify({ role: 'athlete' }) });
  const { accessToken } = await login.json();
  const auth = { Authorization: `Bearer ${accessToken}` };
  const res = await fetch(`${base}/api/connections/auto-sync`, { method: 'POST', headers: mutatingHeaders(auth), body: '{}' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.ok(Array.isArray(body.results));
  assert.ok(body.results.every((r) => r.skipped === 'demo' || r.ok || r.skipped));
  const conns = await fetch(`${base}/api/connections`, { headers: auth });
  const connsBody = await conns.json();
  assert.ok(connsBody.connections.every((c) => c.freshness && typeof c.freshness.stale === 'boolean'));
});

test('HTTP demo: cron con chiave è idempotente a doppia chiamata', async () => {
  const call = () => fetch(`${base}/api/cron`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cron-key': 'segreto-cron-di-test-lungo-almeno-32-caratteri' },
    body: '{}'
  });
  const [a, b] = await Promise.all([call(), call()]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const bodyA = await a.json();
  const bodyB = await b.json();
  assert.equal(bodyA.ok, true);
  assert.deepEqual(bodyA.nightly, bodyB.nightly);
  assert.equal(bodyA.monthly, null);
  assert.equal(bodyA.diary?.skipped, 'database');
  const monthlyRes = await fetch(`${base}/api/cron?monthly=1`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cron-key': 'segreto-cron-di-test-lungo-almeno-32-caratteri' },
    body: '{}'
  });
  assert.equal(monthlyRes.status, 200);
  const monthlyBody = await monthlyRes.json();
  assert.equal(monthlyBody.ok, true);
  assert.equal(monthlyBody.monthly?.skipped, 'database');
});

test('HTTP demo: MCP — strumenti e scelta dello strumento per una sorgente non collegata danno errori italiani', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const discover = (body) => fetch(`${base}/api/connections/mcp/tools`, { method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify(body) });
  const missingTools = await discover({ provider: 'mcp:inesistente' });
  assert.equal(missingTools.status, 404);
  const missingBody = await missingTools.json();
  assert.equal(missingBody.error.code, 'not_found');
  assert.match(missingBody.error.message, /Sorgente MCP non collegata/);

  const badProvider = await discover({ provider: 'intervals' });
  assert.equal(badProvider.status, 400);
  assert.match((await badProvider.json()).error.message, /sorgente MCP/);

  const badUrl = await discover({ url: 'http://esempio.invalid/mcp', token: '' });
  assert.equal(badUrl.status, 400);
  assert.match((await badUrl.json()).error.message, /https/);

  const patch = (path, body) => fetch(`${base}${path}`, { method: 'PATCH', headers: mutatingHeaders(auth), body: JSON.stringify(body) });
  const noTool = await patch('/api/connections/mcp/mcp%3Ainesistente/tool', { tool: '' });
  assert.equal(noTool.status, 400);
  assert.match((await noTool.json()).error.message, /Scegli lo strumento/);

  const notMcp = await patch('/api/connections/mcp/intervals/tool', { tool: 'get_sleep_summary' });
  assert.equal(notMcp.status, 400);
  assert.equal((await notMcp.json()).error.code, 'provider');

  const missingSource = await patch('/api/connections/mcp/mcp%3Ainesistente/tool', { tool: 'get_sleep_summary' });
  assert.equal(missingSource.status, 404);
  const missingSourceBody = await missingSource.json();
  assert.equal(missingSourceBody.error.code, 'not_found');
  assert.match(missingSourceBody.error.message, /Sorgente MCP non collegata/);
});

test('HTTP demo: MCP — sync, retry e scollega su una sorgente inesistente rispondono in italiano', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const badUrl = await fetch(`${base}/api/connections/mcp`, { method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ name: 'Prova MCP', url: 'http://esempio.invalid/mcp', token: 'x' }) });
  assert.equal(badUrl.status, 400);
  assert.match((await badUrl.json()).error.message, /https/);

  const sync = await fetch(`${base}/api/connections/mcp/sync`, { method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ provider: 'mcp:inesistente' }) });
  assert.equal(sync.status, 404);
  assert.match((await sync.json()).error.message, /Sorgente MCP non collegata/);

  const retry = await fetch(`${base}/api/connections/sync-runs/retry`, { method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ runId: 'non-esiste' }) });
  assert.equal(retry.status, 404);
  assert.match((await retry.json()).error.message, /Esecuzione non trovata/);

  const del = await fetch(`${base}/api/connections/${encodeURIComponent('mcp:inesistente')}`, { method: 'DELETE', headers: mutatingHeaders(auth) });
  assert.equal(del.status, 200);
  assert.equal((await del.json()).ok, true);
});

test('HTTP demo: push — stato senza chiavi VAPID, iscrizione per dispositivo e preferenza', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const noSession = await fetch(`${base}/api/push/status`);
  assert.equal(noSession.status, 401);

  const status = await fetch(`${base}/api/push/status`, { headers: auth });
  assert.equal(status.status, 200);
  const statusBody = await status.json();
  assert.equal(statusBody.ok, true);
  assert.equal(statusBody.configured, false);
  assert.equal(statusBody.publicKey, null);
  assert.equal(statusBody.subscriptions, 0);
  assert.equal(statusBody.lastPush, null);
  assert.ok(!JSON.stringify(statusBody).includes('privateKey'));

  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/demo-dispositivo', keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
  const bad = await fetch(`${base}/api/push/subscribe`, { method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ subscription: { ...subscription, endpoint: 'http://fcm.googleapis.com/fcm/send/x' } }) });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error.message, /Iscrizione push/);

  const sub = await fetch(`${base}/api/push/subscribe`, { method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ subscription }) });
  assert.equal(sub.status, 200);
  const subBody = await sub.json();
  assert.equal(subBody.subscriptions, 1);
  const again = await fetch(`${base}/api/push/subscribe`, { method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ subscription }) });
  assert.equal((await again.json()).subscriptions, 1, 'stesso dispositivo non duplica');

  const prefs = await fetch(`${base}/api/training-alerts/preferences`, { method: 'PUT', headers: mutatingHeaders(auth), body: JSON.stringify({ preferences: { weeklyRecap: true, monthlyRecap: true, hardWorkoutReminder: false, lowReadiness: false, diaryReminder: true, push: true } }) });
  assert.equal(prefs.status, 200);
  const prefsBody = await prefs.json();
  assert.equal(prefsBody.state.preferences.trainingAlerts.push, true);
  assert.equal(prefsBody.state.preferences.trainingAlerts.weeklyRecap, true);
  assert.equal(prefsBody.state.preferences.trainingAlerts.monthlyRecap, true);
  assert.equal(prefsBody.state.preferences.trainingAlerts.diaryReminder, true);

  const legacy = await fetch(`${base}/api/training-alerts/preferences`, { method: 'PUT', headers: mutatingHeaders(auth), body: JSON.stringify({ preferences: { weeklyRecap: true, hardWorkoutReminder: false, lowReadiness: false } }) });
  assert.equal(legacy.status, 200);
  const legacyBody = await legacy.json();
  assert.equal(legacyBody.state.preferences.trainingAlerts.push, true, 'client vecchio non spegne il push');
  assert.equal(legacyBody.state.preferences.trainingAlerts.monthlyRecap, true, 'client vecchio non spegne il recap mensile');
  assert.equal(legacyBody.state.preferences.trainingAlerts.diaryReminder, true, 'client vecchio non spegne il promemoria diario');
  const badPrefs = await fetch(`${base}/api/training-alerts/preferences`, { method: 'PUT', headers: mutatingHeaders(auth), body: JSON.stringify({ preferences: { weeklyRecap: true, hardWorkoutReminder: false, lowReadiness: false, push: 'sì' } }) });
  assert.equal(badPrefs.status, 400);
  const badMonthly = await fetch(`${base}/api/training-alerts/preferences`, { method: 'PUT', headers: mutatingHeaders(auth), body: JSON.stringify({ preferences: { weeklyRecap: true, hardWorkoutReminder: false, lowReadiness: false, monthlyRecap: 'sì' } }) });
  assert.equal(badMonthly.status, 400);
  const badDiary = await fetch(`${base}/api/training-alerts/preferences`, { method: 'PUT', headers: mutatingHeaders(auth), body: JSON.stringify({ preferences: { weeklyRecap: true, hardWorkoutReminder: false, lowReadiness: false, diaryReminder: 'sì' } }) });
  assert.equal(badDiary.status, 400);

  const unsub = await fetch(`${base}/api/push/unsubscribe`, { method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify({ endpoint: subscription.endpoint }) });
  assert.equal(unsub.status, 200);
  assert.equal((await unsub.json()).subscriptions, 0);
});

test('HTTP demo: GET /api/plan/month espone il carico per sport anche del mese precedente', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const res = await fetch(`${base}/api/plan/month`, { headers: auth });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Array.isArray(body.month.sportLoad));
  assert.ok(body.previous && Array.isArray(body.previous.sportLoad));
  assert.ok(Array.isArray(body.month.weight?.points));
  assert.ok(body.previous && Array.isArray(body.previous.weight?.points));
});

test('HTTP demo: email di prova degli avvisi — simulata, non tocca consensi e recap, rate limit', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const unauth = await fetch(`${base}/api/training-alerts/test-email`, { method: 'POST', headers: mutatingHeaders(), body: '{}' });
  assert.equal(unauth.status, 401);

  const before = await (await fetch(`${base}/api/state`, { headers: auth })).json();
  const call = () => fetch(`${base}/api/training-alerts/test-email`, { method: 'POST', headers: mutatingHeaders(auth), body: '{}' });
  const first = await call();
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.ok, true);
  assert.equal(firstBody.simulated, true);
  assert.match(firstBody.message, /simulata|preview/i);

  const after = await (await fetch(`${base}/api/state`, { headers: auth })).json();
  assert.deepEqual(after.state.preferences.trainingAlerts, before.state.preferences.trainingAlerts, 'opt-in invariati');
  assert.deepEqual(after.state.trainingAlerts, before.state.trainingAlerts, 'stato ultimi recap e consegne invariato');

  for (let i = 0; i < 4; i += 1) {
    const allowed = await call();
    assert.equal(allowed.status, 200);
    await allowed.arrayBuffer();
  }
  const limited = await call();
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) >= 1);
  const limitedBody = await limited.json();
  assert.equal(limitedBody.error.code, 'rate_limit');
  assert.match(limitedBody.error.message, /Troppe richieste/);
});

test('HTTP demo: email di prova — Resend non configurato risponde 503 italiano', async () => {
  const port = await freePort();
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('NHOST_') || key.startsWith('TOKEN_ENCRYPTION') || key.startsWith('VAPID_') || key === 'APP_URL' || key === 'SENTRY_DSN' || key === 'RESEND_API_KEY') delete env[key];
  }
  Object.assign(env, { NODE_ENV: 'development', DEMO_MODE: 'true', PORT: String(port), APP_URL: 'https://health-athlete.example' });
  const proc = spawn(process.execPath, ['server.mjs'], { cwd: root, env, stdio: 'ignore' });
  try {
    const deadline = Date.now() + 15000;
    for (;;) {
      try {
        const health = await fetch(`http://127.0.0.1:${port}/api/health`);
        if (health.ok) break;
      } catch { /* attesa */ }
      if (Date.now() > deadline) throw new Error('server demo con APP_URL non raggiungibile');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const res = await fetch(`http://127.0.0.1:${port}/api/training-alerts/test-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://health-athlete.example', Authorization: 'Bearer demo:athlete' },
      body: '{}'
    });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.error.code, 'test_email');
    assert.match(body.error.message, /Resend non è configurato/);
    assert.match(body.error.message, /RESEND_API_KEY/);
  } finally {
    const exited = new Promise((resolve) => proc.once('exit', resolve));
    proc.kill('SIGTERM');
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 3000)).then(() => proc.kill('SIGKILL'))]);
  }
});

test('HTTP demo: SIGTERM chiude il processo con exit 0 (deploy senza tagli)', async () => {
  const port = await freePort();
  const env = { ...process.env, NODE_ENV: 'development', DEMO_MODE: 'true', PORT: String(port) };
  for (const key of Object.keys(env)) if (key.startsWith('NHOST_') || key.startsWith('TOKEN_ENCRYPTION')) delete env[key];
  const proc = spawn(process.execPath, ['server.mjs'], { cwd: root, env, stdio: 'ignore' });
  const deadline = Date.now() + 15000;
  for (;;) {
    try { const res = await fetch(`http://127.0.0.1:${port}/api/health`); if (res.ok) break; } catch { /* attesa */ }
    if (Date.now() > deadline) { proc.kill('SIGKILL'); throw new Error('secondo server demo non raggiungibile'); }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const exited = new Promise((resolve) => proc.once('exit', (code, signal) => resolve({ code, signal })));
  proc.kill('SIGTERM');
  const result = await Promise.race([exited, new Promise((resolve) => setTimeout(() => resolve(null), 5000))]);
  assert.deepEqual(result, { code: 0, signal: null });
});

test('HTTP demo: Garmin — chiave mancante o non valida e sync senza connessione in italiano', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const post = (path, body) => fetch(`${base}${path}`, { method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify(body) });
  const missing = await post('/api/connections/garmin', {});
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).error.message, 'Inserisci la chiave personale Garmin Connect.');
  const spaced = await post('/api/connections/garmin', { apiKey: 'chiave con spazi' });
  assert.equal(spaced.status, 400);
  assert.match((await spaced.json()).error.message, /senza spazi né a capo/);
  const sync = await post('/api/connections/garmin/sync', {});
  assert.equal(sync.status, 404);
  const syncBody = await sync.json();
  assert.equal(syncBody.error.code, 'not_found');
  assert.equal(syncBody.error.message, 'Collega prima Garmin Connect.');
  const del = await fetch(`${base}/api/connections/garmin`, { method: 'DELETE', headers: mutatingHeaders(auth) });
  assert.equal(del.status, 200);
  assert.equal((await del.json()).ok, true);
});


test('HTTP demo: Oura — token mancante o non valido e sync senza connessione in italiano', async () => {
  const auth = { Authorization: 'Bearer demo:athlete' };
  const post = (path, body) => fetch(`${base}${path}`, { method: 'POST', headers: mutatingHeaders(auth), body: JSON.stringify(body) });
  const missing = await post('/api/connections/oura', {});
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).error.message, 'Inserisci il token personale Oura.');
  const spaced = await post('/api/connections/oura', { token: 'token con spazi' });
  assert.equal(spaced.status, 400);
  assert.match((await spaced.json()).error.message, /senza spazi né a capo/);
  const sync = await post('/api/connections/oura/sync', {});
  assert.equal(sync.status, 404);
  const syncBody = await sync.json();
  assert.equal(syncBody.error.code, 'not_found');
  assert.equal(syncBody.error.message, 'Collega prima Oura.');
  const del = await fetch(`${base}/api/connections/oura`, { method: 'DELETE', headers: mutatingHeaders(auth) });
  assert.equal(del.status, 200);
  assert.equal((await del.json()).ok, true);
});
