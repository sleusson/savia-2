import assert from 'node:assert/strict';
import test from 'node:test';
import { assessPlantHealth, HEALTH_LABELS, HEALTH_SOURCE, HEALTH_REVISION, HealthPrototypesSchema, PlantHealthSchema } from '../lib/plant-health.ts';

const vector = (index: number) => Array.from({ length: 512 }, (_, position) => position === index ? 1 : 0);
const prototypes = HealthPrototypesSchema.parse({
  source: HEALTH_SOURCE, revision: HEALTH_REVISION, prototypeVersion: 1,
  prototypes: HEALTH_LABELS.map((label, index) => ({ label, embedding: vector(index) })),
});

test('selects each supported visual state from actual embedding similarity, without overwriting human labels', () => {
  for (let index = 0; index < 3; index++) {
    const result = assessPlantHealth(vector(index), prototypes, 12);
    assert.equal(result.status, HEALTH_LABELS[index]);
    assert.equal(result.candidates[0].label, HEALTH_LABELS[index]);
    assert.equal(result.candidates[0].similarity, 1);
  }
});

test('abstains for ambiguous, weak and out-of-scope image embeddings', () => {
  const ambiguous = vector(0);
  ambiguous[1] = 1;
  assert.equal(assessPlantHealth(ambiguous, prototypes, 12).status, 'incierto');
  assert.equal(assessPlantHealth(vector(4), prototypes, 12).status, 'incierto');
  assert.equal(assessPlantHealth(vector(3), prototypes, 12).status, 'incierto');
});

test('rejects malformed embeddings, missing categories and inconsistent saved assessments', () => {
  assert.throws(() => assessPlantHealth([1], prototypes, 12), /inválido/);
  assert.throws(() => assessPlantHealth(Array(512).fill(NaN), prototypes, 12), /inválido/);
  assert.throws(() => assessPlantHealth(Array(512).fill(0), prototypes, 12), /vacío/);
  assert.throws(() => HealthPrototypesSchema.parse({ ...prototypes, prototypes: Array(4).fill(prototypes.prototypes[0]) }));
  const uncertain = assessPlantHealth(vector(3), prototypes, 12);
  assert.throws(() => PlantHealthSchema.parse({ ...uncertain, status: 'aspecto-saludable' }), /inconsistente/);
});
