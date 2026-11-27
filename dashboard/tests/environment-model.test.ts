import assert from 'node:assert/strict';
import test from 'node:test';
import { inferEnvironment, trainEnvironmentModel } from '../lib/environment-model.ts';
import type { Reading } from '../lib/protocol.ts';

const now = 1795820000000;
const samples: Reading[] = Array.from({ length: 61 }, (_, index) => ({
  v: 2, boot: 'abcdef01', seq: index + 1, up: index * 5000, ts: now - (60 - index) * 5000,
  temperature: 24, humidity: 65, mode: 'AUTO', fan: false, alarm: 'NORMAL', reason: 'lectura',
}));

test('learns a constant valid baseline without a singular covariance and flags an independent outlier', () => {
  const model = trainEnvironmentModel(samples, now);
  assert.equal(inferEnvironment(model, { ...samples[0], temperature: 24.1, humidity: 65.1 }).anomalous, false);
  assert.equal(inferEnvironment(model, { ...samples[0], temperature: 35, humidity: 20 }).anomalous, true);
  assert.throws(() => inferEnvironment(model, { ...samples[0], temperature: null }), /no tiene temperatura/);
});

test('does not train on insufficient, duplicate or too-short samples', () => {
  assert.throws(() => trainEnvironmentModel(samples.slice(0, 59), now), /al menos 60/);
  assert.throws(() => trainEnvironmentModel(Array(61).fill(samples[0]), now), /al menos 60/);
  assert.throws(() => trainEnvironmentModel(samples.map((sample, index) => ({ ...sample, ts: now + index })), now), /cinco minutos/);
});
