import { VisionResultSchema, type VisionResult } from './vision-result';
import type { z } from 'zod';
import { PLANT_DETECTOR_SIZE, PlantDetectionSchema, selectPlantCrop, type PlantCrop, type PlantDetection } from './plant-detection';
import { PlantHealthSchema, type PlantHealth } from './plant-health';
import { loadPhotoImage } from './photo-image';

export class LocalVisionClassifier {
  private worker: Worker | null = null;
  private nextId = 0;
  private busy = false;
  private generation = 0;
  private pending: { id: number; resolve: (result: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> } | null = null;

  dispose(reason = 'El análisis local fue interrumpido.') {
    this.generation++;
    this.worker?.terminate();
    this.worker = null;
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new Error(reason));
      this.pending = null;
    }
  }

  private getWorker() {
    if (this.worker) return this.worker;
    this.worker = new Worker(new URL('./vision-worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<unknown>) => {
      const message = event.data;
      if (typeof message !== 'object' || message === null || !('id' in message) || message.id !== this.pending?.id) return;
      const pending = this.pending;
      if (!pending) return;
      this.pending = null;
      clearTimeout(pending.timer);
      if ('ok' in message && message.ok === true && 'result' in message) {
        pending.resolve(message.result);
      } else {
        this.worker?.terminate();
        this.worker = null;
        pending.reject(new Error('error' in message && typeof message.error === 'string' ? message.error : 'Falló el modelo local.'));
      }
    };
    this.worker.onerror = () => this.dispose('No se pudo ejecutar el motor de inferencia en este navegador.');
    return this.worker;
  }

  async analyze(image: Blob, detection: PlantDetection): Promise<VisionResult> {
    if (this.busy) throw new Error('Ya hay una imagen en análisis. Espera a que termine.');
    this.busy = true;
    try {
      return await this.analyzeImage(image, 'vision', detection);
    } finally {
      this.busy = false;
    }
  }

  async assessHealth(image: Blob): Promise<PlantHealth> {
    if (this.busy) throw new Error('Ya hay una imagen en análisis. Espera a que termine.');
    this.busy = true;
    try {
      return await this.analyzeImage(image, 'health');
    } finally {
      this.busy = false;
    }
  }

  private analyzeImage(image: Blob, task: 'vision', detection: PlantDetection): Promise<VisionResult>;
  private analyzeImage(image: Blob, task: 'health'): Promise<PlantHealth>;
  private async analyzeImage(image: Blob, task: 'vision' | 'health', detection?: PlantDetection): Promise<VisionResult | PlantHealth> {
    const generation = this.generation;
    const bitmap = await loadPhotoImage(image);
    if (generation !== this.generation) {
      bitmap.close();
      throw new Error('El análisis local fue interrumpido.');
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 224;
    const context = canvas.getContext('2d');
    if (!context) { bitmap.close(); throw new Error('No se pudo preparar la imagen para el modelo.'); }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    let crop: PlantCrop | undefined;
    try {
      if (task === 'health') {
        const side = Math.min(bitmap.width, bitmap.height);
        context.drawImage(bitmap.source, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 224, 224);
      } else {
        if (!detection) throw new Error('Swin requiere una detección de planta para recortar la imagen.');
        crop = selectPlantCrop(detection, bitmap.width, bitmap.height);
        context.drawImage(bitmap.source, crop.x, crop.y, crop.width, crop.height, 0, 0, 224, 224);
      }
    } finally { bitmap.close(); }
    const rgba = context.getImageData(0, 0, 224, 224).data;
    const mean = task === 'health' ? [0.48145466, 0.4578275, 0.40821073] : [0.485, 0.456, 0.406];
    const std = task === 'health' ? [0.26862954, 0.26130258, 0.27577711] : [0.229, 0.224, 0.225];
    const pixels = new Float32Array(3 * 224 * 224);
    for (let channel = 0; channel < 3; channel++) {
      for (let index = 0; index < 224 * 224; index++) {
        pixels[channel * 224 * 224 + index] = (rgba[index * 4 + channel] / 255 - mean[channel]) / std[channel];
      }
    }
    return task === 'health' ? this.request(pixels, task, PlantHealthSchema)
      : this.request(pixels, task, VisionResultSchema).then(result => VisionResultSchema.parse({ ...result, crop }));
  }

  async detectPhotoPlants(image: Blob): Promise<PlantDetection> {
    const generation = this.generation;
    const bitmap = await loadPhotoImage(image);
    try {
      if (generation !== this.generation) throw new Error('La detección de plantas fue interrumpida.');
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No se pudo preparar la foto para detectar plantas.');
      context.drawImage(bitmap.source, 0, 0);
      return this.detectPlants(canvas);
    } finally { bitmap.close(); }
  }

  async detectPlants(frame: HTMLCanvasElement): Promise<PlantDetection> {
    if (this.busy) throw new Error('Ya hay una imagen en análisis. Espera a que termine.');
    this.busy = true;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = PLANT_DETECTOR_SIZE;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No se pudo preparar el fotograma para detectar plantas.');
      context.drawImage(frame, 0, 0, canvas.width, canvas.height);
      const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const pixels = new Uint8Array(3 * canvas.width * canvas.height);
      for (let index = 0; index < canvas.width * canvas.height; index++) {
        pixels.set(rgba.subarray(index * 4, index * 4 + 3), index * 3);
      }
      return await this.request(pixels, 'plant', PlantDetectionSchema);
    } finally {
      this.busy = false;
    }
  }

  private request<T>(pixels: Float32Array | Uint8Array, task: 'vision' | 'plant' | 'health', schema: z.ZodType<T>): Promise<T> {
    const worker = this.getWorker();
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => this.dispose('El modelo superó los dos minutos de espera. Vuelve a intentarlo.'), 120000);
      this.pending = { id, reject, timer, resolve: value => {
        const result = schema.safeParse(value);
        if (result.success) resolve(result.data);
        else reject(new Error('La respuesta del modelo local no es válida.'));
      } };
      worker.postMessage({
        id, pixels, task,
        modelUrl: new URL(`${import.meta.env.BASE_URL}models/${task === 'plant'
          ? 'plant-detector-c5cae0f/ssd-mobilenet-v1-int8.onnx'
          : task === 'health' ? 'plant-health-clip-6b7c523/vision-uint8.onnx'
            : 'plant-swin-40c6d98/plant-gradcam-int8.onnx'}`, document.baseURI).href,
      }, [pixels.buffer]);
    });
  }
}
