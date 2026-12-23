import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeMcpUrl, mcpProviderId, isMcpProvider, providerLabel,
  encodeMcpMeta, decodeMcpMeta, mcpScopesWithTool, argsForTool,
  wellnessRow, wellnessRowsFromToolResult, mcpTools, mcpCallTool, syncMcpSource, selectWellnessTools, defaultToolFor
} from '../server/mcp-sources.mjs';
import { mergeIntervals } from '../server/providers.mjs';

const originalFetch = globalThis.fetch;

function jsonResponse(body, headers = {}) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...headers } });
}

function sseResponse(messages, headers = {}) {
  const body = messages.map((message) => `event: message\ndata: ${JSON.stringify(message)}\n\n`).join('');
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream', ...headers } });
}

/** Server MCP finto: risponde a initialize, notifications/initialized, tools/list e tools/call. */
function stubServer({ tools = [], callResult = null, callError = null } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const message = JSON.parse(options.body);
    calls.push({ url, message, headers: options.headers, redirect: options.redirect });
    if (message.method === 'initialize') {
      return jsonResponse({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'stub' } } }, { 'mcp-session-id': 'sess-1' });
    }
    if (message.method === 'notifications/initialized') return new Response('', { status: 202 });
    if (message.method === 'tools/list') return jsonResponse({ jsonrpc: '2.0', id: message.id, result: { tools } });
    if (message.method === 'tools/call') {
      if (callError) return jsonResponse({ jsonrpc: '2.0', id: message.id, error: { code: -32000, message: callError } });
      return jsonResponse({ jsonrpc: '2.0', id: message.id, result: callResult });
    }
    return jsonResponse({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Metodo non supportato' } });
  };
  return { fetchImpl, calls };
}

test('l URL del server MCP deve essere pubblico e in https', () => {
  assert.equal(normalizeMcpUrl('https://wellnessproject.ai/api/mcp'), 'https://wellnessproject.ai/api/mcp');
  assert.throws(() => normalizeMcpUrl('http://wellnessproject.ai/api/mcp'), /https/);
  assert.throws(() => normalizeMcpUrl('https://localhost:3000/mcp'), /rete locale/);
  assert.throws(() => normalizeMcpUrl('https://192.168.1.20/mcp'), /nome host/);
  assert.throws(() => normalizeMcpUrl('https://utente:segreto@example.com/mcp'), /credenziali/);
  assert.throws(() => normalizeMcpUrl('non-un-url'), /non valido/);
  assert.throws(() => normalizeMcpUrl(''), /URL del server MCP/);
});

test('identificativo, etichetta e metadati della sorgente MCP', () => {
  assert.equal(mcpProviderId('Wellness Project'), 'mcp:wellness-project');
  assert.equal(mcpProviderId('AI + Vitals'), 'mcp:ai-vitals');
  assert.equal(isMcpProvider('mcp:wellness-project'), true);
  assert.equal(isMcpProvider('intervals'), false);
  assert.equal(providerLabel('intervals'), 'Intervals.icu');
  assert.equal(providerLabel('mcp:wellness-project', 'Wellness Project'), 'Wellness Project');
  assert.equal(providerLabel('mcp:altro'), 'Server MCP altro');

  const encoded = encodeMcpMeta({ url: 'https://example.com/mcp', tool: 'get_health_data', tools: 85 });
  assert.deepEqual(encoded, ['mcp', 'url=https://example.com/mcp', 'tool=get_health_data', 'tools=85']);
  assert.deepEqual(decodeMcpMeta(encoded), { url: 'https://example.com/mcp', tool: 'get_health_data', tools: 85, oauth: false });
  assert.deepEqual(decodeMcpMeta(['a', 'b=c']), { url: null, tool: null, tools: null, oauth: false });
  assert.deepEqual(
    decodeMcpMeta(encodeMcpMeta({ url: 'https://missingmcp.com/garmin/mcp', tool: 'get_sleep_summary', tools: 157, oauth: true })),
    { url: 'https://missingmcp.com/garmin/mcp', tool: 'get_sleep_summary', tools: 157, oauth: true }
  );
});

