import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installBannerMode, installDismissed, isIosSafari, isStandalone } from '../web/src/pwa-install.mjs';
import { drawIcon, ICON_FILES } from '../web/scripts/generate-icons.mjs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('manifest PWA italiano, standalone, colori Pedale Bellariese, icone 192/512/maskable', () => {
  const m = JSON.parse(read('../web/public/manifest.webmanifest'));
  assert.equal(m.name, 'Health Athlete AI Hub');
  assert.equal(m.short_name, 'Health Athlete');
  assert.equal(m.lang, 'it');
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, '/');
  assert.equal(m.scope, '/');
  assert.equal(m.theme_color, '#001319');
  assert.equal(m.background_color, '#eef3f5');
  const byPurpose = (purpose, sizes) => m.icons.some((i) => i.purpose === purpose && i.sizes === sizes && i.type === 'image/png');
  assert.ok(byPurpose('any', '192x192'));
  assert.ok(byPurpose('any', '512x512'));
  assert.ok(byPurpose('maskable', '512x512'));
});

test('icone generate a build-time: PNG validi con dimensioni dichiarate', () => {
  for (const [name, size, opts] of ICON_FILES) {
    const png = drawIcon(size, opts);
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], name);
    assert.equal(png.readUInt32BE(16), size, `${name} larghezza`);
    assert.equal(png.readUInt32BE(20), size, `${name} altezza`);
    assert.ok(png.length > 1000, `${name} non vuota`);
  }
  // Deterministiche: stessa icona, stessi byte.
  assert.ok(drawIcon(192).equals(drawIcon(192)));
});

test('service worker: mai cache API/auth/MCP, navigazioni network-first', () => {
  const sw = read('../web/public/sw.js');
  assert.match(sw, /hah-shell-v3/);
  assert.match(sw, /startsWith\('\/api\/'\)/);
  assert.match(sw, /startsWith\('\/auth\/'\)/);
  assert.match(sw, /'\/mcp'/);
  assert.match(sw, /isPrivatePath\(url\.pathname\)\) return/);
  assert.match(sw, /req\.mode === 'navigate'/);
  assert.match(sw, /skipWaiting/);
  assert.match(sw, /clients\.claim/);
  // Notifiche push: handler presenti, nessuna chiave VAPID nel sorgente.
  assert.match(sw, /addEventListener\('push'/);
  assert.match(sw, /showNotification/);
  assert.match(sw, /addEventListener\('notificationclick'/);
  assert.match(sw, /clients\.matchAll/);
  assert.doesNotMatch(sw, /VAPID_PRIVATE_KEY|VAPID_PUBLIC_KEY|applicationServerKey/);
});

test('registrazione SW solo in produzione HTTPS', () => {
  const main = read('../web/src/main.tsx');
  assert.match(main, /import\.meta\.env\.PROD/);
  assert.match(main, /protocol === 'https:'/);
  assert.match(main, /register\('\/sw\.js'\)/);
});

test('logica installazione: standalone nascosto, prompt, iOS, chiusura 14 giorni', () => {
  const now = Date.UTC(2026, 11, 22);
  assert.equal(isStandalone({ displayModeStandalone: true }), true);
  assert.equal(isStandalone({ navigatorStandalone: true }), true);
  assert.equal(isStandalone({}), false);
  assert.equal(installBannerMode({ standalone: true, hasPrompt: true, now }), null);
  assert.equal(installBannerMode({ hasPrompt: true, now }), 'prompt');
  assert.equal(installBannerMode({ iosSafari: true, now }), 'ios');
  assert.equal(installBannerMode({ now }), null);
  assert.equal(installBannerMode({ hasPrompt: true, dismissedAt: now - 1000, now }), null);
  assert.equal(installBannerMode({ hasPrompt: true, dismissedAt: now - 15 * 86400000, now }), 'prompt');
  assert.equal(installDismissed(now - 13 * 86400000, now), true);
  assert.equal(installDismissed(0, now), false);
});

test('riconoscimento iPhone/iPad Safari (non Chrome iOS, non desktop)', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const chromeIos = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1';
  const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
  const desktop = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36';
  assert.equal(isIosSafari(iphone, 5), true);
  assert.equal(isIosSafari(chromeIos, 5), false);
  assert.equal(isIosSafari(ipad, 5), true);
  assert.equal(isIosSafari(ipad, 0), false);
  assert.equal(isIosSafari(desktop, 0), false);
});
