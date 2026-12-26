# Architecture & Design

## Product direction
Colour ASCII Video Studio is a private, on-device creative utility for turning phone videos into vivid ASCII output. It favors immediate feedback, tactile controls, and a studio-like dark canvas.

## Design system
- **Design movement:** Neon utility / creative-coding interface.
- **Core principles:** Fast setup, high contrast, visible processing state, and no-cloud privacy.
- **Color philosophy:** Deep midnight surfaces keep the rendered canvas dominant. Cyan communicates active controls and technical precision; violet adds creative energy; green means export-ready; red is reserved for stopping work.
- **Layout paradigm:** A narrow studio column with a prominent control deck above the preview stage. On wider screens, the header and preview have more breathing room without turning the tool into a dense dashboard.
- **Signature elements:** Gradient wordmark, dashed cyan upload dock, and a glowing progress rail.
- **Interaction philosophy:** Every control updates its value immediately and saves its preference locally. Potentially expensive conversion is explicit and interruptible.
- **Animation:** Small press feedback, progress transitions, and a gentle preview glow. Respect `prefers-reduced-motion`.
- **Typography system:** System sans for readable UI copy and monospace for the rendered ASCII canvas and compact metadata.
- **Brand essence:** A private pocket studio for colourful ASCII motion. Personality: vivid, technical, approachable.
- **Brand voice:** Short, direct, reassuring. Example lines: “Your video stays on this device.” and “Tune the look, then make it move.”
- **Wordmark & logo:** A cyan terminal cursor inside a rounded square followed by “Colour ASCII Video Studio”.
- **Signature brand color:** Electric cyan `#00e5ff`.

## Technical architecture
The project is a no-build static site with `index.html`, `styles.css`, `app.js`, and `public/manus-routes.json`. The selected video is represented by a temporary object URL. A hidden source video is sampled into a small canvas, each pixel becomes an ASCII character on the output canvas, and `canvas.captureStream()` feeds `MediaRecorder` for export. `localStorage` key `colour-ascii-settings-v1` stores only slider values.

When the browser emits a decode error, `app.js` lazy-loads `@ffmpeg/ffmpeg` from jsDelivr, downloads the single-threaded `@ffmpeg/core` UMD/WASM files, writes the selected `File` into the in-browser FFmpeg filesystem, and runs a local H.264/AAC-compatible transcode. Small local `fetch`/Blob helpers avoid a second CDN utility dependency. The generated MP4 replaces the failed source through a new object URL. No server or database is involved. This is intentionally single-threaded for broad browser compatibility; large/long videos can exceed device memory or take substantial time.
