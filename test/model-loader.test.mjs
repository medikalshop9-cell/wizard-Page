import assert from 'node:assert/strict';
import test from 'node:test';
import { loadChatModel } from '../public/app/model-loader.js';

const chosen = { id: 'onnx-community/Qwen2.5-0.5B-Instruct', revision: 'cc5cc01a65cc3ff17bdb73a7de33d879f62599b0', dtype: 'q4', device: 'auto' };
const generator = action => Object.assign(action || (async () => []), { tokenizer: { apply_chat_template: () => 'test prompt' }, dispose: async () => {} });

test('100 percent file download does not finish loading before inference warm-up', async () => {
  const events = [], env = { backends: { onnx: { wasm: {} } } };
  let releaseWarmup, warming;
  const started = new Promise(resolve => { warming = resolve; });
  let finished = false;
  const pending = loadChatModel({ chosen, env, hardware: {}, system: 'Test', report: event => events.push(event), pipeline: async (task, id, options) => {
    options.progress_callback({ status: 'progress', progress: 100, file: 'model_q4.onnx' });
    return generator(async (messages, options) => { assert.equal(options.max_new_tokens, 1); warming(); await new Promise(resolve => { releaseWarmup = resolve; }); });
  } }).then(value => { finished = true; return value; });
  await started;
  assert.equal(finished, false);
  assert.equal(events.at(-1).phase, 'warming');
  assert.equal(env.useBrowserCache, true);
  assert.equal(env.backends.onnx.wasm.numThreads, 1);
  releaseWarmup();
  assert.equal((await pending).device, 'wasm');
});

test('automatic GPU failure falls back to CPU with the same cached model files', async () => {
  const devices = [], models = [];
  const result = await loadChatModel({ chosen, env: {}, hardware: { gpu: { requestAdapter: async () => ({}) } }, system: 'Test', report() {}, pipeline: async (task, id, options) => {
    devices.push(options.device); models.push([id, options.revision, options.dtype]);
    if (options.device === 'webgpu') throw new Error('GPU buffer allocation failed');
    return generator();
  } });
  assert.deepEqual(devices, ['webgpu', 'wasm']);
  assert.deepEqual(models[0], models[1]);
  assert.equal(result.usedFallback, true);
});

test('automatic iPhone loading uses CPU and explicit GPU errors stay visible', async () => {
  let adapterCalls = 0;
  const hardware = { userAgent: 'iPhone', gpu: { requestAdapter: async () => { adapterCalls++; return {}; } } };
  const result = await loadChatModel({ chosen, env: {}, hardware, system: 'Test', report() {}, pipeline: async (task, id, options) => { assert.equal(options.device, 'wasm'); return generator(); } });
  assert.equal(result.device, 'wasm'); assert.equal(adapterCalls, 0);
  await assert.rejects(loadChatModel({ chosen: { ...chosen, device: 'webgpu' }, env: {}, hardware: {}, system: 'Test', report() {}, pipeline: async () => generator() }), /WebGPU is unavailable/);
});

test('starting a saved model forbids downloading missing model files', async () => {
  const env = {};
  await loadChatModel({ chosen, env, hardware: {}, system: 'Test', report() {}, cachedOnly: true, pipeline: async (task, id, options) => {
    assert.equal(options.local_files_only, true);
    assert.equal(env.allowLocalModels, true, 'Transformers v3 rejects cached-only loading when local models are disabled');
    assert.equal(options.session_options.enableCpuMemArena, false);
    assert.equal(options.session_options.enableMemPattern, false);
    return generator();
  } });
});
