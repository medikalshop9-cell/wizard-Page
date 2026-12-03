# AfriLearn

**Learning that goes wherever you go.**

AfriLearn is an AI-powered learning assistant designed for primary school students in Africa. Built around a large-parameter Qwen model, it is intended to run completely offline and provide curriculum-aligned practice questions, instant feedback, and progress tracking.

The goal is to improve learning outcomes and reduce educational inequality by making learning support available without a continuous internet connection.

## Project status

The informational front page is implemented in HTML, CSS, and JavaScript. The learning assistant, Qwen integration, and offline inference are future development milestones.

## Run locally

Requires Node.js 20 or later. No dependency installation is needed.

```sh
node scripts/serve.mjs
```

Open **http://localhost:5173**. Stop the server with `Ctrl+C`.

To create and preview the production output:

```sh
node scripts/build.mjs
node scripts/serve.mjs --dir dist
```

The equivalent npm scripts are `npm run dev`, `npm run build`, and `npm run preview`. In Windows PowerShell, use `npm.cmd` if script execution policy prevents running `npm`.

Run JavaScript syntax checks with `npm.cmd run check`.

## Deploy to Vercel

`vercel.json` configures this as a static site with framework preset **Other**, build command **npm run build**, and output directory **dist**. No dependency installation is required. Vercel builds `dist/` from the committed source; do not commit `dist/` itself.

The Vercel project's Root Directory must point to the repository folder containing `package.json`, `index.html`, and `vercel.json`. Do not select `public/` or `dist/` as the Root Directory.

The current local Git history contains only `README.md`. The page files, scripts, assets, and installer must also be committed and pushed:

```sh
git add .
git commit -m "Build AfriLearn website and configure Vercel"
git push origin main
```

Then deploy the latest `main` commit in Vercel. A deployment of the README-only commit cannot contain the webpage. All referenced media is copied to `dist/assets/`, and the installer is copied to `dist/downloads/`. Vercel serves the installer with an attachment header configured in `vercel.json`.

The build checks local resources before copying files and fails with the missing filename if an image, video, stylesheet, script, or installer was omitted.

## Current front page

