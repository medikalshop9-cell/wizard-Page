// Downloading a file is only one step; run one token before enabling chat.
export async function loadChatModel({ chosen, pipeline, env, hardware, report, system, cachedOnly = false }) {
  // Transformers v3 requires local models enabled for local_files_only, even
  // when those files come from its browser cache rather than a local directory.
  env.allowLocalModels = cachedOnly;
  env.useBrowserCache = true;
  if (env.backends?.onnx?.wasm) env.backends.onnx.wasm.numThreads = 1;
  if (env.backends?.onnx?.wasm) env.backends.onnx.wasm.proxy = false;
  const cpuCompatible = !['fp16', 'q4f16'].includes(chosen.dtype);
  const ios = /iPad|iPhone|iPod/.test(hardware.userAgent || '') || (hardware.platform === 'MacIntel' && hardware.maxTouchPoints > 1);
  let device = 'wasm';
  if (chosen.device !== 'wasm' && !(chosen.device === 'auto' && ios) && hardware.gpu) {
    try { if (await hardware.gpu.requestAdapter()) device = 'webgpu'; } catch {}
  }
  if (chosen.device === 'webgpu' && device !== 'webgpu') throw new Error('WebGPU is unavailable. Choose CPU and Q4.');
  if (device === 'wasm' && !cpuCompatible) throw new Error('Choose Q4 or Q8 for CPU mode.');

  const progress = event => {
    if (event.status === 'progress_total') {
      const percent = Math.min(100, Math.max(0, Math.floor(event.progress || 0)));
      report({ phase: 'download', text: percent === 100 ? 'Files downloaded. Starting AI…' : 'Downloading AI files: ' + percent + '%' });
    } else if (event.status === 'progress') {
      const file = String(event.file || 'AI file').split('/').at(-1);
      const percent = Math.min(100, Math.max(0, Math.floor(event.progress || 0)));
      report({ phase: 'download', text: percent === 100 ? file + ' downloaded. Preparing AI…' : 'Loading ' + file + ': ' + percent + '%' });
    } else if (event.status === 'initiate') report({ phase: 'files', text: 'Checking saved AI files…' });
    else if (event.status === 'done' || event.status === 'ready') report({ phase: 'initializing', text: 'Preparing AI. Downloaded files are saved for reuse…' });
  };
  async function attempt(target) {
    let generator;
    try {
      report({ phase: 'initializing', device: target, text: 'Starting AI on ' + (target === 'webgpu' ? 'GPU' : 'CPU') + '…' });
      generator = await pipeline('text-generation', chosen.id, {
        revision: chosen.revision, dtype: chosen.dtype, device: target,
        local_files_only: cachedOnly,
        ...(cachedOnly ? { session_options: { enableCpuMemArena: false, enableMemPattern: false, executionMode: 'sequential' } } : {}),
        trust_remote_code: false, progress_callback: progress,
      });
      if (typeof generator.tokenizer?.apply_chat_template !== 'function') throw new Error('This model has no supported chat tokenizer.');
      const messages = [{ role: 'system', content: system }, { role: 'user', content: 'Hello' }];
      generator.tokenizer.apply_chat_template(messages, { tokenize: false, add_generation_prompt: true });
      report({ phase: 'warming', device: target, text: 'Files are ready. Testing AI before opening chat…' });
      await generator(messages, { max_new_tokens: 1, do_sample: false });
      return generator;
    } catch (error) {
      if (generator?.dispose) await generator.dispose().catch(() => {});
      throw error;
    }
  }
  try { return { generator: await attempt(device), device, usedFallback: false }; }
  catch (error) {
    if (chosen.device !== 'auto' || device !== 'webgpu' || !cpuCompatible) throw error;
    report({ phase: 'initializing', device: 'wasm', text: 'GPU could not start. Trying CPU using the saved AI files…' });
    return { generator: await attempt('wasm'), device: 'wasm', usedFallback: true };
  }
}
