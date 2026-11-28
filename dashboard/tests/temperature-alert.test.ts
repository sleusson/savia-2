import assert from 'node:assert/strict';
import test from 'node:test';
import { TemperatureAlertMonitor, HumidityAlertMonitor, isRecentTemperatureReading, isRecentHumidityReading, temperatureBand, humidityBand } from '../lib/temperature-alert.ts';
import type { Reading } from '../lib/protocol.ts';

const reading: Reading = {
  v: 2, boot: 'abcdef01', seq: 1, up: 1000, ts: 100000,
  temperature: 24, humidity: 65, mode: 'AUTO', fan: false, alarm: 'NORMAL', reason: 'lectura',
};

test('temperature alarms use strict <20 and >60 limits, not fan-control thresholds', () => {
  assert.equal(temperatureBand(19.9), 'baja');
  assert.equal(temperatureBand(20), null);
  assert.equal(temperatureBand(30), null);
  assert.equal(temperatureBand(60), null);
  assert.equal(temperatureBand(60.1), 'alta');
  assert.equal(temperatureBand(null), null);
  assert.throws(() => temperatureBand(NaN), /válida/);
});

test('deduplicates thermal episodes and rejects duplicate or out-of-order samples', () => {
  const monitor = new TemperatureAlertMonitor();
  assert.equal(monitor.observe(reading).changed, false);
  const first = monitor.observe({ ...reading, seq: 2, temperature: 19 });
  assert.equal(first.changed, true);
  assert.equal(first.alert?.condition, 'baja');
  const repeated = monitor.observe({ ...reading, seq: 3, temperature: 18 });
  assert.equal(repeated.changed, false);
  assert.equal(repeated.alert?.id, first.alert?.id);
  assert.equal(monitor.observe({ ...reading, seq: 2, temperature: 65 }).alert?.condition, 'baja');
  assert.equal(monitor.observe({ ...reading, seq: 4, temperature: null }).alert, null);
  assert.equal(monitor.observe({ ...reading, seq: 5, temperature: 19 }).alert?.id, first.alert?.id);
  const high = monitor.observe({ ...reading, seq: 6, temperature: 61 });
  assert.equal(high.changed, true);
  assert.notEqual(high.alert?.id, first.alert?.id);
  assert.deepEqual(monitor.observe({ ...reading, seq: 7, temperature: 60 }), { alert: null, changed: true });
  assert.equal(monitor.observe({ ...reading, seq: 8, temperature: 20 }).changed, false);
  assert.notEqual(monitor.observe({ ...reading, seq: 9, temperature: 19 }).alert?.id, first.alert?.id);
});

test('does not act on stale, future or absent temperature readings', () => {
  assert.equal(isRecentTemperatureReading(reading, 115999), true);
  assert.equal(isRecentTemperatureReading(reading, 116000), false);
  assert.equal(isRecentTemperatureReading(reading, 99999), false);
  assert.equal(isRecentTemperatureReading({ ...reading, temperature: null }, 100001), false);
  assert.equal(isRecentTemperatureReading({ ...reading, ts: 0 }, 100001), false);
});

test('humidity alarms use strict firmware limits and require a fresh humidity reading', () => {
  assert.equal(humidityBand(49.9), 'baja');
  assert.equal(humidityBand(50), null);
  assert.equal(humidityBand(85), null);
  assert.equal(humidityBand(85.1), 'alta');
  assert.equal(humidityBand(null), null);
  assert.throws(() => humidityBand(NaN), /válida/);
  assert.equal(isRecentHumidityReading(reading, 115999), true);
  assert.equal(isRecentHumidityReading(reading, 116000), false);
  assert.equal(isRecentHumidityReading(reading, 99999), false);
  assert.equal(isRecentHumidityReading({ ...reading, humidity: null }, 100001), false);
});

test('humidity episodes stay independent from temperature and rearm after recovery', () => {
  const monitor = new HumidityAlertMonitor();
  const first = monitor.observe({ ...reading, humidity: 45 });
  assert.equal(first.changed, true);
  assert.equal(first.alert?.condition, 'baja');
  assert.equal(first.alert?.id, 'abcdef01:1:humidity');
  assert.equal(monitor.observe({ ...reading, seq: 2, humidity: 40, temperature: 61 }).alert?.id, first.alert?.id);
  assert.equal(monitor.observe({ ...reading, seq: 1, humidity: 90 }).alert?.condition, 'baja');
  assert.equal(monitor.observe({ ...reading, seq: 3, humidity: null }).alert, null);
  assert.equal(monitor.observe({ ...reading, seq: 4, humidity: 45 }).alert?.id, first.alert?.id);
  assert.deepEqual(monitor.observe({ ...reading, seq: 5, humidity: 50 }), { alert: null, changed: true });
  assert.notEqual(monitor.observe({ ...reading, seq: 6, humidity: 45 }).alert?.id, first.alert?.id);
  assert.equal(monitor.observe({ ...reading, seq: 7, humidity: 90 }).alert?.condition, 'alta');
});
