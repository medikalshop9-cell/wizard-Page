# AfriLearn E4 web app

The main app uses the original AfriLearn E4 GGUF and a completely local wllama Safari compatibility engine. Open `/app/` in Safari, add it to Home Screen first, then open the installed app and choose **Download for offline use**. E4 downloads automatically into OPFS; no manual file import is needed. Wait for full-file SHA-256 verification and a real inference check before Ready appears. Future startups use the verified local File with no download URL.

E4 is 4,683,073,472 bytes; SHA-256 is `982914e103bf0d6969378253c18785744db27c1392e3e725f4c9740fc1963d11`. The original weights are unchanged. Release assets hold five contiguous byte ranges, and the app's same-origin `/api/e4-model` endpoint delivers bounded chunks. Completed chunks survive interruption. The full model and engine are saved separately. The app does not reload to finish a model download and never silently switches models.

Use `npm.cmd run dev` from the repository root for a local preview with the required isolation headers and model API. A plain Python static server lacks those headers and the download API. On other hosts, preserve COOP `same-origin`, COEP `require-corp`, MIME types, and the fixed model transport. The service worker caches the whole local engine, including the Asyncify WASM; it does not cache model API responses or clear OPFS on updates.

Local phone/password profiles and encrypted learning history work without SMS, email, or an online sign-in service. Guest chats stay in the session. The learning app makes no cloud inference calls. Old generic-model caches are not treated as E4 or automatically deleted.

After setup, enable airplane mode and reopen the same installed app. Start AI and ask a new question. Browser/installed-app storage can differ; changing origins, clearing website data, or storage eviction removes saved data. Persistent storage is requested where supported; browsers decide whether to grant it.

Physical iPhone stability remains unverified. A 7B model needs substantial working memory beyond its saved size; a device can run out of memory even after a successful download. Errors preserve the model and keep retry controls available. The original export is not replaced with a smaller pretrained model.
