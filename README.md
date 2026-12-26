# Colour ASCII Video Studio

A no-build static website that converts a local video into colourful ASCII art in the browser. It uses no database, backend, login, external package, or paid storage.

## Run locally

Open `index.html` in a modern browser, or serve the folder with any static HTTP server. Camera or video decoding support varies by browser; Chrome, Edge, and Firefox are recommended.

## Publish with GitHub Pages

Upload the complete project folder—not only `index.html`—to a GitHub repository. Keep `index.html`, `styles.css`, `studio.js`, `814.ffmpeg.js`, and `favicon.svg` together in the repository root. The small `814.ffmpeg.js` file is the same-origin FFmpeg worker required by browser security. Then open **Settings → Pages**. Select **Deploy from a branch**, choose the branch and `/ (root)` folder, and save. GitHub Pages will serve the static app.

All video frames are processed in the current browser tab. FFmpeg is lazy-loaded only when native decoding fails. Its main script, worker, core JavaScript, and WASM binary are served from the same website origin, while normal browser HTTP caching makes later unsupported-video conversions faster. The first fallback can download roughly 30–35 MB and may take time on a phone. Only slider preferences are saved in localStorage under `colour-ascii-settings-v1`; selected videos, generated WebM files, and FFmpeg intermediate files are not uploaded or stored remotely.