test('gli argomenti seguono lo schema dello strumento', () => {
  assert.deepEqual(argsForTool({ inputSchema: { properties: { days: {} } } }, 7), { days: 7 });
  assert.deepEqual(argsForTool({ inputSchema: { properties: { Limit: {} } } }, 5), { Limit: 5 });
  const ranged = argsForTool({ inputSchema: { properties: { from: {}, to: {} } } }, 10);
  assert.equal(Object.keys(ranged).length, 2);
  assert.match(ranged.from, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(argsForTool({ inputSchema: { properties: {} } }, 10), {});
  assert.deepEqual(argsForTool(null, 10), {});
});

test('uno strumento MCP viene letto da JSON e da event stream, con token e sessione', async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    const message = JSON.parse(options.body);
    calls.push({ url, message, headers: options.headers, redirect: options.redirect });
    if (message.method === 'initialize') {
      return sseResponse([{ jsonrpc: '2.0', id: message.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} } } }], { 'mcp-session-id': 'sess-42' });
    }
    if (message.method === 'notifications/initialized') return new Response('', { status: 202 });
    return jsonResponse({ jsonrpc: '2.0', id: message.id, result: { tools: [{ name: 'get_health_data', description: 'Ultimi 7 giorni', inputSchema: { properties: { days: {} } } }] } });
  };
  try {
    const tools = await mcpTools('https://example.com/mcp', 'tok-123');
    assert.equal(tools.length, 1);
    assert.equal(tools[0].name, 'get_health_data');
    assert.equal(tools[0].inputSchema.properties.days !== undefined, true);
    assert.equal(calls[0].headers.Authorization, 'Bearer tok-123');
    assert.equal(calls[0].headers['X-API-Key'], undefined, 'solo Bearer: X-API-Key verrebbe inoltrata dai redirect');
    assert.equal(calls[0].redirect, 'error');
    assert.equal(calls[2].headers['Mcp-Session-Id'], 'sess-42', 'la sessione MCP viene mantenuta tra le chiamate');
  } finally { globalThis.fetch = originalFetch; }
});

test('un errore JSON-RPC e un token rifiutato diventano errori leggibili', async () => {
  globalThis.fetch = async (url, options) => {
    const message = JSON.parse(options.body);
    if (message.method === 'initialize') return jsonResponse({ jsonrpc: '2.0', id: message.id, result: {} });
    return jsonResponse({ jsonrpc: '2.0', id: message.id, error: { code: -32000, message: 'boom interno' } }, {});
  };
  try {
    await assert.rejects(() => mcpTools('https://example.com/mcp', 'tok'), (err) => { assert.match(err.message, /ha risposto con un errore/); assert.doesNotMatch(err.message, /boom interno/); assert.match(err.detail, /boom interno/); return true; });
  } finally { globalThis.fetch = originalFetch; }

  globalThis.fetch = async () => new Response('unauthorized', { status: 401 });
  try {
    await assert.rejects(() => mcpTools('https://example.com/mcp', 'tok'), (err) => {
      assert.equal(err.status, 401);
      assert.match(err.message, /rifiutato il token/);
      return true;
    });
  } finally { globalThis.fetch = originalFetch; }
});

