// One fixed mobile model. URLs match Transformers.js so existing downloads are reused.
export const PHONE_MODEL = Object.freeze({
  id: 'onnx-community/SmolLM2-135M-Instruct-ONNX',
  revision: 'b8a5c0f183b78c55955a5364f610c36668b5e681', dtype: 'q8', device: 'wasm',
});
export const PHONE_FILES = Object.freeze([
  { path: 'config.json', size: 976 },
  { path: 'generation_config.json', size: 132 },
  { path: 'special_tokens_map.json', size: 655 },
  { path: 'tokenizer.json', size: 3522656 },
  { path: 'tokenizer_config.json', size: 3794 },
  { path: 'onnx/model_quantized.onnx', size: 135658354 },
]);
export const PHONE_BYTES = PHONE_FILES.reduce((sum, file) => sum + file.size, 0);
export const MODEL_CACHE = 'transformers-cache';
export const fileUrl = file => 'https://huggingface.co/' + PHONE_MODEL.id + '/resolve/' + PHONE_MODEL.revision + '/' + file.path;

async function present(cache, file) {
  const response = await cache.match(fileUrl(file));
  if (!response?.ok) return false;
  const size = response.headers.get('x-afrilearn-bytes') || response.headers.get('content-length');
  return !size || Number(size) === file.size;
}

export async function inspectPhoneFiles(cacheStorage = globalThis.caches, files = PHONE_FILES) {
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  try {
    if (!cacheStorage) throw new Error('Storage unavailable');
    const cache = await cacheStorage.open(MODEL_CACHE);
    let savedBytes = 0, savedFiles = 0;
    for (const file of files) if (await present(cache, file)) { savedFiles++; savedBytes += file.size; }
    return { downloaded: savedFiles === files.length, savedBytes, totalBytes, savedFiles, available: true };
  } catch {
    return { downloaded: false, savedBytes: 0, totalBytes, savedFiles: 0, available: false };
  }
}

export async function downloadPhoneFiles({ cacheStorage = globalThis.caches, fetcher = globalThis.fetch, report = () => {}, files = PHONE_FILES } = {}) {
  if (!cacheStorage) throw Object.assign(new Error('This browser cannot save AI files.'), { code: 'storage-unavailable' });
  const cache = await cacheStorage.open(MODEL_CACHE);
  let savedBytes = 0;
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  for (const file of files) if (await present(cache, file)) savedBytes += file.size;
  report({ downloadedBytes: savedBytes, savedBytes, totalBytes, percent: Math.min(99, Math.floor(savedBytes / totalBytes * 100)) });
  for (const file of files) {
    if (await present(cache, file)) continue;
    const response = await fetcher(fileUrl(file));
    if (!response.ok || !response.body) throw new Error('Download interrupted. Check your connection and tap Try again.');
    let received = 0;
    // Stream straight to browser storage. Do not hold the whole download in RAM.
    const stream = response.body.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        received += chunk.byteLength;
        report({ downloadedBytes: savedBytes + received, savedBytes, totalBytes, percent: Math.min(99, Math.floor((savedBytes + received) / totalBytes * 100)) });
        controller.enqueue(chunk);
      },
      flush() { if (received !== file.size) throw new Error('The download was incomplete. Tap Try again to finish it.'); },
    }));
    const headers = new Headers(response.headers);
    headers.delete('content-encoding'); headers.delete('vary');
    headers.set('content-length', String(file.size)); headers.set('x-afrilearn-bytes', String(file.size));
    await cache.put(fileUrl(file), new Response(stream, { status: 200, headers }));
    savedBytes += file.size;
  }
  const result = await inspectPhoneFiles(cacheStorage, files);
  if (!result.downloaded) throw new Error('AI files could not be saved. Check your available storage.');
  report({ downloadedBytes: totalBytes, savedBytes: totalBytes, totalBytes, percent: 100 });
  return result;
}
