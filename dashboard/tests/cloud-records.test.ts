import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCloudResponse } from '../lib/cloud-records.ts';

test('parses only records for the requested simulated device', () => {
  const record = {
    deviceId: 'savia-v4-sensors',
    timestamp: 1791633600000,
    temperature: 24.5,
    humidity: 65,
    fan: false,
    mode: 'AUTO',
    simulation: true,
  } as const;
  assert.deepEqual(parseCloudResponse({ deviceId: record.deviceId, readings: [record] }, record.deviceId), [record]);
  assert.throws(() => parseCloudResponse({ deviceId: 'savia-v4-vision', readings: [record] }, record.deviceId));
  assert.throws(() => parseCloudResponse({ deviceId: record.deviceId, readings: [{ ...record, timestamp: -1 }] }, record.deviceId));
});

test('accepts absent vision predictions and rejects readings from another device', () => {
  const vision = {
    deviceId: 'savia-v4-vision',
    timestamp: 1791633600000,
    classification: null,
    confidence: null,
    modelStatus: 'NOT_DEPLOYED',
    simulation: true,
  } as const;
  assert.deepEqual(parseCloudResponse({ deviceId: vision.deviceId, readings: [vision] }, vision.deviceId), [vision]);
  assert.throws(() => parseCloudResponse({
    deviceId: 'savia-v4-sensors', readings: [vision],
  }, 'savia-v4-sensors'));
});
