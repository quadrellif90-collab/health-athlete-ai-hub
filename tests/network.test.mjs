import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PULL_REFRESH_MAX,
  PULL_REFRESH_MAX_WIDTH,
  PULL_REFRESH_THRESHOLD,
  formatUpdateTime,
  isNetworkError,
  isOffline,
  isPullViewport,
  lastUpdateLabel,
  networkNotice,
  pullDistance,
  pullMessage,
  pullPhase,
  shouldPullRefresh
} from '../web/src/network.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('rilevamento offline e classificazione degli errori di rete', () => {
  assert.equal(isOffline(null), false);
  assert.equal(isOffline({ onLine: true }), false);
  assert.equal(isOffline({ onLine: false }), true);
  assert.equal(isNetworkError(Object.assign(new Error('giù'), { network: true })), true);
  assert.equal(isNetworkError(new Error('altro')), false);
  assert.equal(isNetworkError(null), false);
});

test('ora dell’ultimo aggiornamento riuscito e testo dell’indicatore', () => {
  const at = new Date(2026, 11, 25, 9, 5, 0).getTime();
  assert.equal(formatUpdateTime(at), '09:05');
  assert.equal(lastUpdateLabel(at), 'Ultimo aggiornamento 09:05');
  assert.equal(formatUpdateTime(null), '');
  assert.equal(formatUpdateTime(0), '');
  assert.equal(formatUpdateTime('non-data'), '');
  assert.equal(lastUpdateLabel(null), 'Ultimo aggiornamento non disponibile');
});

test('avviso di intestazione solo quando offline o dopo un errore di rete', () => {
  const at = new Date(2026, 11, 25, 18, 30, 0).getTime();
  assert.equal(networkNotice({ online: true, failed: false, lastUpdateAt: at }), null);
  const offline = networkNotice({ online: false, failed: false, lastUpdateAt: at });
  assert.equal(offline.status, 'offline');
  assert.equal(offline.title, 'Offline');
  assert.equal(offline.detail, 'Ultimo aggiornamento 18:30');
  const failed = networkNotice({ online: true, failed: true, lastUpdateAt: at });
  assert.equal(failed.status, 'error');
  assert.equal(failed.title, 'Rete non disponibile');
  assert.equal(failed.detail, 'Ultimo aggiornamento 18:30');
  const noUpdate = networkNotice({ online: true, failed: true, lastUpdateAt: null });
  assert.equal(noUpdate.detail, 'Ultimo aggiornamento non disponibile');
});

test('trascinamento verso il basso: solo in cima, con soglia e limite', () => {
  assert.equal(isPullViewport(430), true);
  assert.equal(isPullViewport(PULL_REFRESH_MAX_WIDTH), true);
  assert.equal(isPullViewport(PULL_REFRESH_MAX_WIDTH + 1), false);
  assert.equal(isPullViewport(0), false);
  assert.equal(isPullViewport('non-numero'), false);

  assert.equal(pullDistance({ startY: 100, currentY: 130, startScrollTop: 0 }), 30);
  assert.equal(pullDistance({ startY: 100, currentY: 80, startScrollTop: 0 }), 0);
  assert.equal(pullDistance({ startY: 100, currentY: 130, startScrollTop: 12 }), 0);
  assert.equal(pullDistance({ startY: 100, currentY: 500, startScrollTop: 0 }), PULL_REFRESH_MAX);
  assert.equal(pullDistance({ startY: 100, currentY: 130, startScrollTop: 0, max: 50 }), 30);
  assert.equal(pullDistance({ startY: 'x', currentY: 130, startScrollTop: 0 }), 0);
  assert.equal(pullDistance(), 0);

  assert.equal(shouldPullRefresh(PULL_REFRESH_THRESHOLD), true);
  assert.equal(shouldPullRefresh(PULL_REFRESH_THRESHOLD - 1), false);
  assert.equal(shouldPullRefresh(0), false);
  assert.equal(shouldPullRefresh(PULL_REFRESH_THRESHOLD, 40), true);
  assert.equal(pullPhase(0), 'idle');
  assert.equal(pullPhase(20), 'pulling');
  assert.equal(pullPhase(PULL_REFRESH_THRESHOLD), 'ready');
  assert.equal(pullPhase(80, 90), 'pulling');
  assert.equal(pullMessage('idle'), '');
  assert.equal(pullMessage('pulling'), 'Trascina per aggiornare');
  assert.equal(pullMessage('ready'), 'Rilascia per aggiornare');
  assert.equal(pullMessage('idle', true), 'Aggiorno…');
  assert.equal(pullMessage('ready', true), 'Aggiorno…');
});

