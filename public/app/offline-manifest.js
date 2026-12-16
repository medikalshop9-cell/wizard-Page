// Shared by the page and classic service worker. Keep this version in the UI.
(function (root) {
  root.AfriOffline = Object.freeze({
    version: '16', cache: 'afrilearn-pilot-offline-v16-e4-r2',
    assets: [
      './', './index.html', './style.css', './app.js', './chat.js', './format.js',
      './quiz-core.js', './wizard.js', './model-options.js', './chat-worker.js',
      './download-worker.js', './e4/model.js', './e4/storage.js', './e4/download.js', './e4/runtime.js', './e4/engine.js',
      './offline.js', './offline-manifest.js', './local-accounts.js', './local-vault.js',
      './manifest.webmanifest', './logo.png', './onboarding.js',
      './icon-192.png', './icon-512.png',
      './e4/vendor/wllama.js', './e4/vendor/wllama-compat.wasm', './e4/vendor/sha256.js',
    ],
  });
})(globalThis);