test('un giorno di benessere viene normalizzato solo con valori plausibili', () => {
  const full = wellnessRow({ date: '2026-01-09', sleep: 7.5, hrv: 62, restingHR: 41, readiness: 80, steps: 8200, weight: 70.5 }, 'mcp:test');
  assert.equal(full.date, '2026-01-09');
  assert.equal(full.sleepHours, 7.5);
  assert.equal(full.hrv, 62);
  assert.equal(full.restingHr, 41);
  assert.equal(full.readiness, 80);
  assert.equal(full.steps, 8200);
  assert.equal(full.weightKg, 70.5);
  assert.equal(full.source, 'mcp:test');

  assert.equal(wellnessRow({ day: '2026-01-08', sleep_seconds: 27000 }, 'mcp:test').sleepHours, 7.5, 'i secondi dichiarati vengono convertiti');
  assert.equal(wellnessRow({ date: '2026-01-07', sleep: { hours: 8 } }, 'mcp:test').sleepHours, 8, 'il sonno annidato in ore');
  assert.equal(wellnessRow({ date: '2026-01-06', weight_g: 70500 }, 'mcp:test').weightKg, 70.5);
  assert.equal(wellnessRow({ date: '2026-01-05', readiness: { score: 82 } }, 'mcp:test').readiness, 82);

  assert.equal(wellnessRow({ date: '2026-01-04', sleep: 450 }, 'mcp:test'), null, 'senza unità non si converte: riga scartata');
  assert.equal(wellnessRow({ date: '2026-01-03', hrv: 900 }, 'mcp:test'), null, 'un valore fuori scala non diventa un dato');
  assert.equal(wellnessRow({ hrv: 60 }, 'mcp:test'), null, 'senza data la riga non esiste');
});

test('le righe vengono estratte da content o structuredContent e deduplicate per data', () => {
  const fromText = wellnessRowsFromToolResult({
    content: [{ type: 'text', text: JSON.stringify({ days: [
      { date: '2026-01-09', hrv: 60 },
      { date: '2026-01-08', sleep: 7 },
      { senza: 'data' }
    ] }) }]
  }, 'mcp:test');
  assert.equal(fromText.rows.length, 2);
  assert.equal(fromText.skipped, 1);
  assert.equal(fromText.rows[0].date, '2026-01-08', 'le righe sono ordinate per data');

  const fromStructured = wellnessRowsFromToolResult({ structuredContent: { data: [{ date: '2026-01-09', sleeping: 3, sleep: 6 }, { date: '2026-01-09', hrv: 55 }] } }, 'mcp:test');
  assert.equal(fromStructured.rows.length, 1);
  assert.equal(fromStructured.rows[0].sleepHours, 6);
  assert.equal(fromStructured.rows[0].hrv, 55, 'la stessa data unisce i campi delle due righe');
});

test('il sync MCP chiama lo strumento scelto e restituisce i giorni', async () => {
  const { fetchImpl, calls } = stubServer({
    tools: [{ name: 'get_health_data', inputSchema: { properties: { days: {} } } }],
    callResult: { content: [{ type: 'text', text: JSON.stringify([{ date: '2026-01-09', hrv: 61, sleep: 7.5 }]) }] }
  });
  const out = await syncMcpSource({ url: 'https://example.com/mcp', token: 'tok', tool: 'get_health_data', days: 7, source: 'mcp:test', fetchImpl });
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].hrv, 61);
  assert.equal(out.tool, 'get_health_data');
  const call = calls.find((item) => item.message.method === 'tools/call');
  assert.deepEqual(call.message.params, { name: 'get_health_data', arguments: { days: 7 } });
});

test('il sync MCP segnala strumento assente e risposte non riconoscibili', async () => {
  const missing = stubServer({ tools: [{ name: 'altro' }] });
  await assert.rejects(() => syncMcpSource({ url: 'https://example.com/mcp', token: 'tok', tool: 'get_health_data', fetchImpl: missing.fetchImpl }), /non trovato su questo server/);

  const empty = stubServer({ tools: [{ name: 'get_health_data' }], callResult: { content: [{ type: 'text', text: JSON.stringify([{ nota: 'niente dati' }]) }] } });
  await assert.rejects(() => syncMcpSource({ url: 'https://example.com/mcp', token: 'tok', tool: 'get_health_data', fetchImpl: empty.fetchImpl }), /riconoscibile/);

  const failing = stubServer({ tools: [{ name: 'get_health_data' }], callError: 'limite giornaliero raggiunto' });
  await assert.rejects(() => mcpCallTool('https://example.com/mcp', 'tok', 'get_health_data', {}, { fetchImpl: failing.fetchImpl }), /limite giornaliero/);
});

