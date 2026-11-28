import { isFresh, type Reading } from './protocol.ts';

export type TemperatureBand = 'baja' | 'alta';
export type TemperatureAlert = { id: string; condition: TemperatureBand; reading: Reading };
export type HumidityAlert = TemperatureAlert;

export function temperatureBand(value: number | null): TemperatureBand | null {
  if (value === null) return null;
  if (!Number.isFinite(value)) throw new Error('La temperatura no es válida.');
  return value < 20 ? 'baja' : value > 60 ? 'alta' : null;
}

export function isRecentTemperatureReading(reading: Reading, now: number) {
  return isRecentSensorReading(reading, 'temperature', now);
}

export function humidityBand(value: number | null): TemperatureBand | null {
  if (value === null) return null;
  if (!Number.isFinite(value)) throw new Error('La humedad no es válida.');
  return value < 50 ? 'baja' : value > 85 ? 'alta' : null;
}

function isRecentSensorReading(reading: Reading, sensor: 'temperature' | 'humidity', now: number) {
  return reading[sensor] !== null && reading.ts <= now && isFresh(true, reading.ts, now);
}

export function isRecentHumidityReading(reading: Reading, now: number) {
  return isRecentSensorReading(reading, 'humidity', now);
}

export function humidityAlertMessage(alert: HumidityAlert) {
  return `Alerta de humedad ${alert.condition}: ${alert.reading.humidity?.toFixed(1)} %, ${alert.condition === 'baja' ? 'por debajo de 50' : 'por encima de 85'} %.`;
}

export function temperatureAlertMessage(alert: TemperatureAlert) {
  return `Alerta de temperatura ${alert.condition}: ${alert.reading.temperature?.toFixed(1)} °C, ${alert.condition === 'baja' ? 'por debajo de 20' : 'por encima de 60'} °C.`;
}

class SensorAlertMonitor {
  private state: { boot: string; seq: number; band: TemperatureBand | null; id: string | null; alert: TemperatureAlert | null } | null = null;
  private sensor: 'temperature' | 'humidity';
  private classify: (value: number | null) => TemperatureBand | null;

  constructor(sensor: 'temperature' | 'humidity', classify: (value: number | null) => TemperatureBand | null) {
    this.sensor = sensor;
    this.classify = classify;
  }

  observe(reading: Reading): { alert: TemperatureAlert | null; changed: boolean } {
    const previous = this.state;
    if (previous?.boot === reading.boot && reading.seq <= previous.seq) return { alert: previous.alert, changed: false };
    if (reading[this.sensor] === null) {
      this.state = {
        boot: reading.boot, seq: reading.seq, band: previous?.boot === reading.boot ? previous.band : null,
        id: previous?.boot === reading.boot ? previous.id : null, alert: null,
      };
      return { alert: null, changed: false };
    }
    const band = this.classify(reading[this.sensor]);
    const changed = previous?.boot !== reading.boot || previous.band !== band;
    const id = band ? (changed || !previous?.id ? `${reading.boot}:${reading.seq}:${this.sensor}` : previous.id) : null;
    const alert: TemperatureAlert | null = band && id ? { id, condition: band, reading } : null;
    this.state = { boot: reading.boot, seq: reading.seq, band, id, alert };
    return { alert, changed: changed && (band !== null || previous?.band != null) };
  }

}

export class TemperatureAlertMonitor extends SensorAlertMonitor {
  constructor() { super('temperature', temperatureBand); }
}

export class HumidityAlertMonitor extends SensorAlertMonitor {
  constructor() { super('humidity', humidityBand); }
}