test('api segnala successi ed errori di rete con un errore riconoscibile', () => {
  const api = read('web/src/api.ts');
  assert.match(api, /export type NetworkEvent = 'ok' \| 'network-error'/);
  assert.match(api, /export function subscribeNetwork\(/);
  assert.match(api, /emitNetwork\('network-error'\)/);
  assert.match(api, /emitNetwork\('ok'\)/);
  assert.match(api, /error\.network = true/);
  assert.match(api, /error\.status = 0/);
  assert.match(api, /fetchWithTimeout\(path,/);
});

test('intestazione, retry, ritorno online e pull-to-refresh collegati in App', () => {
  const app = read('web/src/App.tsx');
  assert.match(app, /import \{ isNetworkError, isOffline, isPullViewport, networkNotice, pullDistance, pullMessage, pullPhase, shouldPullRefresh \} from '\.\/network\.mjs'/);
  assert.match(app, /subscribeNetwork,/);
  assert.match(app, /const notice = networkNotice\(\{ online, failed: networkFailed, lastUpdateAt: lastRefreshAt \}\)/);
  assert.match(app, /className=\{`network-bar \$\{notice\.status\}`\}/);
  assert.match(app, /role="status" aria-live="polite"/);
  assert.match(app, /network-retry/);
  assert.match(app, /\{refreshing \? 'Riprovo…' : 'Riprova'\}/);
  assert.match(app, /className="btn small refresh-trigger"/);
  assert.match(app, /aria-label=\{refreshing \? 'Aggiornamento in corso' : 'Aggiorna i dati'\}/);
  assert.match(app, /className=\{`pull-indicator/);
  assert.match(app, /pull-indicator-icon/);
  assert.match(app, /pullMessage\(pullStage, refreshing\)/);
  assert.match(app, /window\.addEventListener\('online', syncOnline\)/);
  assert.match(app, /window\.addEventListener\('offline', syncOnline\)/);
  assert.match(app, /touchstart/);
  assert.match(app, /touchmove/);
  assert.match(app, /touchend/);
  assert.match(app, /touchcancel/);
  assert.match(app, /\{ passive: false \}/);
  assert.match(app, /\}, \[me\?\.user\?\.id, loading\]\);/);
  assert.match(app, /void refreshHandlerRef\.current\(false\)/);
  assert.match(app, /void refreshHandlerRef\.current\(true\)/);
  assert.match(app, /async function manualRefresh\(announce = true\)/);
  assert.match(app, /setLastRefreshAt\(Date\.now\(\)\)/);
  assert.match(app, /setState\(previous\);/);
  assert.match(app, /notify\(e\.message \|\| 'Salvataggio non riuscito'\)/);
});

test('stili dell’indicatore, del pulsante desktop e rispetto di prefers-reduced-motion', () => {
  const css = read('web/src/styles.css');
  assert.match(css, /\.network-bar \{/);
  assert.match(css, /\.network-bar\.offline \.network-bar-dot/);
  assert.match(css, /\.network-bar \.btn\.network-retry \{/);
  assert.match(css, /\.refresh-trigger \{/);
  assert.match(css, /\.pull-indicator \{/);
  assert.match(css, /\.pull-indicator\.refreshing \.pull-indicator-icon \{ animation: pull-refresh-spin/);
  assert.match(css, /@media \(max-width: 700px\) \{\s*\.refresh-trigger \{ display: none; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.network-bar, \.refresh-trigger, \.pull-indicator \{ transition: none !important; \}/);
  assert.match(css, /\.pull-indicator\.refreshing \.pull-indicator-icon \{ animation: none !important; \}/);
});