test('un server MCP completa i giorni ma non sovrascrive i valori di Intervals', async () => {
  const state = { intervals: { fetchedAt: null, wellness: [], activities: [], events: [] } };
  await mergeIntervals(state, {
    fetchedAt: '2026-01-10T06:00:00.000Z',
    wellness: [{ date: '2026-01-09', sleepHours: 7.5, hrv: 60, source: 'intervals' }],
    activities: [],
    events: []
  });
  const merged = await mergeIntervals(state, {
    fetchedAt: '2026-01-10T07:00:00.000Z',
    wellness: [{ date: '2026-01-09', sleepHours: 6, hrv: 70, restingHr: 45, readiness: 82, source: 'mcp:wellness' }],
    activities: [],
    events: []
  });
  const row = state.intervals.wellness.find((item) => item.date === '2026-01-09');
  assert.equal(merged.counts.wellness.added, 0);
  assert.equal(row.sleepHours, 7.5);
  assert.equal(row.hrv, 60);
  assert.equal(row.restingHr, 45, 'i campi mancanti vengono completati');
  assert.equal(row.readiness, 82);
  assert.equal(row.source, 'intervals', 'la fonte principale resta quella che possiede la riga');
  assert.equal(row.fieldsSource.restingHr, 'mcp:wellness');

  await mergeIntervals(state, {
    fetchedAt: '2026-01-10T08:00:00.000Z',
    wellness: [{ date: '2026-01-11', hrv: 58, source: 'mcp:wellness' }],
    activities: [],
    events: []
  });
  const solo = state.intervals.wellness.find((item) => item.date === '2026-01-11');
  assert.equal(solo.source, 'mcp:wellness', 'un giorno che solo il server MCP fornisce appartiene al server MCP');
});

test('un valore mancante non cancella un dato gia noto nello stesso giorno', async () => {
  const state = { intervals: { fetchedAt: null, wellness: [], activities: [], events: [] } };
  await mergeIntervals(state, {
    fetchedAt: '2026-01-10T06:00:00.000Z',
    wellness: [{ date: '2026-01-09', sleepHours: 7.5, hrv: 60, source: 'intervals' }],
    activities: [],
    events: []
  });
  await mergeIntervals(state, {
    fetchedAt: '2026-01-10T09:00:00.000Z',
    wellness: [{ date: '2026-01-09', sleepHours: null, hrv: 64, source: 'intervals' }],
    activities: [],
    events: []
  });
  const row = state.intervals.wellness.find((item) => item.date === '2026-01-09');
  assert.equal(row.sleepHours, 7.5, 'il sonno resta quello noto');
  assert.equal(row.hrv, 64, 'lo stesso provider aggiorna i propri valori');
});

test('get_stats con date obbligatoria: argomenti con data e sync per giorno', async () => {
  const { cleanProviderError } = await import('../server/mcp-sources.mjs');
  const tool = { name: 'get_stats', inputSchema: { type: 'object', properties: { date: { type: 'string' } }, required: ['date'] } };
  assert.deepEqual(argsForTool(tool, 14, { timezone: 'Europe/Rome', date: '2026-12-22' }), { date: '2026-12-22' });

  const calls = [];
  const fetchImpl = async (url, options) => {
    const message = JSON.parse(options.body);
    calls.push(message);
    if (message.method === 'initialize') return jsonResponse({ jsonrpc: '2.0', id: message.id, result: {} }, { 'mcp-session-id': 's1' });
    if (message.method === 'notifications/initialized') return new Response('', { status: 202 });
    if (message.method === 'tools/list') return jsonResponse({ jsonrpc: '2.0', id: message.id, result: { tools: [tool] } });
    const date = message.params.arguments.date;
    assert.match(date, /^\d{4}-\d{2}-\d{2}$/, 'ogni chiamata passa date obbligatoria');
    return jsonResponse({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: JSON.stringify({ steps: 8000, restingHeartRate: 48 }) }] } });
  };
  const out = await syncMcpSource({ url: 'https://example.com/mcp', token: 'tok', tool: 'get_stats', days: 3, source: 'mcp:garmin', fetchImpl, timezone: 'Europe/Rome' });
  const toolCalls = calls.filter((m) => m.method === 'tools/call');
  assert.equal(toolCalls.length, 3, 'una chiamata per giorno della finestra');
  assert.equal(new Set(toolCalls.map((m) => m.params.arguments.date)).size, 3);
  assert.equal(out.rows.length, 3);
  assert.equal(out.rows[0].steps, 8000, 'risposta senza data datata con la data richiesta');

  const raw = 'Error executing tool get_stats: 1 validation error for get_statsArguments date Field required [type=missing, input_value={}, input_type=dict] For further information visit https://errors.pydantic.dev/2.11/v/missing';
  const clean = cleanProviderError(raw, 'get_stats');
  assert.match(clean, /manca un dato obbligatorio \(date\)/);
  assert.doesNotMatch(clean, /pydantic|input_value|https:/);
});

