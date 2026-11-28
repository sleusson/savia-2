import { deletePhoto, readPhotos, savePhoto, savePhotoHealth, savePhotoHealthReference, savePhotoLabel, savePhotoPrediction } from '../lib/browser-records';
import { assessPlantHealth, HEALTH_LABELS, HEALTH_REVISION, HEALTH_SOURCE } from '../lib/plant-health';
import { rankVisionLogits, VISION_LABELS } from '../lib/vision-result';

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export async function verifyPhotoStorage() {
  const id = `blob-storage-regression-${crypto.randomUUID()}`;
  const bytes = new Uint8Array([255, 216, 255, 224, 0, 16, 255, 217]);
  const image = new Blob([bytes], { type: 'image/jpeg' });
  const originalGet = IDBObjectStore.prototype.get;
  const originalPut = IDBObjectStore.prototype.put;
  const originalArrayBuffer = Blob.prototype.arrayBuffer;
  const storedBlobs = new WeakSet<Blob>();
  let rejectedBlobWrites = 0;
  let synchronousFailure = false;

  try {
    await savePhoto({ id, image, capturedAt: Date.now(), label: 'sin-revisar', reading: null });
    IDBObjectStore.prototype.get = function(query) {
      const request = originalGet.call(this, query);
      request.addEventListener('success', () => {
        if (request.result?.image instanceof Blob) storedBlobs.add(request.result.image);
      });
      return request;
    };
    IDBObjectStore.prototype.put = function(value: unknown, key?: IDBValidKey) {
      if (value && typeof value === 'object' && 'id' in value && value.id === id) {
        if (synchronousFailure) throw new DOMException('Storage write rejected', 'DataCloneError');
        // Simulate the browser rejecting a previously stored Blob backing reference.
        if ('image' in value && value.image instanceof Blob && storedBlobs.has(value.image)) {
          rejectedBlobWrites++;
          const transaction = this.transaction;
          Object.defineProperty(transaction, 'error', {
            value: new DOMException('Error preparing Blob/File data to be stored in object store', 'UnknownError'),
          });
          const request = originalGet.call(this, id);
          request.addEventListener('success', () => transaction.abort());
          return request;
        }
      }
      return originalPut.call(this, value, key);
    };
    const health = assessPlantHealth(
      Array.from({ length: 512 }, (_, index) => index === 0 ? 1 : 0),
      {
        source: HEALTH_SOURCE, revision: HEALTH_REVISION, prototypeVersion: 1,
        prototypes: HEALTH_LABELS.map((label, index) => ({
          label, embedding: Array.from({ length: 512 }, (_, component) => component === index ? 1 : 0),
        })),
      }, 10,
    );
    await savePhotoHealth(id, health);
    const vision = rankVisionLogits(VISION_LABELS.map((_, index) => index === 5 ? 10 : 0), 10);
    await Promise.all([
      savePhotoPrediction(id, vision),
      savePhotoLabel(id, 'sana'),
      savePhotoHealthReference(id, { label: 'aspecto-saludable', reviewedAt: Date.now(), method: 'revision-visual-manual' }),
    ]);
    let photo = (await readPhotos()).find(item => item.id === id);
    check(photo?.health?.status === health.status && photo.vision && photo.healthReference && photo.label === 'sana',
      'Concurrent updates lost prediction, reference or human label.');
    const persistedBytes = new Uint8Array(await photo.image.arrayBuffer());
    check(photo.image.type === 'image/jpeg' && persistedBytes.length === bytes.length &&
      persistedBytes.every((value, index) => value === bytes[index]), 'Original JPEG bytes changed.');
    check(rejectedBlobWrites === 0, 'An update reused an IndexedDB Blob reference.');

    synchronousFailure = true;
    let writeError: unknown;
    try { await savePhotoLabel(id, 'sintomas-visibles'); }
    catch (error) { writeError = error; }
    check(writeError instanceof DOMException && writeError.name === 'DataCloneError', 'Synchronous write error was lost.');
    synchronousFailure = false;
    photo = (await readPhotos()).find(item => item.id === id);
    check(photo?.label === 'sana', 'Failed write changed the human label.');

    let removed = false;
    Blob.prototype.arrayBuffer = async function() {
      if (!removed) { removed = true; await deletePhoto(id); }
      return originalArrayBuffer.call(this);
    };
    let deletionError: unknown;
    try { await savePhotoLabel(id, 'sintomas-visibles'); }
    catch (error) { deletionError = error; }
    check(deletionError instanceof Error && deletionError.message === 'La foto ya no está guardada.',
      'Deleting a photo while preparing bytes did not reject the update.');
    check(!(await readPhotos()).some(item => item.id === id), 'A concurrent update resurrected a deleted photo.');
    return { freshBlobWrites: true, concurrentMetadataPreserved: true, jpegUnchanged: true,
      synchronousErrorsPreserved: true, deletedPhotoNotResurrected: true };
  } finally {
    IDBObjectStore.prototype.get = originalGet;
    IDBObjectStore.prototype.put = originalPut;
    Blob.prototype.arrayBuffer = originalArrayBuffer;
    await deletePhoto(id);
  }
}
