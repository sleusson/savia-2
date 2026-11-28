import { z } from 'zod';
import { PlantCropSchema } from './plant-detection.ts';

export const VISION_SOURCE = 'gianlab/swin-tiny-patch4-window7-224-finetuned-plantdisease';
export const VISION_REVISION = '40c6d98b4c29bb08f61776895ee0488d039988b0';
export const VISION_SCORE_THRESHOLD = 0.7;
export const VISION_LABELS = [
  'Pepper__bell___Bacterial_spot', 'Pepper__bell___healthy',
  'Potato___Early_blight', 'Potato___Late_blight', 'Potato___healthy',
  'Tomato_Bacterial_spot', 'Tomato_Early_blight', 'Tomato_Late_blight',
  'Tomato_Leaf_Mold', 'Tomato_Septoria_leaf_spot',
  'Tomato_Spider_mites_Two_spotted_spider_mite', 'Tomato__Target_Spot',
  'Tomato__Tomato_YellowLeaf__Curl_Virus', 'Tomato__Tomato_mosaic_virus', 'Tomato_healthy',
] as const;

export const VisionResultSchema = z.object({
  source: z.literal(VISION_SOURCE),
  revision: z.literal(VISION_REVISION),
  analyzedAt: z.number().int().positive(),
  inferenceMs: z.number().finite().nonnegative(),
  crop: PlantCropSchema.optional(),
  predictions: z.array(z.object({
    label: z.enum(VISION_LABELS), score: z.number().finite().min(0).max(1),
  }).strict()).length(3),
  heatmap: z.object({
    method: z.literal('Grad-CAM'),
    targetLayer: z.literal('swin.layernorm'),
    classLabel: z.enum(VISION_LABELS),
    width: z.literal(7), height: z.literal(7),
    values: z.array(z.number().finite().min(0).max(1)).length(49),
  }).strict().optional(),
}).strict().refine(result => !result.heatmap || result.heatmap.classLabel === result.predictions[0].label, 'El mapa debe explicar la clase principal.');
export type VisionResult = z.infer<typeof VisionResultSchema>;

const displayNames: Record<string, string> = {
  Tomato_Bacterial_spot: 'Pimientos: mancha bacteriana',
  Tomato_Early_blight: 'Pimientos: tizón temprano',
  Tomato_Late_blight: 'Pimientos: tizón tardío',
  Tomato_Leaf_Mold: 'Pimientos: moho de la hoja',
  Tomato_Septoria_leaf_spot: 'Pimientos: mancha foliar por Septoria',
  Tomato_Spider_mites_Two_spotted_spider_mite: 'Pimientos: ácaros de dos manchas',
  Tomato__Target_Spot: 'Pimientos: mancha objetivo',
  Tomato__Tomato_YellowLeaf__Curl_Virus: 'Pimientos: virus del rizado amarillo',
  Tomato__Tomato_mosaic_virus: 'Pimientos: virus del mosaico',
  Tomato_healthy: 'Pimientos: clase saludable',
};
export function visionLabelName(label: string) {
  return displayNames[label] ?? label.replaceAll('_', ' ').replace(/\s+/g, ' ').trim();
}

export function rankVisionLogits(logits: ArrayLike<number>, inferenceMs: number, gradcam?: ArrayLike<number>): VisionResult {
  if (logits.length !== VISION_LABELS.length || Array.from(logits).some(value => !Number.isFinite(value))) {
    throw new Error('El modelo devolvió valores de clasificación inválidos.');
  }
  const maximum = Math.max(...Array.from(logits));
  const weights = Array.from(logits, value => Math.exp(value - maximum));
  const sum = weights.reduce((total, value) => total + value, 0);
  const predictions = VISION_LABELS.map((label, index) => ({ label, score: weights[index] / sum }))
    .sort((first, second) => second.score - first.score).slice(0, 3);
  let heatmap: VisionResult['heatmap'];
  if (gradcam) {
    if (gradcam.length !== 15 * 49 || Array.from(gradcam).some(value => !Number.isFinite(value) || value < 0)) {
      throw new Error('El modelo devolvió un mapa Grad-CAM inválido.');
    }
    const classIndex = VISION_LABELS.indexOf(predictions[0].label);
    const values = Array.from(gradcam).slice(classIndex * 49, (classIndex + 1) * 49);
    const maximum = Math.max(...values);
    heatmap = {
      method: 'Grad-CAM', targetLayer: 'swin.layernorm', classLabel: predictions[0].label,
      width: 7, height: 7, values: values.map(value => maximum > 0 ? value / maximum : 0),
    };
  }
  return VisionResultSchema.parse({
    source: VISION_SOURCE, revision: VISION_REVISION,
    analyzedAt: Date.now(), inferenceMs, predictions, heatmap,
  });
}
