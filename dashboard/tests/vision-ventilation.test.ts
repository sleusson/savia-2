import assert from 'node:assert/strict';
import test from 'node:test';
import { visionVentilationDecision } from '../lib/vision-ventilation.ts';
import { rankVisionLogits, type VisionResult } from '../lib/vision-result.ts';
import type { Reading } from '../lib/protocol.ts';
import { assessPlantHealth, HEALTH_LABELS, HEALTH_SOURCE, HEALTH_REVISION, HealthPrototypesSchema } from '../lib/plant-health.ts';

const reading: Reading = {
  v: 2, boot: 'abcdef01', seq: 1, up: 5000, ts: 1795820000000,
  temperature: 24, humidity: 65, mode: 'AUTO', fan: false, alarm: 'NORMAL',
  reason: 'lectura', simulation: true,
};
const connection = { connected: true, lastLive: 1795820000000, now: 1795820000000, pending: false };
const vision = rankVisionLogits(Array.from({ length: 15 }, (_, index) => index === 5 ? 10 : 0), 30);

test('only high-score unhealthy tomato predictions request ventilation; healthy leaves never switch it off', () => {
  assert.equal(visionVentilationDecision(vision, reading, connection).action, 'on');
  const result = (label: VisionResult['predictions'][0]['label'], score: number) => ({
    ...vision, predictions: [{ label, score }, ...vision.predictions.slice(1)],
  });
  assert.equal(visionVentilationDecision(result('Tomato_healthy', 0.99), { ...reading, fan: true }, connection).action, 'none');
  assert.equal(visionVentilationDecision(result('Potato___Early_blight', 0.99), reading, connection).action, 'none');
  assert.equal(visionVentilationDecision(result('Tomato_Bacterial_spot', 0.6999), reading, connection).action, 'none');
  assert.equal(visionVentilationDecision(result('Tomato_Bacterial_spot', 0.7), reading, connection).action, 'on');
});

test('vision orders require fresh explicit simulated telemetry, valid sensors and no competing order', () => {
  for (const data of [null, { ...reading, simulation: false }, { ...reading, simulation: undefined }, { ...reading, temperature: null }]) {
    assert.equal(visionVentilationDecision(vision, data, connection).action, 'blocked');
  }
  for (const state of [
    { ...connection, connected: false }, { ...connection, lastLive: 0 },
    { ...connection, now: connection.lastLive + 16000 }, { ...connection, now: connection.lastLive - 1 },
    { ...connection, pending: true },
  ]) assert.equal(visionVentilationDecision(vision, reading, state).action, 'blocked');
  assert.equal(visionVentilationDecision(vision, { ...reading, fan: true }, connection).action, 'none');
});

test('general healthy or uncertain assessments veto vision orders but cannot bypass specialist simulation guards', () => {
  const prototypes = HealthPrototypesSchema.parse({
    source: HEALTH_SOURCE, revision: HEALTH_REVISION, prototypeVersion: 1,
    prototypes: HEALTH_LABELS.map((label, index) => ({ label, embedding: Array.from({ length: 512 }, (_, i) => i === index ? 1 : 0) })),
  });
  const assessment = (index: number) => assessPlantHealth(Array.from({ length: 512 }, (_, i) => i === index ? 1 : 0), prototypes, 10);
  assert.equal(visionVentilationDecision(vision, reading, connection, assessment(0)).action, 'none');
  assert.equal(visionVentilationDecision(vision, reading, connection, assessment(4)).action, 'none');
  assert.equal(visionVentilationDecision(vision, reading, connection, assessment(1)).action, 'on');
  assert.equal(visionVentilationDecision(vision, { ...reading, simulation: false }, connection, assessment(2)).action, 'blocked');
});
