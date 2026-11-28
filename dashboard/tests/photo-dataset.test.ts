import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createPhotoDatasetArchive, type PhotoRecord } from '../lib/photo-dataset.ts';
import { rankVisionLogits, VISION_LABELS } from '../lib/vision-result.ts';
import { assessPlantHealth, HEALTH_LABELS, HEALTH_SOURCE, HEALTH_REVISION, HealthPrototypesSchema } from '../lib/plant-health.ts';
import { selectPlantCrop, PLANT_DETECTOR_SOURCE, PLANT_DETECTOR_REVISION, type PlantDetection } from '../lib/plant-detection.ts';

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

test('requires at least one photo for export', async () => {
  await assert.rejects(createPhotoDatasetArchive([]), /No hay fotos para exportar/);
});

test('exports model inference separately from the human training label', async () => {
  const vision = rankVisionLogits(VISION_LABELS.map((_, index) => index === 5 ? 10 : 0), 30, new Float32Array(15 * 49).fill(1));
  const plantDetection: PlantDetection = {
    source: PLANT_DETECTOR_SOURCE, revision: PLANT_DETECTOR_REVISION, inferenceMs: 10,
    plants: [{ score: 0.9, box: [0.1, 0.2, 0.8, 0.7] }],
  };
  vision.crop = selectPlantCrop(plantDetection, 1000, 500);
  const photo: PhotoRecord = {
    id: 'capture-inferred', label: 'sana', capturedAt: reading.ts,
    image: new Blob(['fixture'], { type: 'image/jpeg' }), reading, vision, plantDetection,
  };
  const files = unzipSync(await createPhotoDatasetArchive([photo]));
  const manifest = strFromU8(files['manifest.csv']);
  assert.match(manifest, /"sana"/);
  assert.match(manifest, /"Tomato_Bacterial_spot"/);
  assert.ok(manifest.includes(vision.source));
  assert.ok(manifest.includes(new Date(vision.analyzedAt).toISOString()));
  assert.ok(manifest.includes(`"${JSON.stringify(vision.predictions).replaceAll('"', '""')}"`));
  assert.ok(manifest.includes(`"${JSON.stringify(vision.heatmap).replaceAll('"', '""')}"`));
  assert.match(manifest, /recorte_planta_json/);
  assert.ok(manifest.includes(`"${JSON.stringify(vision.crop).replaceAll('"', '""')}"`));
  assert.ok(manifest.includes(`"${JSON.stringify(plantDetection).replaceAll('"', '""')}"`));
  assert.equal(photo.label, 'sana');
});

test('exports unreviewed automatic captures without inventing a human label', async () => {
  const photo: PhotoRecord = {
    id: 'automatic', label: 'sin-revisar', capturedAt: reading.ts,
    image: new Blob(['fixture'], { type: 'image/jpeg' }), reading,
    capture: { trigger: 'movimiento', motionScore: 0.15, detector: {
      source: 'onnx/models', revision: 'c5cae0f1942c8d7727372c7b1f6b485aa39e4421', inferenceMs: 15, plants: [],
    } },
  };
  const files = unzipSync(await createPhotoDatasetArchive([photo]));
  assert.ok(Object.keys(files).some(path => path.startsWith('sin-revisar/') && path.endsWith('.jpg')));
  const manifest = strFromU8(files['manifest.csv']);
  assert.match(manifest, /"sin-revisar"/);
  assert.match(manifest, /"movimiento","0.15"/);
  assert.ok(manifest.includes(`"${JSON.stringify(photo.capture?.detector).replaceAll('"', '""')}"`));
  assert.doesNotMatch(manifest, /"sana"/);
});

test('exports the extreme sensor snapshot and thermal event associated with a photo', async () => {
  const eventId = 'abcdef01:4:temperature';
  const photo: PhotoRecord = {
    id: 'thermal', label: 'sin-revisar', capturedAt: reading.ts,
    image: new Blob(['fixture'], { type: 'image/jpeg' }), reading: { ...reading, temperature: 19 },
    capture: { trigger: 'temperatura-baja', motionScore: 0, temperatureEventId: eventId, detector: {
      source: 'onnx/models', revision: 'c5cae0f1942c8d7727372c7b1f6b485aa39e4421', inferenceMs: 15, plants: [],
    } },
  };
  const manifest = strFromU8(unzipSync(await createPhotoDatasetArchive([photo]))['manifest.csv']);
  assert.match(manifest, /"19","65"/);
  assert.match(manifest, /"temperatura-baja"/);
  assert.ok(manifest.includes(`"${eventId}"`));
});

test('exports the humidity snapshot and both event IDs for simultaneous alerts', async () => {
  const photo: PhotoRecord = {
    id: 'humidity', label: 'sin-revisar', capturedAt: reading.ts,
    image: new Blob(['fixture'], { type: 'image/jpeg' }), reading: { ...reading, temperature: 19, humidity: 90 },
    capture: { trigger: 'humedad-alta', motionScore: 0, humidityEventId: 'abcdef01:4:humidity', temperatureEventId: 'abcdef01:4:temperature', detector: {
      source: 'onnx/models', revision: 'c5cae0f1942c8d7727372c7b1f6b485aa39e4421', inferenceMs: 15,
      plants: [{ score: 0.8, box: [0.1, 0.1, 0.9, 0.9] }],
    } },
  };
  const manifest = strFromU8(unzipSync(await createPhotoDatasetArchive([photo]))['manifest.csv']);
  assert.match(manifest, /evento_humedad/);
  assert.match(manifest, /"19","90"/);
  assert.match(manifest, /"humedad-alta"/);
  assert.match(manifest, /"abcdef01:4:temperature","abcdef01:4:humidity"/);
});

test('exports the general visual assessment independently from Swin and the human label', async () => {
  const prototypes = HealthPrototypesSchema.parse({
    source: HEALTH_SOURCE, revision: HEALTH_REVISION, prototypeVersion: 1,
    prototypes: HEALTH_LABELS.map((label, index) => ({ label, embedding: Array.from({ length: 512 }, (_, i) => i === index ? 1 : 0) })),
  });
  const health = assessPlantHealth(prototypes.prototypes[2].embedding, prototypes, 10);
  const photo: PhotoRecord = {
    id: 'general-health', label: 'sana', capturedAt: reading.ts,
    image: new Blob(['fixture'], { type: 'image/jpeg' }), reading, health,
    vision: rankVisionLogits(VISION_LABELS.map((_, index) => index === 14 ? 10 : 0), 20),
    healthReference: { label: 'posible-enfermedad', reviewedAt: reading.ts, method: 'revision-visual-manual' },
  };
  const files = unzipSync(await createPhotoDatasetArchive([photo]));
  const manifest = strFromU8(files['manifest.csv']);
  assert.match(manifest, /estado_visual_general,evaluacion_visual_json/);
  assert.match(manifest, /"deterioro-visible"/);
  assert.ok(manifest.includes(`"${JSON.stringify(health).replaceAll('"', '""')}"`));
  assert.match(manifest, /"Tomato_healthy"/);
  assert.match(manifest, /referencia_visual,referencia_visual_json/);
  assert.ok(manifest.includes(`"${JSON.stringify(photo.healthReference).replaceAll('"', '""')}"`));
  const report = JSON.parse(strFromU8(files['evaluacion-modelo.json']));
  assert.equal(report.sampleCount, 1);
  assert.equal(report.accuracy, 0);
  assert.equal(report.confusion['posible-enfermedad']['deterioro-visible'], 1);
  assert.equal(photo.label, 'sana');
});
