import { strToU8, zipSync } from 'fflate';
import type { Reading } from './protocol';
import type { VisionResult } from './vision-result';
import type { PlantDetection } from './plant-detection';
import type { CaptureTrigger } from './automatic-capture';
import type { PlantHealth } from './plant-health';
import { evaluatePlantHealth, type HealthReference } from './plant-health-evaluation.ts';

export const PHOTO_LABELS = ['sana', 'sintomas-visibles', 'sin-revisar'] as const;
export type PhotoLabel = typeof PHOTO_LABELS[number];

export type PhotoRecord = {
  id: string;
  label: PhotoLabel;
  capturedAt: number;
  image: Blob;
  reading: Reading | null;
  vision?: VisionResult;
  health?: PlantHealth;
  healthReference?: HealthReference;
  plantDetection?: PlantDetection;
  capture?: { trigger: CaptureTrigger; motionScore: number; detector: PlantDetection; temperatureEventId?: string; humidityEventId?: string };
};

const MAX_DATASET_PHOTOS = 100;
const MAX_DATASET_BYTES = 50 * 1024 * 1024;

function csvCell(value: string | number | boolean | null | undefined) {
  const text = value == null ? '' : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

function vectorCell(vector: Reading['acceleration']) {
  return vector ? `${vector.x};${vector.y};${vector.z}` : '';
}

export async function createPhotoDatasetArchive(photos: PhotoRecord[]) {
  if (!photos.length) throw new Error('No hay fotos para exportar.');
  if (photos.length > MAX_DATASET_PHOTOS) {
    throw new Error(`El archivo admite hasta ${MAX_DATASET_PHOTOS} fotos por exportación.`);
  }
  const totalBytes = photos.reduce((total, photo) => total + photo.image.size, 0);
  if (totalBytes > MAX_DATASET_BYTES) {
    throw new Error('El conjunto supera 50 MB. Exporta menos fotos a la vez.');
  }

  const rows = [
    ['archivo', 'etiqueta', 'capturada_utc', 'sesion_sensor', 'secuencia_sensor', 'lectura_sensor_utc', 'temperatura_c', 'humedad_pct', 'modo', 'ventilador', 'alarma', 'mpu_disponible', 'aceleracion_m_s2_xyz', 'giroscopio_rad_s_xyz', 'prediccion_modelo', 'puntuacion_modelo', 'revision_modelo', 'fuente_modelo', 'analizada_utc', 'inferencia_ms', 'predicciones_top3_json', 'gradcam_json', 'disparador', 'movimiento_visual', 'deteccion_planta_json', 'evento_temperatura', 'evento_humedad', 'estado_visual_general', 'evaluacion_visual_json', 'referencia_visual', 'referencia_visual_json', 'recorte_planta_json'],
    ...photos.map((photo, index) => {
      const filename = `${photo.label}/${new Date(photo.capturedAt).toISOString().replaceAll(':', '-').replaceAll('.', '-')}_${index + 1}.jpg`;
      const reading = photo.reading;
      return [
        filename,
        photo.label,
        new Date(photo.capturedAt).toISOString(),
        reading?.boot,
        reading?.seq,
        reading ? new Date(reading.ts).toISOString() : '',
        reading?.temperature,
        reading?.humidity,
        reading?.mode,
        reading?.fan,
        reading?.alarm,
        reading?.mpuAvailable,
        vectorCell(reading?.acceleration),
        vectorCell(reading?.gyroscope),
        photo.vision?.predictions[0].label,
        photo.vision?.predictions[0].score,
        photo.vision?.revision,
        photo.vision?.source,
        photo.vision ? new Date(photo.vision.analyzedAt).toISOString() : '',
        photo.vision?.inferenceMs,
        photo.vision ? JSON.stringify(photo.vision.predictions) : '',
        photo.vision?.heatmap ? JSON.stringify(photo.vision.heatmap) : '',
        photo.capture?.trigger ?? 'manual',
        photo.capture?.motionScore,
        photo.plantDetection || photo.capture ? JSON.stringify(photo.plantDetection ?? photo.capture?.detector) : '',
        photo.capture?.temperatureEventId,
        photo.capture?.humidityEventId,
        photo.health?.status,
        photo.health ? JSON.stringify(photo.health) : '',
        photo.healthReference?.label,
        photo.healthReference ? JSON.stringify(photo.healthReference) : '',
        photo.vision?.crop ? JSON.stringify(photo.vision.crop) : '',
      ].map(csvCell);
    }),
  ];
  const files: Record<string, Uint8Array> = {
    'manifest.csv': strToU8(rows.map(row => row.join(',')).join('\r\n')),
    'evaluacion-modelo.json': strToU8(JSON.stringify({
      exportedAt: new Date().toISOString(), ...evaluatePlantHealth(photos),
    }, null, 2)),
  };
  await Promise.all(photos.map(async (photo, index) => {
    const filename = `${photo.label}/${new Date(photo.capturedAt).toISOString().replaceAll(':', '-').replaceAll('.', '-')}_${index + 1}.jpg`;
    files[filename] = new Uint8Array(await photo.image.arrayBuffer());
  }));
  return zipSync(files, { level: 0 });
}
