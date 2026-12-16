AfriLearn's local CPU runtime

- Transformers.js 3.8.1: official npm `@huggingface/transformers`, `dist/transformers.web.min.js`.
- Its two bare imports (`onnxruntime-common` and `onnxruntime-web`) point to the same local `ort.wasm.min.mjs` instead. No other library code was changed.
- ONNX Runtime Web `1.22.0-dev.20250409-89f8206ba4`: official npm package, `dist/ort.wasm.min.mjs`, `dist/ort-wasm-simd-threaded.mjs` and `dist/ort-wasm-simd-threaded.wasm`.
- This is the CPU-only engine (about 11 MB of WASM), avoiding the larger GPU/JSEP runtime on phones.
- Licenses are included beside these files. The model is downloaded separately from its pinned Hugging Face revision.

These files must remain local and be included in the offline manifest. A cached model alone cannot start without the JavaScript engine and WebAssembly binary.
