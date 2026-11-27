import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
export default defineConfig({
 base:'./',plugins:[react()],worker:{format:'es'},
 optimizeDeps:{include:['onnxruntime-web/wasm'],exclude:['@onnxruntime-wasm-module','@onnxruntime-wasm-module?url']},
 resolve:{alias:[
  {find:/^@onnxruntime-wasm-binary/,replacement:fileURLToPath(new URL('./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',import.meta.url))},
  {find:/^@onnxruntime-wasm-module/,replacement:fileURLToPath(new URL('./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs',import.meta.url))},
 ]},
});
