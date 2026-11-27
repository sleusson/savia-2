import { strToU8, zipSync } from 'fflate';
import type { Reading } from './protocol';

export const PHOTO_LABELS = ['sana', 'sintomas-visibles'] as const;
export type PhotoLabel = typeof PHOTO_LABELS[number];

export type PhotoRecord = {
  id: string;
  label: PhotoLabel;
  capturedAt: number;
  image: Blob;
  reading: Reading | null;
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
  if (!photos.length) throw new Error('No hay fotos etiquetadas para exportar.');
  if (photos.length > MAX_DATASET_PHOTOS) {
    throw new Error(`El archivo admite hasta ${MAX_DATASET_PHOTOS} fotos por exportación.`);
  }
  const totalBytes = photos.reduce((total, photo) => total + photo.image.size, 0);
  if (totalBytes > MAX_DATASET_BYTES) {
    throw new Error('El conjunto supera 50 MB. Exporta menos fotos a la vez.');
  }

  const rows = [
    ['archivo', 'etiqueta', 'capturada_utc', 'sesion_sensor', 'secuencia_sensor', 'lectura_sensor_utc', 'temperatura_c', 'humedad_pct', 'modo', 'ventilador', 'alarma', 'mpu_disponible', 'aceleracion_m_s2_xyz', 'giroscopio_rad_s_xyz'],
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
      ].map(csvCell);
    }),
  ];
  const files: Record<string, Uint8Array> = {
    'manifest.csv': strToU8(rows.map(row => row.join(',')).join('\r\n')),
  };
  await Promise.all(photos.map(async (photo, index) => {
    const filename = `${photo.label}/${new Date(photo.capturedAt).toISOString().replaceAll(':', '-').replaceAll('.', '-')}_${index + 1}.jpg`;
    files[filename] = new Uint8Array(await photo.image.arrayBuffer());
  }));
  return zipSync(files, { level: 0 });
}
