import type { TemperatureAlert } from './temperature-alert';

export const AUTO_CAPTURE_INTERVAL_MS = 30000;
export const MOTION_THRESHOLD = 0.08;
export const CAPTURE_TRIGGERS = ['planta', 'movimiento', 'temperatura-baja', 'temperatura-alta'] as const;
export type CaptureTrigger = typeof CAPTURE_TRIGGERS[number];

export function visualMotionScore(previous: Uint8Array, current: Uint8Array) {
  if (!previous.length || previous.length !== current.length) throw new Error('Los fotogramas de movimiento no son compatibles.');
  let brightnessShift = 0;
  for (let index = 0; index < current.length; index++) brightnessShift += current[index] - previous[index];
  brightnessShift /= current.length;
  let changed = 0;
  for (let index = 0; index < current.length; index++) {
    if (Math.abs(current[index] - previous[index] - brightnessShift) >= 24) changed++;
  }
  return changed / current.length;
}

export class AutomaticCaptureGate {
  private lastCapture = -Infinity;
  private plantCaptured = false;
  private absentFrames = 0;
  private temperatureCapturedId: string | null = null;

  resetScene() {
    this.plantCaptured = false;
    this.absentFrames = 0;
  }

  observe(plantPresent: boolean, motion: boolean, now: number, temperature: Pick<TemperatureAlert, 'id' | 'condition'> | null = null): CaptureTrigger | null {
    if (!Number.isFinite(now) || now < 0) throw new Error('El reloj de captura no es válido.');
    if (plantPresent) this.absentFrames = 0;
    else if (++this.absentFrames >= 2) this.plantCaptured = false;
    if (now - this.lastCapture < AUTO_CAPTURE_INTERVAL_MS) return null;
    const trigger = temperature && temperature.id !== this.temperatureCapturedId
      ? temperature.condition === 'baja' ? 'temperatura-baja' : 'temperatura-alta'
      : plantPresent && !this.plantCaptured ? 'planta' : motion ? 'movimiento' : null;
    return trigger;
  }

  recordCapture(plantPresent: boolean, now: number, temperature: Pick<TemperatureAlert, 'id' | 'condition'> | null = null) {
    if (!Number.isFinite(now) || now < 0) throw new Error('El reloj de captura no es válido.');
    this.lastCapture = now;
    if (plantPresent) this.plantCaptured = true;
    if (temperature) this.temperatureCapturedId = temperature.id;
  }
}
