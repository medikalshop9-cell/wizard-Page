# Original AfriLearn E4 offline validation

This standalone test loads only the original fine-tuned E4 GGUF. It does not change the production `/app/` or download an alternative model. A desktop browser successfully loaded this exact model and generated an answer after an offline reload. Physical iPhone validation is still pending.

## Exact model

- File: `AfriLearn-E4-Q4_K_M.gguf`
- Size: **4,683,073,472 bytes**
- SHA-256: `982914e103bf0d6969378253c18785744db27c1392e3e725f4c9740fc1963d11`
- Loaded GGUF name: `AfriLearn E4 Research`, architecture `qwen2`, 28 layers.
- Chat template SHA-256: `cd8e9439f0570856fd70470bf8889ebd8b5d1107207f67a5efb46e342330527f`

Both the complete file hash and the loaded chat template are checked. Chat stays disabled until a real inference probe returns text. There is no cloud inference, account requirement, or substitute model.

## Engine

The official npm packages [`@wllama/wllama@4.1.0`](https://www.npmjs.com/package/@wllama/wllama/v/4.1.0), [`@wllama/wllama-compat@4.1.0`](https://www.npmjs.com/package/@wllama/wllama-compat/v/4.1.0), and [`hash-wasm@4.12.0`](https://www.npmjs.com/package/hash-wasm/v/4.12.0) are vendored locally with their licenses. No CDN is needed after installation.

The [Safari compatibility backend](https://github.com/ngxson/wllama/blob/master/compat/README.md) uses Asyncify. E4 is larger than one WASM memory, so wllama distributes its tensors among RPC CPU workers. HTTPS, COOP/COEP cross-origin isolation, and SharedArrayBuffer support are required. WebGPU is disabled for this test. Context is limited to 1,024 tokens, with two threads and small batches to limit memory use.

`engine.js` overrides `getWorkerResources()` in the pinned 4.1.0 package to force the same local Asyncify backend on desktop Chromium that Safari needs. This is an internal integration point: retest before changing the package version. It validates the compatibility engine on desktop; it does not simulate iOS memory limits or prove physical iPhone compatibility.

## Run on this Windows computer

From the repository, run:

```powershell
npm.cmd run preview:e4
```

Open `http://localhost:58246/`. The loopback server reads the original Downloads GGUF without modifying or copying it into Git. Choose **Save E4 once**, wait for **SHA-256 verified**, then **Start saved E4**. Partial transfers resume using HTTP byte ranges. Downloading reaches 100% before verification completes; wait for the explicit verified status.

The local source defaults to `%USERPROFILE%\Downloads\AFRILEARN_S23_DEPLOYMENT\AfriLearn-E4-Q4_K_M.gguf`. Set `AFRILEARN_E4_PATH` to use another copy of the same file. Only the exact hash is accepted.

## Run on a physical iPhone

1. Open the HTTPS `/e4-test/` page in Safari, add it to the Home Screen, then open the installed app. Use that installed app for all remaining steps; browser storage can differ between contexts.
2. Put the original GGUF in iPhone Files once, using a file transfer or your own download. Choose **Import original GGUF**. The file is processed locally and is not uploaded to the website.
3. Wait for **Original E4 verified and saved**. Tap **Start saved E4** and wait for **E4 is ready**. Saving and engine startup are separate steps.
4. Enable airplane mode, close and reopen the installed app, then tap **Start saved E4**. Ask a new question. The validation report must show a completed answer with `offline: true`.

The deployed validation page includes the engine but does not publicly host your research weights. Importing uses the already downloaded file; no second internet download is performed. A direct remote GGUF download can be configured later for a host you choose.

## Storage and limitations

The original GGUF is streamed into OPFS, separately from the service worker's small app/engine cache. A verified receipt tied to the file's size and modification time allows restart without rehashing or fetching it again. A different or incomplete model cannot become ready. No automatic reload is used during setup or inference.

Allow room for the 4.68 GB model, the engine, and the original Files copy during import. The app requests persistent storage, but Safari controls whether it is granted. Clearing website data or OS eviction removes the saved model; no web app can promise permanent storage regardless of device settings. Engine updates do not delete the model directory.

A 7B model also needs substantial working memory beyond its file size. The desktop test took about **83 seconds to reopen and become ready offline**, then **65 seconds** to answer a short R request. An iPhone may be slower or terminate the page under memory pressure. This build reports failures rather than silently switching models. If the target iPhone cannot hold E4, the next option is native iOS inference with the same GGUF, or a separately evaluated compression/distillation of your fine-tune; neither is implemented here.

See [the recorded results](../../reports/e4-validation-2026-12-16.md). Run `npm.cmd run test:e4` for download, integrity, resume, and reuse regression checks.
