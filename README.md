# AfriLearn

AfriLearn is an AI-powered learning assistant for primary school students in Africa. The product is designed around offline, curriculum-aligned practice, instant feedback, and progress tracking with a Qwen model.

This repository contains the dark informational website, a combined Blog & Discussion page, live Voices, and the Firebase-backed community API. Voices and Blog & Discussion share the same saved comments. The website's community features use the internet; they are separate from the offline learning assistant.

## Original E4 validation

The separate [`experiments/e4/`](experiments/e4/README.md) build tests the original 4.68 GB AfriLearn E4 GGUF using a locally bundled Safari compatibility engine. It is served at `/e4-test/`; the GGUF itself remains outside Git and the public build. See the [recorded offline inference results](reports/e4-validation-2026-12-16.md). Physical iPhone validation is pending. The production `/app/` model is unchanged.

## Run locally

Requires Node.js 20 or later.

1. Install dependencies with `npm install` (`npm.cmd install` in Windows PowerShell).
2. Use `.env.example` as the configuration reference. Keep the downloaded Firebase Admin JSON outside the repository, and point `FIREBASE_SERVICE_ACCOUNT_PATH` in the ignored `.env` file to it.
3. Set a separate, random `BLOG_ADMIN_KEY`. Local private configuration has already been prepared without printing the key.
4. Run `npm.cmd run seed:community` once to migrate the four existing educator voices and their Blog article. This is idempotent and does not duplicate or overwrite existing records.
5. Run `npm.cmd run dev` and open http://localhost:5173.

The blog publishing form's **Admin key** is the value of `BLOG_ADMIN_KEY` in your private `.env`. Never enter the Firebase service-account JSON or private key into that form.

## Firebase and live updates

The existing Blog page now includes the general discussion form and feed. A single **Blog & Discussion** navigation item opens it. Individual articles keep their own linked comment threads. The old `/discussion` and `/discussion.html` addresses redirect to `/blog.html` for compatibility.

The homepage **Voices** cards load the same comment data as the Blog discussion, including comments posted on individual articles. Both views receive the same live notifications. Firebase Admin, its service-account credential, and the publishing secret remain on the server. The separate `/app/` pilot retains its supplied public Firebase client configuration for account sign-in; it does not use the Admin credential.

The initial migration reuses Joyce, Mrs Adeolu, Gloria and Lola's existing homepage content. It creates one Blog article, **Voices from educators**, and links those four comments to it, so the existing content is counted by the backend. It does not import the old generated comment-preview dataset. A migration marker prevents duplicates and prevents deliberately deleted content from being recreated on future runs.

- Blog posts are stored in `blog_posts`.
- Comments are stored in `discussion_comments`; a comment can belong to a blog post or the general discussion.
- Each write atomically updates a revision document at `community_meta/live`.
- `/api/live` watches this revision with a Firestore snapshot listener and sends change notifications to open pages using Server-Sent Events.
- The browser reloads the relevant data without rebuilding unchanged comment forms, clearing drafts, or changing the page layout.
- Streams reconnect automatically, stop in hidden tabs, and resume when visible. A 15-second fallback refresh is used when streaming is unavailable.
- The live stream renews after 45 seconds; Vercel's function limit for that endpoint is configured to 60 seconds.

Create the default Cloud Firestore database in the Firebase project. Production-mode client rules can remain closed: all database access goes through the authenticated server, so no public Firestore rules are required.

Without Firebase credentials, local development uses ignored `data/community.json`. Vercel does not silently fall back to filesystem storage: missing cloud configuration returns an unavailable response.

## Deploy to Vercel

Commit the source, `api/`, `scripts/`, `public/`, `package-lock.json`, and `vercel.json`. Keep `.env`, private JSON keys, and `dist/` out of Git.

The easiest setup is to import one private environment file. It has already been generated locally at `secrets/vercel.env`. To regenerate it after changing the service-account file or publishing key, run:

```powershell
npm.cmd run setup:vercel
```

This reads the credential from the existing private local configuration, validates the private key, and writes two single-line values. It does not print secrets. If the key is stored elsewhere, use `npm.cmd run setup:vercel -- --key "C:/path/to/firebase-adminsdk.json"`.

1. Open the Vercel project, then **Settings → Environment Variables → Import .env**.
2. Select `secrets/vercel.env`. Select the generated `.env` file, not the downloaded Firebase JSON.
3. Apply it to **Production** and any **Preview** environment that needs this backend. Mark the values as **Secret**.
4. Save and redeploy the latest source commit.
5. Open `/api/health` on the new deployment. A working setup returns HTTP 200 with `ok: true`, `storage: "firebase"`, and `publishingConfigured: true`.

