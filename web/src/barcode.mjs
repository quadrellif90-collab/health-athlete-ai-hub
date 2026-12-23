// Logica pura per la scansione barcode con la fotocamera (testata in tests/barcode.test.mjs).
// La fotocamera resta locale: nessun frame o immagine esce dal browser, solo il codice letto.

/** Formati Open Food Facts più comuni: EAN/UPC e Code128. */
const PREFERRED_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'];

/** Disponibilità nel browser di BarcodeDetector e della fotocamera (contesto sicuro). */
export function barcodeEnvironment({ nav, win } = {}) {
  const n = nav || (typeof navigator !== 'undefined' ? navigator : null);
  const w = win || (typeof window !== 'undefined' ? window : null);
  const Detector = w ? w.BarcodeDetector : (typeof globalThis !== 'undefined' ? globalThis.BarcodeDetector : null);
  const hasDetector = typeof Detector === 'function';
  const secure = w?.isSecureContext !== false;
  const hasCamera = !!(n && n.mediaDevices && typeof n.mediaDevices.getUserMedia === 'function' && secure);
  const supported = hasDetector && hasCamera;
  return { supported, hasDetector, hasCamera, reason: supported ? null : (hasDetector ? 'camera' : 'detector') };
}

/** Avviso in italiano quando la scansione non è disponibile. */
export function barcodeSupportMessage(environment) {
  if (environment?.supported) return '';
  return environment?.reason === 'camera'
    ? 'Scansione barcode non disponibile: fotocamera non accessibile in questo browser. Inserisci il codice nel campo Barcode.'
    : 'Scansione barcode non disponibile: questo browser non supporta BarcodeDetector. Inserisci il codice nel campo Barcode.';
}

/** Vincoli fotocamera: posteriore se disponibile, senza audio. */
export function rearCameraConstraints() {
  return { audio: false, video: { facingMode: { ideal: 'environment' } } };
}

/** Crea BarcodeDetector con i formati utili; ripiega sul costruttore senza opzioni. */
export function createBarcodeDetector(Detector) {
  const Ctor = Detector || (typeof globalThis !== 'undefined' ? globalThis.BarcodeDetector : null);
  if (typeof Ctor !== 'function') return null;
  try { return new Ctor({ formats: [...PREFERRED_FORMATS] }); }
  catch { try { return new Ctor(); } catch { return null; } }
}

/** Codice letto dal detector: stringa ripulita o null se non valida. */
export function normalizeScannedBarcode(raw) {
  const value = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!value || value.length > 64) return null;
  if (!/^[A-Za-z0-9._-]+$/.test(value)) return null;
  return value;
}

/** Primo codice valido tra le rilevazioni del detector. */
export function pickBarcodeCode(detections) {
  if (!Array.isArray(detections)) return null;
  for (const item of detections) {
    const code = normalizeScannedBarcode(item?.rawValue);
    if (code) return code;
  }
  return null;
}

/** Errori fotocamera in italiano, senza dettagli tecnici. */
export function cameraErrorMessage(error) {
  const name = String(error?.name || '');
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Permesso fotocamera negato: riabilitalo e riprova.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'Fotocamera posteriore non trovata su questo dispositivo.';
  if (name === 'NotReadableError' || name === 'TrackStartError') return 'Fotocamera non disponibile: è in uso da un’altra app.';
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') return 'Fotocamera posteriore non disponibile su questo dispositivo.';
  if (name === 'AbortError') return 'Apertura della fotocamera interrotta: riprova.';
  return 'Fotocamera non disponibile: riprova o inserisci il codice nel campo Barcode.';
}

/** Ferma tutte le tracce dello stream fotocamera (idempotente). */
export function stopCameraStream(stream) {
  try {
    const tracks = stream && typeof stream.getTracks === 'function' ? stream.getTracks() : [];
    for (const track of tracks) {
      try { if (track && typeof track.stop === 'function') track.stop(); } catch { /* traccia già chiusa */ }
    }
  } catch { /* stream non valido */ }
}
