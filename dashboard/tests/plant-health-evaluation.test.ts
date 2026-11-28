import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluatePlantHealth, HealthReferenceSchema, type HealthReference } from '../lib/plant-health-evaluation.ts';
import { assessPlantHealth, HEALTH_LABELS, HEALTH_SOURCE, HEALTH_REVISION, HealthPrototypesSchema } from '../lib/plant-health.ts';
import type { PhotoRecord } from '../lib/photo-dataset.ts';

const prototypes = HealthPrototypesSchema.parse({
  source: HEALTH_SOURCE, revision: HEALTH_REVISION, prototypeVersion: 1,
  prototypes: HEALTH_LABELS.map((label, index) => ({ label, embedding: Array.from({ length: 512 }, (_, i) => i === index ? 1 : 0) })),
});
function photo(reference: HealthReference['label'] | undefined, prediction?: number, inferenceMs = 10): PhotoRecord {
  return {
    id: 'fixture', label: 'sana', capturedAt: 1000, image: new Blob(['fixture']), reading: null,
    ...(reference ? { healthReference: { label: reference, reviewedAt: 1000, method: 'revision-visual-manual' } } : {}),
    ...(prediction === undefined ? {} : { health: assessPlantHealth(
      Array.from({ length: 512 }, (_, i) => i === prediction ? 1 : 0), prototypes, inferenceMs,
    ) }),
  };
}

test('computes exact confusion counts, per-class metrics and abstention-aware accuracy from independent references', () => {
  const report = evaluatePlantHealth([
    photo('aspecto-saludable', 0, 10), photo('aspecto-saludable', 1, 20),
    photo('posible-enfermedad', 1, 30), photo('posible-enfermedad', 3, 40),
    photo('deterioro-visible', 2, 50), photo('deterioro-visible', 0, 60),
    photo(undefined, 0), photo('no-concluyente', 0), photo('aspecto-saludable'),
  ]);
  assert.deepEqual(report.confusion, {
    'aspecto-saludable': { 'aspecto-saludable': 1, 'posible-enfermedad': 1, 'deterioro-visible': 0, incierto: 0 },
    'posible-enfermedad': { 'aspecto-saludable': 0, 'posible-enfermedad': 1, 'deterioro-visible': 0, incierto: 1 },
    'deterioro-visible': { 'aspecto-saludable': 1, 'posible-enfermedad': 0, 'deterioro-visible': 1, incierto: 0 },
  });
  assert.equal(report.totalPhotos, 9);
  assert.equal(report.sampleCount, 6);
  assert.deepEqual(report.excluded, { unreviewed: 1, inconclusive: 1, withoutPrediction: 1 });
  assert.equal(report.accuracy, 0.5);
  assert.equal(report.coverage, 5 / 6);
  assert.equal(report.selectiveAccuracy, 3 / 5);
  assert.equal(report.balancedAccuracy, 0.5);
  assert.ok(Math.abs(report.macroF1! - 5 / 9) < 1e-12);
  assert.ok(Math.abs(report.weightedF1! - 5 / 9) < 1e-12);
  assert.equal(report.meanInferenceMs, 35);
  assert.equal(report.uncertainCount, 1);
  assert.deepEqual(report.perClass.map(row => [row.support, row.precision, row.recall, row.f1]), [
    [2, 0.5, 0.5, 0.5], [2, 0.5, 0.5, 0.5], [2, 1, 0.5, 2 / 3],
  ]);
});

test('does not invent reference labels or zero-valued metrics for empty evaluation data', () => {
  const empty = evaluatePlantHealth([photo(undefined, 0)]);
  assert.equal(empty.sampleCount, 0);
  assert.equal(empty.accuracy, null);
  assert.equal(empty.coverage, null);
  assert.equal(empty.macroF1, null);
  assert.equal(empty.meanInferenceMs, null);
  assert.ok(empty.perClass.every(row => row.recall === null && row.precision === null && row.f1 === null));
  const abstained = evaluatePlantHealth([photo('posible-enfermedad', 3)]);
  assert.equal(abstained.accuracy, 0);
  assert.equal(abstained.coverage, 0);
  assert.equal(abstained.selectiveAccuracy, null);
  assert.equal(abstained.macroF1, 0);
  assert.equal(abstained.perClass[1].precision, null);
  assert.equal(abstained.perClass[1].recall, 0);
  assert.equal(abstained.perClass[1].f1, 0);
  const partial = evaluatePlantHealth([photo('aspecto-saludable', 0)]);
  assert.equal(partial.representedClasses, 1);
  assert.equal(partial.macroF1, 1);
});

test('rejects invalid manual references and inconsistent model results rather than publishing misleading metrics', () => {
  assert.throws(() => HealthReferenceSchema.parse({ label: 'sana', reviewedAt: 1000, method: 'revision-visual-manual' }));
  assert.throws(() => HealthReferenceSchema.parse({ label: 'aspecto-saludable', reviewedAt: NaN, method: 'revision-visual-manual' }));
  const invalid = photo('aspecto-saludable', 0);
  invalid.health!.status = 'posible-enfermedad';
  assert.throws(() => evaluatePlantHealth([invalid]), /inconsistente/);
});