The generated file contains:

| Variable | Private value |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | The validated Firebase Admin credential encoded as one line. |
| `BLOG_ADMIN_KEY` | Your separate publishing secret from the local private `.env`. |

Base64 is encoding, not encryption: `secrets/vercel.env` remains a private credential file. The entire `secrets/` directory is excluded from Git and Vercel source uploads. Only import it into Vercel's private Environment Variables settings.

The generated BASE64 setting takes precedence over an older, failed `FIREBASE_SERVICE_ACCOUNT_JSON` setting. You may remove that obsolete setting after importing. Existing raw JSON, separate project/email/private-key variables, and local file configuration remain supported. The Windows-only `FIREBASE_SERVICE_ACCOUNT_PATH` must not be used as a path on Vercel.

Keep the Root Directory at the repository folder containing `package.json` and `vercel.json`. The configuration selects framework **Other**, installs dependencies, runs `npm run build`, serves static output from `dist/`, and deploys the server functions from `api/`. Server-side environment variables are not part of the static frontend.

## Private credential protection

- The original service-account JSON stays outside the workspace.
- The generated Vercel import file stays in the ignored `secrets/` directory and is never copied into `dist/`.
- `.gitignore` excludes environment files, Admin SDK JSON files, private key files, and private credential directories.
- `.vercelignore` also excludes these from CLI source uploads.
- `npm run check` scans Git candidates and public assets for private credential material without printing secret values.
- The build rejects private files in `public/` and recreates `dist/` so stale files cannot be carried into a deployment.
- API responses never return service-account credentials or the publishing key.

## API

| Endpoint | Methods | Purpose |
| --- | --- | --- |
| `/api/blogs` | GET | List posts, or retrieve a post using `?slug=...`. |
| `/api/blogs` | POST, DELETE | Publish or remove a post using the `x-admin-key` header. |
| `/api/discussions` | GET | List comments, optionally filtered by `?postId=...`. |
| `/api/discussions` | POST | Submit a validated comment. |
| `/api/live` | GET | Stream community change notifications. |
| `/api/health` | GET | Check database access and publishing configuration without returning credential values. |

Blog writes require the publishing secret. Anonymous comments have field validation, body-size limits, a honeypot, and a basic per-process submission limit. User-generated text is rendered as text, not HTML.

## Media and downloads

The existing structure, typography, navigation, forms, and background videos are retained. The homepage keeps its original flat pictures:

- `public/assets/displayed on web.jpg`: discovery section.
- `public/assets/🤖 AI Meets Humanity _ The Future of Machine Learning Technology.jpg`: purpose section.

The new `public/assets/download.jpg` and `public/assets/Education for All.jpg` pictures are displayed flat on the combined Blog & Discussion page.

The hero uses `use this.mp4`. The learning, offline, and closing backgrounds retain `2 page.mp4`, `3 page.mp4`, and `5713471e5626bb14eac90dda032be856.mp4`, with supporting videos at 50% opacity. Reduced motion and independent background-video controls remain available.

