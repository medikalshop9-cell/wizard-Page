// Shared by the page and classic service worker. Keep this version in the UI.
(function (root) {
  root.AfriOffline = Object.freeze({
    version: '15', cache: 'afrilearn-pilot-offline-v15-phone-r3',
    assets: [
      './', './index.html', './style.css', './app.js', './chat.js', './format.js',
      './quiz-core.js', './wizard.js', './model-options.js', './chat-worker.js',
      './model-loader.js', './model-files.js', './download-worker.js',
      './offline.js', './offline-manifest.js', './local-accounts.js', './local-vault.js',
      './manifest.webmanifest', './logo.png', './onboarding.js',
      './icon-192.png', './icon-512.png',
      './vendor/phone/transformers.web.min.js', './vendor/phone/ort.wasm.min.mjs',
      './vendor/phone/ort-wasm-simd-threaded.mjs', './vendor/phone/ort-wasm-simd-threaded.wasm',
    ],
  });
})(globalThis);
