import assert from 'node:assert/strict';
import test from 'node:test';
import { rankVisionLogits, VISION_LABELS } from '../lib/vision-result.ts';

test('ranks all pretrained classes using a numerically stable softmax, without forcing tomato labels', () => {
  const logits = VISION_LABELS.map((_, index) => index === 0 ? 1004 : 1000);
  const result = rankVisionLogits(logits, 20);
  assert.equal(result.predictions.length, 3);
  assert.equal(result.predictions[0].label, 'Pepper__bell___Bacterial_spot');
  assert.ok(result.predictions[0].score > 0.7 && result.predictions[0].score < 1);
  assert.equal(result.inferenceMs, 20);
});

test('rejects wrong output dimensions and nonfinite model predictions', () => {
  assert.throws(() => rankVisionLogits([1, 2], 0), /inválidos/);
  assert.throws(() => rankVisionLogits(VISION_LABELS.map(() => NaN), 0), /inválidos/);
});

test('selects and normalizes the Grad-CAM for the actual top class, preserving uninformative zero maps', () => {
  const logits = Array.from({ length: 15 }, (_, index) => index === 5 ? 10 : 0);
  const maps = new Float32Array(15 * 49);
  for (let index = 0; index < 49; index++) maps[5 * 49 + index] = index + 1;
  const result = rankVisionLogits(logits, 20, maps);
  assert.equal(result.heatmap?.classLabel, result.predictions[0].label);
  assert.equal(result.heatmap?.values[48], 1);
  assert.equal(result.heatmap?.values[0], 1 / 49);
  assert.deepEqual(rankVisionLogits(logits, 20, new Float32Array(15 * 49)).heatmap?.values, Array(49).fill(0));
  assert.throws(() => rankVisionLogits(logits, 20, [1]), /Grad-CAM inválido/);
  maps[0] = NaN;
  assert.throws(() => rankVisionLogits(logits, 20, maps), /Grad-CAM inválido/);
});
