import { z } from 'zod';
import type { Reading } from './protocol';

export const EnvironmentModelSchema = z.object({
  version: z.literal(1),
  trainedAt: z.number().int().positive(),
  sampleCount: z.number().int().min(60),
  temperatureMean: z.number().finite().min(-40).max(80),
  humidityMean: z.number().finite().min(0).max(100),
  temperatureVariance: z.number().finite().positive(),
  humidityVariance: z.number().finite().positive(),
  covariance: z.number().finite(),
}).strict().refine(model => model.temperatureVariance * model.humidityVariance - model.covariance ** 2 > 0, 'Covarianza inválida.');
export type EnvironmentModel = z.infer<typeof EnvironmentModelSchema>;
export const ANOMALY_THRESHOLD = 9.210340371976184;

export function trainEnvironmentModel(readings: Reading[], now: number): EnvironmentModel {
  const samples = [...new Map(readings.filter(reading => reading.temperature !== null && reading.humidity !== null)
    .map(reading => [`${reading.boot}:${reading.seq}`, reading])).values()].sort((a, b) => a.ts - b.ts);
  if (samples.length < 60) throw new Error('Se necesitan al menos 60 lecturas válidas confirmadas como normales.');
  if (samples.at(-1)!.ts - samples[0].ts < 5 * 60000) {
    throw new Error('La calibración debe cubrir al menos cinco minutos de lecturas normales.');
  }
  const temperatureMean = samples.reduce((sum, reading) => sum + reading.temperature!, 0) / samples.length;
  const humidityMean = samples.reduce((sum, reading) => sum + reading.humidity!, 0) / samples.length;
  const temperatureVariance = samples.reduce((sum, reading) => sum + (reading.temperature! - temperatureMean) ** 2, 0) / (samples.length - 1) + 0.25;
  const humidityVariance = samples.reduce((sum, reading) => sum + (reading.humidity! - humidityMean) ** 2, 0) / (samples.length - 1) + 1;
  const covariance = samples.reduce((sum, reading) => sum + (reading.temperature! - temperatureMean) * (reading.humidity! - humidityMean), 0) / (samples.length - 1);
  return EnvironmentModelSchema.parse({
    version: 1, trainedAt: now, sampleCount: samples.length,
    temperatureMean, humidityMean, temperatureVariance, humidityVariance, covariance,
  });
}

export function inferEnvironment(model: EnvironmentModel, reading: Reading) {
  if (reading.temperature === null || reading.humidity === null) {
    throw new Error('El sensor no tiene temperatura y humedad válidas para inferir.');
  }
  const valid = EnvironmentModelSchema.parse(model);
  const temperature = reading.temperature - valid.temperatureMean;
  const humidity = reading.humidity - valid.humidityMean;
  const determinant = valid.temperatureVariance * valid.humidityVariance - valid.covariance ** 2;
  const score = Math.max(0, (
    valid.humidityVariance * temperature ** 2
    - 2 * valid.covariance * temperature * humidity
    + valid.temperatureVariance * humidity ** 2
  ) / determinant);
  return { score, anomalous: score > ANOMALY_THRESHOLD };
}
