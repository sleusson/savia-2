import assert from 'node:assert/strict';
import test from 'node:test';
import { AutomaticCaptureGate, visualMotionScore } from '../lib/automatic-capture.ts';

test('captures plant appearance once and rearms only after two absent observations', () => {
  const gate = new AutomaticCaptureGate();
  assert.equal(gate.observe(false, false, 0), null);
  assert.equal(gate.observe(true, false, 2000), 'planta');
  gate.recordCapture(true, 2000);
  assert.equal(gate.observe(true, false, 32000), null);
  assert.equal(gate.observe(false, false, 34000), null);
  assert.equal(gate.observe(true, false, 36000), null);
  gate.observe(false, false, 38000);
  gate.observe(false, false, 40000);
  assert.equal(gate.observe(true, false, 42000), 'planta');
});

test('enforces the same exact 30-second cooldown for motion and plant events', () => {
  const gate = new AutomaticCaptureGate();
  assert.equal(gate.observe(false, true, 0), 'movimiento');
  gate.recordCapture(false, 0);
  gate.resetScene();
  assert.equal(gate.observe(false, true, 29999), null);
  assert.equal(gate.observe(false, true, 30000), 'movimiento');
  gate.recordCapture(false, 30000);
  assert.equal(gate.observe(true, false, 31000), null);
  assert.equal(gate.observe(true, false, 59999), null);
  assert.equal(gate.observe(true, false, 60000), 'planta');
  assert.throws(() => gate.observe(true, true, NaN), /reloj/);
});

test('ignores uniform brightness changes but detects local visual movement', () => {
  const previous = new Uint8Array(100).fill(80);
  assert.equal(visualMotionScore(previous, previous), 0);
  assert.equal(visualMotionScore(previous, new Uint8Array(100).fill(100)), 0);
  const changed = previous.slice();
  changed.fill(180, 0, 10);
  assert.equal(visualMotionScore(previous, changed), 0.1);
  assert.throws(() => visualMotionScore(previous, new Uint8Array(99)), /compatibles/);
});

test('thermal captures take priority, occur once per episode and cannot bypass cooldown', () => {
  const gate = new AutomaticCaptureGate();
  const low = { id: 'low-1', condition: 'baja' as const };
  const high = { id: 'high-1', condition: 'alta' as const };
  assert.equal(gate.observe(true, true, 0, low), 'temperatura-baja');
  gate.recordCapture(true, 0, low);
  assert.equal(gate.observe(false, false, 30000, low), null);
  gate.resetScene();
  assert.equal(gate.observe(false, false, 31000, low), null);
  assert.equal(gate.observe(false, false, 32000, high), 'temperatura-alta');
  gate.recordCapture(false, 32000, high);
  assert.equal(gate.observe(false, false, 33000, { ...low, id: 'low-2' }), null);
  assert.equal(gate.observe(false, false, 62000), null);
  assert.equal(gate.observe(false, false, 63000, { ...low, id: 'low-3' }), 'temperatura-baja');
});

test('a failed save does not consume the thermal episode or the capture cooldown', () => {
  const gate = new AutomaticCaptureGate();
  const low = { id: 'not-saved', condition: 'baja' as const };
  assert.equal(gate.observe(false, false, 0, low), 'temperatura-baja');
  gate.resetScene();
  assert.equal(gate.observe(false, false, 1000, low), 'temperatura-baja');
  gate.recordCapture(false, 1000, low);
  assert.equal(gate.observe(false, false, 31000, low), null);
});
