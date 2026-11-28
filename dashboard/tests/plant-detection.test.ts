import assert from 'node:assert/strict';
import test from 'node:test';
import { requireDetectedPlant, selectPlantDetections } from '../lib/plant-detection.ts';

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
