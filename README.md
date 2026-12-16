# AfriLearn

AfriLearn is an AI-powered learning assistant for primary school students in Africa. The product is designed around offline, curriculum-aligned practice, instant feedback, and progress tracking with a Qwen model.

This repository contains the dark informational website, a combined Blog & Discussion page, live Voices, and the Firebase-backed community API. Voices and Blog & Discussion share the same saved comments. The website's community features use the internet; they are separate from the offline learning assistant.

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

## Web app accounts and model loading

The live domain `afrilearn-sigma.vercel.app` is authorized in Firebase Authentication. New passwords require at least 12 characters; the form explains validation errors, account creation, and email verification separately. Users can resend verification or request a password reset. Verification is still required before entering a signed-in session, and account passwords are never stored by the app.

The app remembers AI preferences and setup state in localStorage, while model files live in the browser's separate Transformers.js cache. LocalStorage is never used as proof that the files were downloaded. Send stays actionable: it opens setup when AI is missing, starts saved AI when available, and keeps the typed question until a one-token startup check succeeds. It is disabled only while an answer is being generated. Desktop automatic GPU loading can fall back to CPU. Cancelling setup keeps completed model files. Browser cache eviction or unavailable storage can still require downloading missing files again.

## iPhone memory and email-link fixes

Phones now show one setup button, without model, CPU/GPU or quantization choices. The fixed Phone 135M model (SmolLM2, about 140 MB including tokenizer files) runs on CPU using pinned Transformers.js 3.8.1; other desktop models retain 4.3.2. Setup shows separate Not downloaded, Download incomplete, Downloading, Downloaded, Starting and Ready states. It checks every required cache entry and its recorded size, streams missing files into storage in a dedicated download worker, and confirms the saved files before showing 100%. The download worker is then stopped before model startup. Existing matching files are reused. Startup uses cached-only model loading, so restarting AI cannot silently download its weights again.

Old mobile selections are migrated to Phone without automatically downloading. Interrupted startup requires a manual retry; only a previously Ready model with saved files may restart automatically. Phone conversations use a shorter context and output limit, and answers stream into one message. A stalled startup or answer restores an actionable Send button and preserves the draft. The app shell is version `v14-simple-setup`, visible as “Simple setup · update 14” in AI setup. Browser tests cover setup, real CPU answers and reuse after refresh; physical iPhone execution still needs testing on the target device.

Successful verification requests now show a focused green “Verification link sent” confirmation. The standalone `/app/account-action.html` page can verify email, reset passwords, recover email changes, and accept a pasted email link from this Firebase project. It uses Firebase Authentication directly and never opens the original Firebase Hosting link. Action URLs are not logged or stored in localStorage; the page uses no-store and no-referrer headers and ignores external continue URLs.

The default Firebase Hosting action domain timed out during investigation while the Vercel site was reachable. Firebase rejected sender, subject, and email-template edits through its API with `EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED`, and its console explicitly reported that template updates are unavailable for this project and require Firebase Support. The sender name and project-wide email callback have therefore not been changed. After that restriction is lifted, set sender name to AfriLearn and customize the email action URL to `https://afrilearn-sigma.vercel.app/app/account-action.html`. Until then, users can paste the existing email link into the standalone page using the app’s email-link help link. Removing the actual firebaseapp.com sender address additionally requires a verified custom email domain.
