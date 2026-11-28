import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from '@onnxruntime-wasm-binary?url';
import wasmModuleUrl from '@onnxruntime-wasm-module?url';
import { rankVisionLogits } from './vision-result';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: wasmModuleUrl };
let session: Promise<ort.InferenceSession> | undefined;

async function loadSession(modelUrl: string) {
  if (!session) {
    session = (async () => {
      if (new URL(modelUrl).origin !== self.location.origin) throw new Error('El modelo debe cargarse desde este mismo sitio.');
      const response = await fetch(modelUrl);
      if (!response.ok) throw new Error(`No se pudo cargar el modelo local (HTTP ${response.status}).`);
      return ort.InferenceSession.create(await response.arrayBuffer(), { executionProviders: ['wasm'] });
    })().catch(error => { session = undefined; throw error; });
  }
  return session;
}

self.onmessage = async (event: MessageEvent<{ id: number; pixels: Float32Array; modelUrl: string }>) => {
  const { id, pixels, modelUrl } = event.data;
  try {
    if (pixels.length !== 3 * 224 * 224 || pixels.some(value => !Number.isFinite(value))) {
      throw new Error('La imagen procesada no coincide con la entrada del modelo.');
    }
    const model = await loadSession(modelUrl);
    const start = performance.now();
    const outputs = await model.run({ pixel_values: new ort.Tensor('float32', pixels, [1, 3, 224, 224]) });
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
