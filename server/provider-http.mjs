/**
 * Lettura limitata delle risposte dei provider esterni (MCP, OAuth, Intervals.icu,
 * provider AI, Open Food Facts, Open-Meteo, Nhost): oltre il cap si interrompe la
 * lettura invece di accumulare in memoria una risposta arbitrariamente grande.
 * Cap scelto: 5 MiB, sopra le risposte legittime attese (stream inclusi) e sotto
 * una soglia che possa mettere in crisi l'istanza singola.
 */

export const MAX_PROVIDER_RESPONSE_BYTES = 5 * 1024 * 1024;

function tooLarge(label, maxBytes) {
  const err = new Error(`Risposta ${label} troppo grande (oltre ${Math.round(maxBytes / 1024 / 1024)} MB): lettura interrotta.`);
  err.status = 502;
  err.code = 'provider_response_too_large';
  return err;
}

/** Testo della risposta con cap in byte; supporta stream web e risposte finte dei test. */
export async function readResponseText(res, options = {}) {
  const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : MAX_PROVIDER_RESPONSE_BYTES;
  const label = String(options.label || 'del provider');
  const declared = Number(res?.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    try { await res.body?.cancel?.(); } catch { /* già chiusa */ }
    throw tooLarge(label, maxBytes);
  }
  const reader = res?.body && typeof res.body.getReader === 'function' ? res.body.getReader() : null;
  if (reader) {
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        try { await reader.cancel(); } catch { /* già chiusa */ }
        throw tooLarge(label, maxBytes);
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  if (typeof res?.text === 'function') {
    const text = await res.text();
    if (Buffer.byteLength(String(text || ''), 'utf8') > maxBytes) throw tooLarge(label, maxBytes);
    return String(text || '');
  }
  if (typeof res?.json === 'function') {
    const data = await res.json().catch(() => null);
    const text = data === null || data === undefined ? '' : JSON.stringify(data);
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw tooLarge(label, maxBytes);
    return text;
  }
  return '';
}

/** JSON della risposta con cap; null se il corpo è vuoto o non è JSON. */
export async function readResponseJson(res, options = {}) {
  const text = await readResponseText(res, options);
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}
