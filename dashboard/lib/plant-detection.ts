import { z } from 'zod';

export const PLANT_DETECTOR_SOURCE = 'onnx/models';
export const PLANT_DETECTOR_REVISION = 'c5cae0f1942c8d7727372c7b1f6b485aa39e4421';
export const PLANT_DETECTOR_SIZE = 300;
export const PLANT_DETECTOR_THRESHOLD = 0.5;
const coordinate = z.number().finite().min(0).max(1);
export const PlantDetectionSchema = z.object({
  source: z.literal(PLANT_DETECTOR_SOURCE),
  revision: z.literal(PLANT_DETECTOR_REVISION),
  inferenceMs: z.number().finite().nonnegative(),
  plants: z.array(z.object({
    score: z.number().finite().min(PLANT_DETECTOR_THRESHOLD).max(1),
    box: z.tuple([coordinate, coordinate, coordinate, coordinate])
      .refine(([top, left, bottom, right]) => bottom > top && right > left),
  })).max(100),
});
export type PlantDetection = z.infer<typeof PlantDetectionSchema>;

export function requireDetectedPlant(detection: PlantDetection) {
  PlantDetectionSchema.parse(detection);
  if (!detection.plants.length) throw new Error('No se detectó una planta en maceta. No se guardó ninguna foto; coloca la planta frente a la cámara y vuelve a intentarlo.');
}

export function selectPlantDetections(boxes: Float32Array, classes: Float32Array, scores: Float32Array, count: number, inferenceMs: number): PlantDetection {
  if (!Number.isSafeInteger(count) || count < 0 || count > 100 ||
      classes.length !== 100 || scores.length !== 100 || boxes.length !== 400 ||
      [...boxes, ...classes, ...scores].some(value => !Number.isFinite(value))) {
    throw new Error('La salida del detector de plantas no es válida.');
  }
  const plants: PlantDetection['plants'] = [];
  for (let index = 0; index < count; index++) {
    if (classes[index] !== 64 || scores[index] < PLANT_DETECTOR_THRESHOLD) continue;
    const offset = index * 4;
    const clip = (value: number) => Math.max(0, Math.min(1, value));
    plants.push({
      score: scores[index],
      box: [clip(boxes[offset]), clip(boxes[offset + 1]), clip(boxes[offset + 2]), clip(boxes[offset + 3])],
    });
  }
  return PlantDetectionSchema.parse({
    source: PLANT_DETECTOR_SOURCE, revision: PLANT_DETECTOR_REVISION, inferenceMs,
    plants: plants.sort((a, b) => b.score - a.score),
  });
}
