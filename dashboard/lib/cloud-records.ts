import { z } from 'zod';

const CloudRecord = z.object({
  deviceId: z.enum(['savia-v4-sensors', 'savia-v4-vision']),
  timestamp: z.number().int().positive(),
  temperature: z.number().nullable().optional(),
  humidity: z.number().nullable().optional(),
  classification: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
  mpuAvailable: z.boolean().optional(),
  acceleration: z.object({ x: z.number(), y: z.number(), z: z.number() }).nullable().optional(),
  gyroscope: z.object({ x: z.number(), y: z.number(), z: z.number() }).nullable().optional(),
  environmentPrediction: z.unknown().optional(),
  movementPrediction: z.unknown().optional(),
  modelStatus: z.string().optional(),
  mode: z.enum(['AUTO', 'MANUAL']).optional(),
  fan: z.boolean().optional(),
  simulation: z.boolean(),
});

const CloudResponse = z.object({
  deviceId: z.enum(['savia-v4-sensors', 'savia-v4-vision']),
  readings: z.array(CloudRecord).max(200),
});

export type CloudRecord = z.infer<typeof CloudRecord>;

export function parseCloudResponse(value: unknown, expectedDevice: CloudRecord['deviceId']): CloudRecord[] {
  const parsed = CloudResponse.safeParse(value);
  if (!parsed.success || parsed.data.deviceId !== expectedDevice
      || parsed.data.readings.some((record) => record.deviceId !== expectedDevice)) {
    throw new Error('AWS telemetry response has an invalid shape or device ID');
  }
  return parsed.data.readings;
}
