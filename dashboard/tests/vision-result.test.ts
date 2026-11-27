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
