import { deletePhoto, readPhotos, restorePhotoImage, savePhoto, savePhotoLabel } from '../lib/browser-records';
import { PLANT_DETECTOR_REVISION, PLANT_DETECTOR_SOURCE, selectPlantCrop } from '../lib/plant-detection';
import { rankVisionLogits, VISION_LABELS } from '../lib/vision-result';

async function jpeg(width: number, height: number, color: string): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo preparar la prueba.');
  context.fillStyle = color;
  context.fillRect(0, 0, width, height);
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('No se pudo crear el JPEG de prueba.')), 'image/jpeg',
  ));
}

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

export function verifyPhotoRecovery() { return verifyRecovery(false); }
export function verifyConcurrentLegacyRestore() { return verifyRecovery(true); }

async function verifyRecovery(legacyRace: boolean) {
  const id = `recovery-fixture-${crypto.randomUUID()}`;
  const otherId = `recovery-fixture-${crypto.randomUUID()}`;
  const original = await jpeg(32, 24, '#58a54e');
  const replacement = await jpeg(32, 24, '#d08a50');
  const originalArrayBuffer = Blob.prototype.arrayBuffer;
  let database: IDBDatabase | undefined;
  let resume: (() => void) | undefined;
  const vision = rankVisionLogits(VISION_LABELS.map((_, index) => index === 5 ? 10 : 0), 10);
  vision.crop = selectPlantCrop({
    source: PLANT_DETECTOR_SOURCE, revision: PLANT_DETECTOR_REVISION, inferenceMs: 1,
    plants: [{ score: 0.9, box: [0.1, 0.1, 0.9, 0.9] }],
  }, 32, 24);
  try {
    await savePhoto({ id, capturedAt: Date.now(), label: 'sana', image: original, reading: null, vision,
      healthReference: { label: 'aspecto-saludable', reviewedAt: Date.now(), method: 'revision-visual-manual' } });
    await savePhoto({ id: otherId, capturedAt: Date.now(), label: 'sin-revisar', image: original, reading: null });
    for (const invalid of [new Blob(['not jpeg'], { type: 'image/jpeg' }), await jpeg(25, 24, '#000')]) {
      let rejected = false;
      try { await restorePhotoImage(id, invalid); } catch { rejected = true; }
      assert(rejected, 'La copia inválida o de dimensiones distintas no fue rechazada.');
    }
    let photo = (await readPhotos()).find(item => item.id === id);
    assert(photo && (await photo.image.arrayBuffer()).byteLength === original.size, 'Una copia rechazada modificó el registro.');
    const restored = await restorePhotoImage(id, replacement);
    photo = (await readPhotos()).find(item => item.id === id);
    assert(photo?.vision?.crop && photo.healthReference && photo.label === 'sana', 'Se perdieron metadatos.');
    const savedBytes = new Uint8Array(await photo.image.arrayBuffer());
    const replacementBytes = new Uint8Array(await replacement.arrayBuffer());
    assert(savedBytes.length === replacementBytes.length && savedBytes.every((value, index) => value === replacementBytes[index]),
      'La copia no se guardó byte a byte.');
    assert(restored.size === replacement.size && (await readPhotos()).find(item => item.id === otherId)?.image.size === original.size,
      'Se cambió una foto distinta.');
    let missing = false;
    try { await restorePhotoImage(`${id}-missing`, replacement); } catch (error) {
      missing = error instanceof Error && error.message === 'La foto ya no está guardada.';
    }
    assert(missing, 'No se rechazó un registro inexistente.');
    const basicResult = { replacementPersisted: true, metadataPreserved: true, otherPhotoUnchanged: true, invalidCopyRejected: true };
    if (!legacyRace) return basicResult;
    // A concurrent review must keep the JPEG most recently restored in another tab.
    database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('savia-iot-history-v1', 2);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database!.transaction('photos', 'readwrite');
      transaction.objectStore('photos').put({ ...photo, image: original });
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    let notifyReading!: () => void;
    const reading = new Promise<void>(resolve => { notifyReading = resolve; });
    const paused = new Promise<void>(resolve => { resume = resolve; });
    let first = true;
    Blob.prototype.arrayBuffer = async function() {
      if (first) { first = false; notifyReading(); await paused; }
      return originalArrayBuffer.call(this);
    };
    const review = savePhotoLabel(id, 'sintomas-visibles');
    await reading;
    try { await restorePhotoImage(id, replacement); } finally { resume?.(); }
    await review;
    photo = (await readPhotos()).find(item => item.id === id);
    const concurrentBytes = new Uint8Array(await photo!.image.arrayBuffer());
    assert(photo?.label === 'sintomas-visibles' && concurrentBytes.length === replacementBytes.length &&
      concurrentBytes.every((value, index) => value === replacementBytes[index]), 'Una revisión concurrente deshizo la restauración.');
    return { ...basicResult, concurrentRestorePreserved: true };
  } finally {
    resume?.();
    Blob.prototype.arrayBuffer = originalArrayBuffer;
    database?.close();
    await deletePhoto(id);
    await deletePhoto(otherId);
  }
}
