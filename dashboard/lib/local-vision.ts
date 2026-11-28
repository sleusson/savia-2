import { VisionResultSchema, type VisionResult } from './vision-result';

export class LocalVisionClassifier {
  private worker: Worker | null = null;
  private nextId = 0;
  private busy = false;
  private generation = 0;
  private pending: { id: number; resolve: (result: VisionResult) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> } | null = null;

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
        const result = VisionResultSchema.safeParse(message.result);
        if (result.success) pending.resolve(result.data);
        else pending.reject(new Error('La respuesta del modelo local no es válida.'));
      } else {
        this.worker?.terminate();
        this.worker = null;
        pending.reject(new Error('error' in message && typeof message.error === 'string' ? message.error : 'Falló el modelo local.'));
      }
    };
    this.worker.onerror = () => this.dispose('No se pudo ejecutar el motor de inferencia en este navegador.');
    return this.worker;
  }

  async analyze(image: Blob): Promise<VisionResult> {
    if (this.busy) throw new Error('Ya hay una imagen en análisis. Espera a que termine.');
    this.busy = true;
    try {
      return await this.analyzeImage(image);
    } finally {
      this.busy = false;
    }
  }

  private async analyzeImage(image: Blob): Promise<VisionResult> {
    const generation = this.generation;
    const bitmap = await createImageBitmap(image);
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
    context.drawImage(bitmap, 0, 0, 224, 224);
    bitmap.close();
    const rgba = context.getImageData(0, 0, 224, 224).data;
    const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
    const pixels = new Float32Array(3 * 224 * 224);
    for (let channel = 0; channel < 3; channel++) {
      for (let index = 0; index < 224 * 224; index++) {
        pixels[channel * 224 * 224 + index] = (rgba[index * 4 + channel] / 255 - mean[channel]) / std[channel];
      }
    }
    const worker = this.getWorker();
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => this.dispose('El modelo superó los dos minutos de espera. Vuelve a intentarlo.'), 120000);
      this.pending = { id, resolve, reject, timer };
      worker.postMessage({
        id, pixels,
        modelUrl: new URL(`${import.meta.env.BASE_URL}models/plant-swin-40c6d98/plant-gradcam-int8.onnx`, document.baseURI).href,
      }, [pixels.buffer]);
    });
  }
}
