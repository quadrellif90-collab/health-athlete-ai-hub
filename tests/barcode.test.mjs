import test from 'node:test';
import assert from 'node:assert/strict';
import {
  barcodeEnvironment, barcodeSupportMessage, rearCameraConstraints, createBarcodeDetector,
  normalizeScannedBarcode, pickBarcodeCode, cameraErrorMessage, stopCameraStream
} from '../web/src/barcode.mjs';

test('scansione barcode supportata solo con BarcodeDetector e fotocamera in contesto sicuro', () => {
  const Detector = function BarcodeDetector() {};
  const camera = { mediaDevices: { getUserMedia() {} } };
  assert.deepEqual(
    barcodeEnvironment({ nav: camera, win: { BarcodeDetector: Detector, isSecureContext: true } }),
    { supported: true, hasDetector: true, hasCamera: true, reason: null }
  );
  const noDetector = barcodeEnvironment({ nav: camera, win: { isSecureContext: true } });
  assert.equal(noDetector.supported, false);
  assert.equal(noDetector.reason, 'detector');
  assert.equal(noDetector.hasDetector, false);
  assert.match(barcodeSupportMessage(noDetector), /BarcodeDetector/);
  const noCamera = barcodeEnvironment({ nav: {}, win: { BarcodeDetector: Detector } });
  assert.equal(noCamera.supported, false);
  assert.equal(noCamera.reason, 'camera');
  assert.match(barcodeSupportMessage(noCamera), /fotocamera/i);
  assert.equal(barcodeEnvironment({ nav: camera, win: { BarcodeDetector: Detector, isSecureContext: false } }).reason, 'camera');
  assert.equal(barcodeSupportMessage({ supported: true }), '');
});

test('fotocamera posteriore senza audio e detector con ripiego', () => {
  const constraints = rearCameraConstraints();
  assert.equal(constraints.audio, false);
  assert.deepEqual(constraints.video, { facingMode: { ideal: 'environment' } });
  const seen = [];
  const StrictDetector = function StrictDetector(options) { seen.push(options); };
  const detector = createBarcodeDetector(StrictDetector);
  assert.ok(detector instanceof StrictDetector);
  assert.deepEqual(seen[0].formats, ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128']);
  const fallbackSeen = [];
  const FallbackDetector = function FallbackDetector(options) {
    fallbackSeen.push(options);
    if (options) throw new Error('formato non supportato');
  };
  const fallback = createBarcodeDetector(FallbackDetector);
  assert.ok(fallback instanceof FallbackDetector);
  assert.equal(fallbackSeen.length, 2);
  assert.equal(fallbackSeen[1], undefined);
  assert.equal(createBarcodeDetector(null), null);
});

test('codice barcode ripulito e primo valore valido del detector', () => {
  assert.equal(normalizeScannedBarcode(' 80 0123 4567890 '), '8001234567890');
  assert.equal(normalizeScannedBarcode('ABC-123_x'), 'ABC-123_x');
  assert.equal(normalizeScannedBarcode(''), null);
  assert.equal(normalizeScannedBarcode(null), null);
  assert.equal(normalizeScannedBarcode('x'.repeat(65)), null);
  assert.equal(normalizeScannedBarcode('80\u0000'), null);
  assert.equal(normalizeScannedBarcode('80/12'), null);
  assert.equal(pickBarcodeCode([{ rawValue: '' }, { rawValue: ' 800123 ' }, { rawValue: '999' }]), '800123');
  assert.equal(pickBarcodeCode([]), null);
  assert.equal(pickBarcodeCode(null), null);
  assert.equal(pickBarcodeCode([{ rawValue: '80/12' }]), null);
});

test('errori fotocamera in italiano e stop di tutte le tracce', () => {
  assert.equal(cameraErrorMessage({ name: 'NotAllowedError' }), 'Permesso fotocamera negato: riabilitalo e riprova.');
  assert.equal(cameraErrorMessage({ name: 'SecurityError' }), 'Permesso fotocamera negato: riabilitalo e riprova.');
  assert.match(cameraErrorMessage({ name: 'NotFoundError' }), /non trovata/);
  assert.match(cameraErrorMessage({ name: 'NotReadableError' }), /in uso da un’altra app/);
  assert.match(cameraErrorMessage({ name: 'OverconstrainedError' }), /posteriore non disponibile/);
  assert.match(cameraErrorMessage({ name: 'AbortError' }), /interrotta/);
  assert.match(cameraErrorMessage(new Error('x')), /^Fotocamera non disponibile/);
  const stopped = [];
  stopCameraStream({ getTracks: () => [{ stop: () => stopped.push('video') }, { stop: () => stopped.push('audio') }] });
  assert.deepEqual(stopped, ['video', 'audio']);
  stopCameraStream(null);
  stopCameraStream({ getTracks: () => [{ stop: () => { throw new Error('già ferma'); } }] });
});
