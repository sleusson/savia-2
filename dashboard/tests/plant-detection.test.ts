import assert from 'node:assert/strict';
import test from 'node:test';
import { requireDetectedPlant, selectPlantDetections, selectPlantCrop, PlantCropSchema, PLANT_DETECTOR_SOURCE, PLANT_DETECTOR_REVISION, type PlantDetection } from '../lib/plant-detection.ts';

test('selects only COCO potted plants at the threshold and preserves normalized boxes', () => {
  const classes = new Float32Array(100), scores = new Float32Array(100), boxes = new Float32Array(400);
  classes.set([1, 64, 64, 64]);
  scores.set([0.9, 0.5, 0.49, 0.8]);
  boxes.set([0, 0, 1, 1, -0.01, 0.2, 0.8, 1.01, 0, 0, 1, 1, 0.1, 0.1, 0.9, 0.9]);
  const result = selectPlantDetections(boxes, classes, scores, 4, 12);
  assert.equal(result.plants.length, 2);
  assert.equal(result.plants[1].score, 0.5);
  assert.equal(result.plants[1].box[0], 0);
  assert.equal(result.plants[1].box[3], 1);
  assert.ok(result.plants[0].score > result.plants[1].score);
});

test('crops the highest-score plant using top/left/bottom/right coordinates, including boundary pixels', () => {
  const detection: PlantDetection = {
    source: PLANT_DETECTOR_SOURCE, revision: PLANT_DETECTOR_REVISION, inferenceMs: 10,
    plants: [{ score: 0.6, box: [0, 0, 1, 1] }, { score: 0.9, box: [0.1, 0.2, 0.8, 0.7] }],
  };
  const crop = selectPlantCrop(detection, 1000, 500);
  assert.deepEqual([crop.x, crop.y, crop.width, crop.height], [200, 50, 500, 350]);
  assert.equal(crop.score, 0.9);
  assert.deepEqual(crop.box, detection.plants[1].box);
  const edge = selectPlantCrop({ ...detection, plants: [{ score: 0.9, box: [0.99, 0.99, 1, 1] }] }, 13, 7);
  assert.deepEqual([edge.x, edge.y, edge.width, edge.height], [12, 6, 1, 1]);
});

test('rejects missing plants, invalid image sizes and crop metadata inconsistent with the detector box', () => {
  const detection: PlantDetection = {
    source: PLANT_DETECTOR_SOURCE, revision: PLANT_DETECTOR_REVISION, inferenceMs: 10,
    plants: [{ score: 0.9, box: [0.1, 0.2, 0.8, 0.7] }],
  };
  assert.throws(() => selectPlantCrop({ ...detection, plants: [] }, 100, 50), /No se genera Grad-CAM/);
  assert.throws(() => selectPlantCrop(detection, 0, 50));
  assert.throws(() => selectPlantCrop(detection, NaN, 50));
  const crop = selectPlantCrop(detection, 100, 50);
  assert.throws(() => PlantCropSchema.parse({ ...crop, x: crop.x + 1 }), /recorte/);
});

test('accepts a genuine empty detection but rejects broken detector outputs', () => {
  const classes = new Float32Array(100), scores = new Float32Array(100), boxes = new Float32Array(400);
  assert.deepEqual(selectPlantDetections(boxes, classes, scores, 0, 10).plants, []);
  assert.throws(() => selectPlantDetections(boxes, classes, scores, 101, 10), /válida/);
  scores[0] = NaN;
  assert.throws(() => selectPlantDetections(boxes, classes, scores, 0, 10), /válida/);
  scores[0] = 0.9;
  classes[0] = 64;
  assert.throws(() => selectPlantDetections(boxes, classes, scores, 1, 10));
});

test('the shared photo-save guard rejects absent plants and accepts a real detector selection', () => {
  const classes = new Float32Array(100), scores = new Float32Array(100), boxes = new Float32Array(400);
  assert.throws(() => requireDetectedPlant(selectPlantDetections(boxes, classes, scores, 0, 10)), /No se detectó.*No se guardó/);
  classes[0] = 64;
  scores[0] = 0.8;
  boxes.set([0.1, 0.1, 0.9, 0.9]);
  assert.doesNotThrow(() => requireDetectedPlant(selectPlantDetections(boxes, classes, scores, 1, 10)));
});
