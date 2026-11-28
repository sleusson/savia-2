import { isFresh, type Reading } from './protocol.ts';

export type TemperatureBand = 'baja' | 'alta';
export type TemperatureAlert = { id: string; condition: TemperatureBand; reading: Reading };

export function temperatureBand(value: number | null): TemperatureBand | null {
  if (value === null) return null;
  if (!Number.isFinite(value)) throw new Error('La temperatura no es válida.');
  return value < 20 ? 'baja' : value > 60 ? 'alta' : null;
}

export function isRecentTemperatureReading(reading: Reading, now: number) {
  return reading.temperature !== null && reading.ts <= now && isFresh(true, reading.ts, now);
}

export function temperatureAlertMessage(alert: TemperatureAlert) {
  return `Alerta de temperatura ${alert.condition}: ${alert.reading.temperature?.toFixed(1)} °C, ${alert.condition === 'baja' ? 'por debajo de 20' : 'por encima de 60'} °C.`;
}

export class TemperatureAlertMonitor {
  private state: { boot: string; seq: number; band: TemperatureBand | null; id: string | null; alert: TemperatureAlert | null } | null = null;

  observe(reading: Reading): { alert: TemperatureAlert | null; changed: boolean } {
    const previous = this.state;
    if (previous?.boot === reading.boot && reading.seq <= previous.seq) return { alert: previous.alert, changed: false };
    if (reading.temperature === null) {
      this.state = {
        boot: reading.boot, seq: reading.seq, band: previous?.boot === reading.boot ? previous.band : null,
        id: previous?.boot === reading.boot ? previous.id : null, alert: null,
      };
      return { alert: null, changed: false };
    }
    const band = temperatureBand(reading.temperature);
    const changed = previous?.boot !== reading.boot || previous.band !== band;
    const id = band ? (changed || !previous?.id ? `${reading.boot}:${reading.seq}:temperature` : previous.id) : null;
    const alert: TemperatureAlert | null = band && id ? { id, condition: band, reading } : null;
    this.state = { boot: reading.boot, seq: reading.seq, band, id, alert };
    return { alert, changed: changed && (band !== null || previous?.band != null) };
  }
}
