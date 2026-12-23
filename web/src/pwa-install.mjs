// Logica pura banner "Installa app" (testata in tests/pwa.test.mjs).
// Le notifiche push stanno in push.mjs: senza chiavi VAPID restano spente.

/** Già installata/standalone: niente banner. */
export function isStandalone({ displayModeStandalone = false, navigatorStandalone = false } = {}) {
  return !!(displayModeStandalone || navigatorStandalone);
}

/** iPhone/iPad Safari: niente beforeinstallprompt, servono le istruzioni. */
export function isIosSafari(userAgent = '', maxTouchPoints = 0) {
  const ua = String(userAgent || '');
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  if (!ios) return false;
  // Chrome/Firefox/Edge su iOS non possono aggiungere alla Home allo stesso modo.
  return /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
}

export const INSTALL_DISMISS_DAYS = 14;

/** Chiusura recente del banner: non riproporlo subito. */
export function installDismissed(dismissedAt, now = Date.now()) {
  const ts = Number(dismissedAt) || 0;
  return ts > 0 && now - ts < INSTALL_DISMISS_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * Cosa mostrare: 'prompt' (pulsante Installa), 'ios' (istruzioni Safari)
 * o null (standalone, già chiusa di recente, browser senza supporto).
 */
export function installBannerMode({ standalone = false, hasPrompt = false, iosSafari = false, dismissedAt = 0, now = Date.now() } = {}) {
  if (standalone || installDismissed(dismissedAt, now)) return null;
  if (hasPrompt) return 'prompt';
  if (iosSafari) return 'ios';
  return null;
}
