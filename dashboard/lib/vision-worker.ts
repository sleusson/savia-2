import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from '@onnxruntime-wasm-binary?url';
import wasmModuleUrl from '@onnxruntime-wasm-module?url';
import { rankVisionLogits } from './vision-result';
import { PLANT_DETECTOR_SIZE, selectPlantDetections } from './plant-detection';
import { assessPlantHealth, HealthPrototypesSchema, type HealthPrototypes } from './plant-health';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: wasmModuleUrl };
const sessions = new Map<string, Promise<ort.InferenceSession>>();
const healthPrototypes = new Map<string, Promise<HealthPrototypes>>();

async function loadHealthPrototypes(modelUrl: string) {
  const url = new URL('prototypes.json', modelUrl).href;
  if (new URL(url).origin !== self.location.origin) throw new Error('El prototipo debe cargarse desde este mismo sitio.');
  let prototypes = healthPrototypes.get(url);
  if (!prototypes) {
    prototypes = fetch(url).then(async response => {
      if (!response.ok) throw new Error(`No se pudieron cargar las categorías del modelo (HTTP ${response.status}).`);
      return HealthPrototypesSchema.parse(await response.json());
    }).catch(error => { healthPrototypes.delete(url); throw error; });
    healthPrototypes.set(url, prototypes);
  }
  return prototypes;
}

async function loadSession(modelUrl: string) {
  let session = sessions.get(modelUrl);
  if (!session) {
    session = (async () => {
      if (new URL(modelUrl).origin !== self.location.origin) throw new Error('El modelo debe cargarse desde este mismo sitio.');
      const response = await fetch(modelUrl);
      if (!response.ok) throw new Error(`No se pudo cargar el modelo local (HTTP ${response.status}).`);
      return ort.InferenceSession.create(await response.arrayBuffer(), { executionProviders: ['wasm'] });
    })().catch(error => { sessions.delete(modelUrl); throw error; });
    sessions.set(modelUrl, session);
  }
  return session;
}

self.onmessage = async (event: MessageEvent<{ id: number; pixels: Float32Array | Uint8Array; modelUrl: string; task?: 'vision' | 'plant' | 'health' }>) => {
  const { id, pixels, modelUrl, task = 'vision' } = event.data;
  try {
    if (task === 'plant') {
      if (!(pixels instanceof Uint8Array) || pixels.length !== 3 * PLANT_DETECTOR_SIZE * PLANT_DETECTOR_SIZE) {
        throw new Error('El fotograma no coincide con la entrada del detector de plantas.');
      }
      const model = await loadSession(modelUrl);
      const start = performance.now();
      const outputs = await model.run({ inputs: new ort.Tensor('uint8', pixels, [1, PLANT_DETECTOR_SIZE, PLANT_DETECTOR_SIZE, 3]) });
      const boxes = outputs.detection_boxes?.data, classes = outputs.detection_classes?.data;
      const scores = outputs.detection_scores?.data, count = outputs.num_detections?.data;
      if (!(boxes instanceof Float32Array) || !(classes instanceof Float32Array) ||
          !(scores instanceof Float32Array) || !(count instanceof Float32Array) || count.length !== 1) {
        throw new Error('El detector no devolvió los tensores esperados.');
      }
      self.postMessage({ id, ok: true, result: selectPlantDetections(boxes, classes, scores, count[0], performance.now() - start) });
      return;
    }
    if (!(pixels instanceof Float32Array)) throw new Error('La entrada de clasificación debe ser RGB normalizado.');
    if (pixels.length !== 3 * 224 * 224 || pixels.some(value => !Number.isFinite(value))) {
      throw new Error('La imagen procesada no coincide con la entrada del modelo.');
    }
    const model = await loadSession(modelUrl);
    const prototypes = task === 'health' ? await loadHealthPrototypes(modelUrl) : null;
    const start = performance.now();
    const outputs = await model.run({ pixel_values: new ort.Tensor('float32', pixels, [1, 3, 224, 224]) });
    if (prototypes) {
      const embedding = outputs.image_embeds?.data;
      if (!(embedding instanceof Float32Array)) throw new Error('El modelo general no devolvió el vector de imagen esperado.');
      self.postMessage({ id, ok: true, result: assessPlantHealth(embedding, prototypes, performance.now() - start) });
      return;
    }
    const logits = outputs.logits;
    const gradcam = outputs.gradcam;
    if (!logits || !(logits.data instanceof Float32Array) || !gradcam || !(gradcam.data instanceof Float32Array)) {
      throw new Error('El modelo no devolvió el tensor de clasificación esperado.');
    }
    self.postMessage({ id, ok: true, result: rankVisionLogits(logits.data, performance.now() - start, gradcam.data) });
  } catch (error) {
    console.error('Inferencia local', error);
    self.postMessage({ id, ok: false, error: (error instanceof Error ? error.message : 'Falló la inferencia local.').slice(0, 500) });
  }
};
