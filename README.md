# AfriLearn

**Learning that goes wherever you go.**

AfriLearn is an AI-powered learning assistant designed for primary school students aged 6–12 in Africa. Built around a large-parameter Qwen model, it is intended to run completely offline and provide curriculum-aligned practice questions, instant feedback, and progress tracking.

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

## Current front page

- A near-black display with warm white type and a soft lime accent.
- The supplied logo and full-screen `use this.mp4` opening background.
- The other three videos behind later sections, each at **50% opacity**.
- Both supplied JPGs displayed flat, without frames, shadows, rounded corners, or cropping.
- Minimal informational copy, smooth anchor scrolling, and subtle scroll reveals.
- Responsive navigation, keyboard focus states, and a global motion pause control.
- Reduced-motion support and videos that pause when off screen or when the tab is hidden.
- Local assets and system fonts, with no external libraries, trackers, or font requests.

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

The implemented page follows this direction with discovery, learning, offline access, purpose, and closing sections.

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
├── package.json     # Development, build, preview, and syntax check commands
├── scripts/
│   ├── serve.mjs    # Local server with video byte-range support
│   └── build.mjs    # Copies the production site into dist/
├── public/
│   └── assets/       # Supplied images, videos, and other static media
└── README.md        # Product overview and development instructions
```

## Development roadmap

1. Refine the front page as the visual direction evolves.
2. Define supported devices, curricula, languages, and the Qwen model.
3. Implement and validate the offline learning assistant.
# wizard-Page
