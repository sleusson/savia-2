import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createPhotoDatasetArchive, type PhotoRecord } from '../lib/photo-dataset.ts';

const reading = {
  v: 2 as const, boot: 'abcdef01', seq: 4, up: 8000, ts: 1791870000000,
  temperature: 24, humidity: 65, mode: 'AUTO' as const, fan: false,
  alarm: 'NORMAL' as const, reason: 'lectura', simulation: true, mpuAvailable: true,
  acceleration: { x: 0, y: 0, z: 9.81 }, gyroscope: { x: 0.1, y: 0, z: -0.1 },
};

test('exports original JPEG bytes and the matching labeled sensor snapshot', async () => {
  const image = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' });
  const photo: PhotoRecord = {
    id: 'capture-1', label: 'sana', capturedAt: reading.ts, image, reading,
  };
  const files = unzipSync(await createPhotoDatasetArchive([photo]));
  const imagePath = Object.keys(files).find(path => path.endsWith('.jpg'));
  assert.ok(imagePath);
  assert.deepEqual([...files[imagePath]], [0xff, 0xd8, 0xff, 0xd9]);
  const manifest = strFromU8(files['manifest.csv']);
  assert.match(manifest, /etiqueta/);
  assert.match(manifest, /sana/);
  assert.match(manifest, /abcdef01/);
  assert.match(manifest, /secuencia_sensor/);
  assert.match(manifest, /24/);
  assert.match(manifest, /9\.81/);
});

test('requires at least one labeled photo for export', async () => {
  await assert.rejects(createPhotoDatasetArchive([]), /No hay fotos etiquetadas/);
});