test('forme Garmin get_stats: piatta, annidata, wrappata e senza data', () => {
  // Piatta tipo usersummary Garmin: totalSteps/averageStressLevel/bodyBattery.
  const flat = wellnessRow({ calendarDate: '2026-12-21', totalSteps: 10432, restingHeartRate: 47, averageStressLevel: 28, bodyBatteryMostRecentValue: 76, totalKilocalories: 2400 }, 'mcp:garmin');
  assert.equal(flat.date, '2026-12-21');
  assert.equal(flat.steps, 10432);
  assert.equal(flat.restingHr, 47);
  assert.equal(flat.stress, 28);
  assert.equal(flat.readiness, 76);

  // Annidata tipo dailySleepDTO/hrvSummary.
  const nested = wellnessRow({
    calendarDate: '2026-12-20',
    dailySleepDTO: { sleepTimeSeconds: 26100, sleepScoresDTO: { overallScore: 84 } },
    hrvSummary: { lastNightAvg: 58, status: 'BALANCED' }
  }, 'mcp:garmin');
  assert.equal(nested.sleepHours, 7.3);
  assert.equal(nested.sleepScore, 84);
  assert.equal(nested.hrv, 58);

  // Senza data: datata dalla richiesta, valori solo da chiavi Garmin.
  const noDate = wellnessRowsFromToolResult(
    { content: [{ type: 'text', text: JSON.stringify({ totalSteps: 9000, averageStressLevel: 31 }) }] },
    'mcp:garmin', '2026-12-22'
  );
  assert.equal(noDate.rows.length, 1);
  assert.equal(noDate.rows[0].date, '2026-12-22');
  assert.equal(noDate.rows[0].steps, 9000);

  // Wrappata FastMCP { result: {...} } e testo con prefisso attorno al JSON.
  const wrapped = wellnessRowsFromToolResult(
    { structuredContent: { result: { calendarDate: '2026-12-19', totalSteps: 7000 } } }, 'mcp:garmin'
  );
  assert.equal(wrapped.rows[0].steps, 7000);
  const prefixed = wellnessRowsFromToolResult(
    { content: [{ type: 'text', text: `Stats: ${JSON.stringify({ calendarDate: '2026-12-18', restingHeartRate: 49 })}` }] }, 'mcp:garmin'
  );
  assert.equal(prefixed.rows[0].restingHr, 49);

  // Diagnostica: sole chiavi, mai valori.
  const unknown = wellnessRowsFromToolResult(
    { content: [{ type: 'text', text: JSON.stringify({ campoStrano: 12345, altro: { interno: 'segreto' } }) }] }, 'mcp:garmin'
  );
  assert.equal(unknown.rows.length, 0);
  assert.deepEqual(unknown.shapeKeys, ['campoStrano', 'altro', 'altro.interno']);
});

