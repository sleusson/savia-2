import { z } from 'zod';

export const HEALTH_SOURCE = 'Xenova/clip-vit-base-patch32';
export const HEALTH_REVISION = '6b7c523703ae26e39be4b03774966f8571c7f523';
export const HEALTH_LABELS = ['aspecto-saludable', 'posible-enfermedad', 'deterioro-visible', 'fuera-de-alcance'] as const;
type HealthStatus = Exclude<typeof HEALTH_LABELS[number], 'fuera-de-alcance'> | 'incierto';
export const HEALTH_MIN_SIMILARITY = 0.25;
export const HEALTH_MIN_SCORE = 0.75;
export const HEALTH_MIN_MARGIN = 0.15;
export const HEALTH_LOGIT_SCALE = 100;
const healthLabel = z.enum(HEALTH_LABELS);
const candidate = z.object({
  label: healthLabel, score: z.number().finite().min(0).max(1),
  similarity: z.number().finite().min(-1).max(1),
}).strict();

function healthStatus(candidates: z.infer<typeof candidate>[]): HealthStatus {
  const first = candidates[0];
  return first.label === 'fuera-de-alcance' || first.similarity < HEALTH_MIN_SIMILARITY ||
    first.score < HEALTH_MIN_SCORE || first.score - candidates[1].score < HEALTH_MIN_MARGIN
    ? 'incierto' : first.label;
}
const vector = z.array(z.number().finite()).length(512).refine(values => {
  const norm = Math.hypot(...values);
  return Math.abs(norm - 1) < 0.001;
}, 'El vector de texto debe estar normalizado.');

export const HealthPrototypesSchema = z.object({
  source: z.literal(HEALTH_SOURCE), revision: z.literal(HEALTH_REVISION),
  prototypeVersion: z.literal(1),
  prototypes: z.array(z.object({ label: healthLabel, embedding: vector })).length(4),
}).refine(data => HEALTH_LABELS.every(label => data.prototypes.some(value => value.label === label)), 'Faltan categorías del prototipo.');

export const PlantHealthSchema = z.object({
  source: z.literal(HEALTH_SOURCE), revision: z.literal(HEALTH_REVISION),
  method: z.literal('CLIP zero-shot'), prototypeVersion: z.literal(1),
  assessedAt: z.number().int().positive(), inferenceMs: z.number().finite().nonnegative(),
  status: z.enum(['aspecto-saludable', 'posible-enfermedad', 'deterioro-visible', 'incierto']),
  candidates: z.array(candidate).length(4),
}).strict().refine(result =>
  result.candidates.length === 4 && HEALTH_LABELS.every(label => result.candidates.some(value => value.label === label)) &&
  Math.abs(result.candidates.reduce((sum, value) => sum + value.score, 0) - 1) < 0.00001 &&
  result.candidates.every((value, index) => index === 0 || value.score <= result.candidates[index - 1].score) &&
  result.status === healthStatus(result.candidates), 'La evaluación general es inconsistente.');
export type PlantHealth = z.infer<typeof PlantHealthSchema>;
export type HealthPrototypes = z.infer<typeof HealthPrototypesSchema>;

export const healthNames: Record<PlantHealth['status'] | typeof HEALTH_LABELS[number], string> = {
  'aspecto-saludable': 'Aspecto saludable',
  'posible-enfermedad': 'Posibles signos de enfermedad',
  'deterioro-visible': 'Deterioro foliar visible',
  'fuera-de-alcance': 'Imagen fuera del alcance',
  incierto: 'Estado incierto',
};

export function assessPlantHealth(embedding: ArrayLike<number>, prototypes: HealthPrototypes, inferenceMs: number): PlantHealth {
  const values = Array.from(embedding);
  if (values.length !== 512 || values.some(value => !Number.isFinite(value))) throw new Error('El modelo general devolvió un vector inválido.');
  const norm = Math.hypot(...values);
  if (!Number.isFinite(norm) || norm === 0) throw new Error('El modelo general devolvió un vector vacío.');
  const valid = HealthPrototypesSchema.parse(prototypes);
  const similarities = valid.prototypes.map(prototype => ({
    label: prototype.label,
    similarity: Math.max(-1, Math.min(1, values.reduce((sum, value, index) => sum + value / norm * prototype.embedding[index], 0))),
  })).sort((first, second) => second.similarity - first.similarity);
  const weights = similarities.map(value => Math.exp((value.similarity - similarities[0].similarity) * HEALTH_LOGIT_SCALE));
  const total = weights.reduce((sum, value) => sum + value, 0);
  const candidates = similarities.map((value, index) => ({ ...value, score: weights[index] / total }));
  return PlantHealthSchema.parse({
    source: HEALTH_SOURCE, revision: HEALTH_REVISION, prototypeVersion: 1, method: 'CLIP zero-shot',
    assessedAt: Date.now(), inferenceMs, status: healthStatus(candidates), candidates,
  });
}
