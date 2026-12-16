import { Wllama } from './vendor/wllama.js';
// Pinned 4.1.0 validation subclass: run the identical Asyncify backend used by
// Safari even when the test browser also supports JSPI. No UA spoofing.
export class SafariCompatE4 extends Wllama {
  getWorkerResources() {
    return { wasmPath: new URL('./vendor/wllama-compat.wasm', import.meta.url).href, compat: true, noWebGPU: true };
  }
}
export const LOAD = Object.freeze({ n_ctx: 1024, n_batch: 32, n_ubatch: 32, n_threads: 2,
  n_gpu_layers: 0, n_parallel: 1, warmup: false, seed: 42, jinja: true });
export function createEngine(logger) {
  const path = new URL('./vendor/wllama-compat.wasm', import.meta.url).href;
  const engine = new SafariCompatE4({ default: path }, { logger, allowOffline: true });
  engine.setCompat({ wasm: path });
  return engine;
}