/** Server MCP finto con risultato diverso per strumento. */
function stubMultiToolServer({ tools = [], results = {} } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const message = JSON.parse(options.body);
    calls.push(message);
    if (message.method === 'initialize') return jsonResponse({ jsonrpc: '2.0', id: message.id, result: {} }, { 'mcp-session-id': 's1' });
    if (message.method === 'notifications/initialized') return new Response('', { status: 202 });
    if (message.method === 'tools/list') return jsonResponse({ jsonrpc: '2.0', id: message.id, result: { tools } });
    const name = message.params.name;
    const payload = typeof results[name] === 'function' ? results[name](message.params.arguments) : results[name];
    if (payload === undefined) return jsonResponse({ jsonrpc: '2.0', id: message.id, error: { code: -32602, message: `strumento sconosciuto ${name}` } });
    return jsonResponse({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: JSON.stringify(payload) }] } });
  };
  return { fetchImpl, calls };
}

test('selezione strumenti benessere: dedicati prima, get_stats solo ripiego', () => {
  const tools = [
    { name: 'get_stats', inputSchema: { properties: { date: {} }, required: ['date'] } },
    { name: 'get_activities', inputSchema: { properties: { days: {} } } },
    { name: 'get_sleep_summary', inputSchema: { properties: { date: {} }, required: ['date'] } },
    { name: 'get_hrv_data', inputSchema: { properties: { start_date: {}, end_date: {} } } },
    { name: 'get_heart_rate', inputSchema: { properties: { date: {} }, required: ['date'] } },
    { name: 'get_training_readiness', inputSchema: { properties: { date: {} }, required: ['date'] } },
    { name: 'get_sleep_detail', inputSchema: { properties: { activity_id: {} }, required: ['activity_id'] } }
  ];
  const { wellness, fallback } = selectWellnessTools(tools, 'get_stats');
  assert.deepEqual(wellness.map((t) => t.name), ['get_sleep_summary', 'get_hrv_data', 'get_heart_rate', 'get_training_readiness']);
  assert.equal(fallback.name, 'get_stats', 'get_stats salvato resta solo ripiego');
  assert.ok(!wellness.some((t) => t.name === 'get_sleep_detail'), 'required ignoto (activity_id): non chiamabile');
});

test('sync Garmin-like: sonno e HRV dedicati fusi per data, get_stats non chiamato', async () => {
  const tools = [
    { name: 'get_stats', inputSchema: { properties: { date: {} }, required: ['date'] } },
    { name: 'get_sleep_data', inputSchema: { properties: { date: {} }, required: ['date'] } },
    { name: 'get_hrv', inputSchema: { properties: { days: {} } } }
  ];
  const { fetchImpl, calls } = stubMultiToolServer({
    tools,
    results: {
      get_stats: ({ date }) => ({ date, distance_meters: 12000, total_calories: 2400, active_calories: 600 }),
      get_sleep_data: ({ date }) => ({ calendarDate: date, dailySleepDTO: { sleepTimeSeconds: 27000 } }),
      get_hrv: [{ date: '2026-12-21', lastNightAvg: 58 }, { date: '2026-12-22', lastNightAvg: 61 }]
    }
  });
  const out = await syncMcpSource({ url: 'https://example.com/mcp', token: 'tok', tool: 'get_stats', days: 3, source: 'mcp:garmin', fetchImpl, timezone: 'Europe/Rome' });
  const called = calls.filter((m) => m.method === 'tools/call').map((m) => m.params.name);
  assert.ok(!called.includes('get_stats'), 'con strumenti benessere presenti get_stats non viene chiamato');
  assert.deepEqual([...new Set(called)].sort(), ['get_hrv', 'get_sleep_data']);
  assert.deepEqual(out.toolsUsed.sort(), ['get_hrv', 'get_sleep_data']);
  const fused = out.rows.find((row) => row.hrv === 61);
  assert.ok(fused, 'riga HRV presente');
  const sleepRow = out.rows.find((row) => row.sleepHours === 7.5);
  assert.ok(sleepRow, 'riga sonno presente');
  const sameDay = out.rows.filter((row) => row.date === fused.date);
  assert.equal(sameDay.length, 1, 'una sola riga per data dopo la fusione');
});