The download section offers the supplied **AfriLearn Lite 0.5.0 Windows x64 installer** (1.13 GB), **AfriLearn Android APK** (325.6 MB), and **iPhone / iPad web app**. The installers are hosted as public [GitHub release assets](https://github.com/medikalshop9-cell/wizard-Page/releases/tag/afrilearn-downloads-2026-12-16), keeping large binaries outside the website repository and Vercel build.

- `/downloads/AfriLearn-Lite-0.5.0-x64-setup.exe` redirects to the new Windows installer.
- `/downloads/AfriLearn-Android.apk` redirects to the Android package.
- The old `/downloads/AfriLearn-Research-0.3.0-x64-setup.exe` and `/downloads/AfriLearn_Complete_Setup.exe` addresses also redirect to the new Windows installer.

The local preview uses the same download redirects as Vercel. The original files in Downloads are retained; installers are never executed by the website build. This update does not publish the separate, previously discussed full offline model archive.

All 19 files from the supplied `AFRILEARN_FIREBASE_PILOT/web` folder were imported into `public/app/` with their relative paths. Account and model-loading fixes update these files and add `model-loader.js`. The build copies them to `dist/app/`, and the HTTPS deployment serves them at `/app/`. The `/app` address redirects to `/app/` so relative assets, the manifest, and the service worker resolve within that directory. The service worker has its default `/app/` scope and cannot control the marketing homepage.

On iPhone or iPad, open `/app/` in Safari and use **Share → Add to Home Screen**. The supplied application's features, account settings, and notices are preserved. Physical iPhone installation and model execution require device testing; publishing these files does not establish device compatibility.

## Build and verification

`npm.cmd run check` checks JavaScript and private-file exclusion.

`npm.cmd test` tests publishing authorization, comments, links, persistence after restart, two-client live notifications, and private endpoint protection using an isolated local store.

For a real Firebase integration test, set `AFRILEARN_TEST_FIREBASE=1` before running the tests. It uses unique `qa_...` collection names and removes only its own temporary documents; it does not publish test content to the real blog or discussion.

Also set `AFRILEARN_TEST_BASE64=1` to test using only the generated Vercel credential value, with the local key path disabled. This includes a real database health check and verifies compatibility with an older failed JSON setting.

`npm.cmd run build` creates the deployment output. `npm.cmd run preview` serves that output locally with the API available.

# wizard-Page

## Offline learning app

The web app now follows the local phone-account flow in the supplied native source. Create an account with a phone number and a local password (8 or more characters), or continue as guest. Phone numbers identify profiles saved on this device; this is not SMS verification or a cloud account. Email, Firebase Authentication, and email verification are no longer part of the learning app entry flow. The marketing site's live community backend is unchanged.

Local profiles live in IndexedDB. Passwords derive a non-extractable AES-256-GCM key using PBKDF2-SHA-256 (600,000 iterations); saved chats and practice records are encrypted with fresh random IVs. Passwords are not stored. Optional one-tap login retains a CryptoKey on the device, so anyone using that browser can open a remembered profile. A signed-in profile saves and restores chats and practice locally; guest learning remains temporary. Profiles do not sync across devices, and a forgotten local password cannot be reset by email.

### One initial connection

Open the learning app over HTTPS. Use **Download for offline use** once. The app saves its complete interface and CPU engine (about 12 MB), then streams the pinned Phone 135M model and tokenizer (about 140 MB) into browser storage. Completed matching model files from earlier downloads are reused. The download worker exits before model startup. A one-token inference check must succeed before the app says Ready to chat. Setup separately reports **AI model: saved** and **Offline app: saved**.

Phone inference uses a local Transformers.js 3.8.1 bundle and CPU-only ONNX Runtime, with no runtime CDN import. The app's JavaScript, engine factory and WebAssembly binary are included in the service worker's offline manifest. Core app files use cache-first responses, including navigation, so reopening does not wait for a server. Model startup is cached-only. CPU memory arenas and memory-pattern preallocation are disabled for the phone model, and context/output limits remain short. Desktop alternative models are optional and require their own downloads; their offline behavior has not been established.

After installation, close/reopen, sign in and chat using the same browser or installed app without internet. On iPhone, add the app to the Home Screen before doing the model download inside that installed app. Browser and installed-app storage can be separate. Clearing website data, changing browser/origin, or browser storage eviction removes local files and profiles. Setup checks real storage; it never trusts a localStorage downloaded flag or repeatedly downloads after an interrupted startup.

Send opens setup when needed and keeps the question until AI starts. Answers stream into one message. Startup/generation timeouts restore an actionable button and preserve the draft. A previously Ready model can restart automatically only while its actual offline package remains saved. The visible build label is **Offline setup · update 15**.

### Validation and hosting

All 42 tests pass, covering local account creation/login, encryption, saved workspaces, incomplete downloads, actual cache entries, model warm-up, and loading every app/runtime dependency with all network calls rejected. Browser testing also reopens and generates answers with the app server stopped. In native Chrome with Network set to Offline and HTTP cache disabled, the app reopened, created a phone profile, started AI, answered, and restored the profile/chat after another reload, with 0 bytes transferred over the network. Physical iPhone execution remains a separate device test.

The Firebase pilot preview was found serving a 12-file older build and has now been updated to this offline phone build at both its root and /app/. Its existing preview expiration is unchanged. Future Git pushes update Vercel; Firebase previews require a separate deployment. Permanent production app: https://afrilearn-sigma.vercel.app/app/ . A complete web-folder ZIP is also saved as Downloads/AFRILEARN_OFFLINE_WEB_FIXED_15.zip.

The legacy standalone account-action page is retained only for existing Firebase email links. Its configuration and email-template limitations do not gate local learning profiles.