- A near-black display with warm white type and a soft lime accent.
- The supplied logo and full-screen `use this.mp4` opening background.
- The other three videos behind later sections, each at **50% opacity**.
- Both supplied JPGs displayed flat, without frames, shadows, rounded corners, or cropping.
- Minimal informational copy, smooth anchor scrolling, and subtle scroll reveals.
- Responsive navigation, keyboard focus states, and a background-motion pause control.
- Reduced-motion support and videos that pause when off screen or when the tab is hidden.
- A rotating wall of 120 explicitly fictional comment previews, with names, organisations, roles, and countries.
- Previous/next controls and motion pause controls. Comment rotation also pauses on hover, keyboard focus, and when off screen.
- Direct Windows installer downloads in the header, mobile menu, and closing section.
- An Instagram social link in the footer: [@afri.learn](https://www.instagram.com/afri.learn?dmpr=NTdpNHRmNTNxZWlm).
- Local assets and system fonts, with no external libraries, trackers, or font requests.

## Comments and downloads

`comments.js` contains 120 fictional design-preview comments from imagined teachers, students, education coordinators, developers, and community friends. They cover Ghana, the US, the UK, Canada, Nigeria, Kenya, and other countries. One visible section-level disclosure identifies the comments, names, organisations, and experiences as invented previews. The individual cards show the name, affiliation, and comment without repeated badges.

The wall displays six comments on desktop, four on tablet, and two on mobile. It advances every eight seconds when visible and unpaused, using a gentle fade. Reduced-motion preferences disable automatic rotation by default. The wall's pause button controls only comments. The floating pause button controls background videos independently, so browsing or pausing comments does not stop a background video.

The supplied installer is copied into `public/downloads/AfriLearn_Complete_Setup.exe` and included in `dist/downloads/` by the build. The local server serves it as an attachment; the site's download links point to this bundled file. The installer was copied without execution, and its SHA-256 was checked against the supplied source.

## Planned learning experience

- **Curriculum-aligned practice:** questions suited to a student's level and the selected local curriculum.
- **Instant feedback:** clear, age-appropriate explanations that help students learn from mistakes.
- **Progress tracking:** a simple view of completed practice and learning progress.
- **Offline access:** learning, feedback, and saved progress available locally after installation and content setup.

The specific Qwen model, supported devices, subjects, languages, and curricula will be defined as development progresses. Device requirements and offline performance must be validated before launch.

## Website front-page direction

A visual, welcoming front page with minimal text, clear navigation, and generous space. Images and video will carry much of the story, supported by short headings and purposeful calls to action.

### Proposed sections

| Section | Purpose | Visual direction |
| --- | --- | --- |
| Hero | Introduce AfriLearn with one short statement and a clear next step. | Full-width background image or video. |
| Learning experience | Show practice questions and instant feedback. | Flat, inline pictures or interface previews. |
| Learn offline | Explain access without a continuous connection. | Background media with a short text overlay. |
| See progress | Introduce progress tracking. | Flat, inline image or interface preview. |
| Closing | Leave a clear invitation to take the next step. | Simple composition and a concise call to action. |

The implemented page follows this direction with discovery, learning, offline access, purpose, illustrative voices, and download sections.

### Motion and interaction

- Smooth scrolling between page sections.
- Subtle fade and slide transitions as content enters view.
- Gentle hover and focus effects on interactive elements.
- Respect reduced-motion preferences and keep navigation usable without animation.
- Keep content readable and available if animations or media fail to load.

### Images and video

Media is stored in `public/assets/`. The supplied original files are preserved. `logo-mark.png` is a small, trimmed derivative of `logo.png` used for the navigation, footer, and favicon.

| Asset | Placement |
| --- | --- |
| `use this.mp4` | Hero background |
| `2 page.mp4` | Learning experience background, 50% opacity |
| `3 page.mp4` | Offline section background, 50% opacity |
| `5713471e5626bb14eac90dda032be856.mp4` | Closing background, 50% opacity |
| `displayed on web.jpg` | Flat discovery picture |
| `🤖 AI Meets Humanity _ The Future of Machine Learning Technology.jpg` | Flat purpose picture |

- Use muted background video with a visible pause control when it autoplays.
- Provide image fallbacks, readable overlays, and descriptive alternative text for meaningful images.
- Compress media, use responsive image sizes, and defer loading media below the first screen.
- Keep essential text and controls separate from background media.
- Bundle essential assets locally wherever offline access is required.

### Layout and accessibility

- Responsive layouts for mobile, tablet, and desktop.
- Short, readable copy and clear visual hierarchy.
- Accessible contrast, visible keyboard focus, and large touch targets.
- A consistent visual system using system fonts and a restrained dark palette.

## Offline scope

The front page introduces AfriLearn. The offline learning assistant is a separate implementation milestone that requires local model inference, curriculum content, and local progress storage. A marketing page alone does not deliver the offline learning experience.

Children's learning data should remain local by default. Any future sharing or synchronization features will need a clear purpose and appropriate consent.

## Repository structure

```text
afrilearn web/
├── index.html       # Page structure and informational content
├── styles.css       # Dark styling, responsive layouts, and transitions
├── app.js           # Navigation, scroll reveals, and video playback
├── comments.js      # Clearly labelled fictional comment-preview content
├── package.json     # Development, build, preview, and syntax check commands
├── vercel.json      # Static build output and installer download headers
├── scripts/
│   ├── serve.mjs    # Local server with video byte-range support
│   └── build.mjs    # Copies the production site into dist/
├── public/
│   ├── assets/      # Supplied images, videos, and other static media
│   └── downloads/   # Supplied Windows installer
└── README.md        # Product overview and development instructions
```

## Development roadmap

1. Refine the front page as the visual direction evolves.
2. Define supported devices, curricula, languages, and the Qwen model.
3. Implement and validate the offline learning assistant.
# wizard-Page
