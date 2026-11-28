import { z } from 'zod';
import { HEALTH_LABELS, HEALTH_SOURCE, HEALTH_REVISION, PlantHealthSchema } from './plant-health.ts';
import type { PhotoRecord } from './photo-dataset.ts';

export const REFERENCE_CLASSES = [HEALTH_LABELS[0], HEALTH_LABELS[1], HEALTH_LABELS[2]] as const;
export const REFERENCE_LABELS = [...REFERENCE_CLASSES, 'no-concluyente'] as const;
export const HealthReferenceSchema = z.object({
  label: z.enum(REFERENCE_LABELS),
  reviewedAt: z.number().int().positive(),
  method: z.literal('revision-visual-manual'),
}).strict();
export type HealthReference = z.infer<typeof HealthReferenceSchema>;

function ratio(numerator: number, denominator: number) {
  return denominator ? numerator / denominator : null;
}
function mean(values: (number | null)[]) {
  const defined = values.filter(value => value !== null);
  return ratio(defined.reduce((sum, value) => sum + value, 0), defined.length);
}

export function evaluatePlantHealth(photos: readonly PhotoRecord[]) {
  const emptyRow = () => ({ 'aspecto-saludable': 0, 'posible-enfermedad': 0, 'deterioro-visible': 0, incierto: 0 });
  const confusion = {
    'aspecto-saludable': emptyRow(), 'posible-enfermedad': emptyRow(), 'deterioro-visible': emptyRow(),
  };
  const excluded = { unreviewed: 0, inconclusive: 0, withoutPrediction: 0 };
  let sampleCount = 0, uncertainCount = 0, inferenceMs = 0;
  for (const photo of photos) {
    if (!photo.healthReference) { excluded.unreviewed++; continue; }
    const reference = HealthReferenceSchema.parse(photo.healthReference);
    if (reference.label === 'no-concluyente') { excluded.inconclusive++; continue; }
    if (!photo.health) { excluded.withoutPrediction++; continue; }
    const health = PlantHealthSchema.parse(photo.health);
    confusion[reference.label][health.status]++;
    sampleCount++;
    if (health.status === 'incierto') uncertainCount++;
    inferenceMs += health.inferenceMs;
  }
  const perClass = REFERENCE_CLASSES.map(label => {
    const row = confusion[label];
    const support = Object.values(row).reduce((sum, count) => sum + count, 0);
    const truePositive = row[label];
    const falsePositive = REFERENCE_CLASSES.filter(actual => actual !== label)
      .reduce((sum, actual) => sum + confusion[actual][label], 0);
    const falseNegative = support - truePositive;
    return {
      label, support, truePositive, falsePositive, falseNegative,
      precision: ratio(truePositive, truePositive + falsePositive),
      recall: ratio(truePositive, support),
      f1: ratio(2 * truePositive, 2 * truePositive + falsePositive + falseNegative),
    };
  });
  const supported = perClass.filter(row => row.support > 0);
  const correctCount = perClass.reduce((sum, row) => sum + row.truePositive, 0);
  const predictedCount = sampleCount - uncertainCount;
  return {
    schemaVersion: 1,
    model: { source: HEALTH_SOURCE, revision: HEALTH_REVISION, method: 'CLIP zero-shot', prototypeVersion: 1 },
    referenceMethod: 'revision-visual-manual',
    totalPhotos: photos.length, sampleCount, correctCount, predictedCount, uncertainCount, excluded,
    representedClasses: supported.length,
    confusion, perClass,
    accuracy: ratio(correctCount, sampleCount),
    coverage: ratio(predictedCount, sampleCount),
    selectiveAccuracy: ratio(correctCount, predictedCount),
    balancedAccuracy: mean(supported.map(row => row.recall)),
    macroF1: mean(supported.map(row => row.f1)),
    weightedF1: ratio(perClass.reduce((sum, row) => row.f1 === null ? sum : sum + row.f1 * row.support, 0), sampleCount),
    meanInferenceMs: ratio(inferenceMs, sampleCount),
  };
}