test('solo get_stats attività: errore italiano chiaro con strumenti provati', async () => {
  const tools = [{ name: 'get_stats', inputSchema: { properties: { date: {} }, required: ['date'] } }];
  const { fetchImpl } = stubMultiToolServer({
    tools,
    results: { get_stats: ({ date }) => ({ date, distance_meters: 9000, total_calories: 2300, active_calories: 500 }) }
  });
  await assert.rejects(
    () => syncMcpSource({ url: 'https://example.com/mcp', token: 'tok', tool: 'get_stats', days: 2, source: 'mcp:garmin', fetchImpl, timezone: 'Europe/Rome' }),
    (err) => {
      assert.equal(err.status, 422);
      assert.match(err.message, /Strumenti provati: get_stats/);
      assert.match(err.message, /statistiche attività \(distanza, calorie\)/);
      assert.match(err.detail, /distance_meters/);
      return true;
    }
  );
});

test('strumento predefinito e scelta dello strumento conservano i metadati', () => {
  const tools = [
    { name: 'get_activities', inputSchema: { properties: { days: {} } } },
    { name: 'get_sleep_summary', inputSchema: { properties: { days: {} } } },
    { name: 'get_hrv', inputSchema: { properties: { days: {} } } }
  ];
  assert.equal(defaultToolFor(tools), 'get_sleep_summary');
  assert.equal(defaultToolFor([{ name: 'get_stats', inputSchema: { properties: { date: {} }, required: ['date'] } }]), 'get_stats', 'senza strumenti dedicati resta il ripiego');
  assert.equal(defaultToolFor([]), null);

  const scopes = encodeMcpMeta({ url: 'https://missingmcp.com/garmin/mcp', tool: 'get_sleep_summary', tools: 157, oauth: true });
  const next = mcpScopesWithTool(scopes, 'get_hrv', 159);
  assert.deepEqual(decodeMcpMeta(next), { url: 'https://missingmcp.com/garmin/mcp', tool: 'get_hrv', tools: 159, oauth: true });
  const same = mcpScopesWithTool(scopes, 'get_hrv');
  assert.equal(decodeMcpMeta(same).tools, 157, 'senza conteggio resta quello salvato');
  assert.equal(decodeMcpMeta(same).oauth, true, 'OAuth resta salvato');
});

test('errori del server MCP in italiano: rete, timeout e accesso richiesto', async () => {
  const originalFetch = globalThis.fetch;
  const fast = { retrySleep: async () => {} };
  try {
    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    await assert.rejects(() => mcpTools('https://example.com/mcp', 'tok', fast), (err) => {
      assert.equal(err.status, 502);
      assert.match(err.message, /non raggiungibile/);
      assert.doesNotMatch(err.message, /fetch failed/, 'il testo tecnico resta solo nel dettaglio');
      assert.match(err.detail, /fetch failed/);
      return true;
    });
    globalThis.fetch = async () => { const e = new Error('aborted'); e.name = 'TimeoutError'; throw e; };
    await assert.rejects(() => mcpTools('https://example.com/mcp', 'tok', fast), (err) => {
      assert.equal(err.status, 504);
      assert.match(err.message, /non ha risposto in tempo/);
      return true;
    });
    globalThis.fetch = async () => new Response('', { status: 401 });
    await assert.rejects(() => mcpTools('https://example.com/mcp', '', fast), (err) => {
      assert.equal(err.status, 401);
      assert.match(err.message, /richiede l’accesso/);
      assert.match(err.message, /Accedi con OAuth/);
      return true;
    });
    await assert.rejects(() => mcpTools('https://example.com/mcp', 'tok', fast), (err) => {
      assert.equal(err.status, 401);
      assert.match(err.message, /rifiutato il token/);
      assert.match(err.message, /Accedi con OAuth/);
      return true;
    });
  } finally { globalThis.fetch = originalFetch; }
});
