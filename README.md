# Colour ASCII Video Studio

A no-build static website that converts a local video into colourful ASCII art in the browser. It uses no database, backend, login, external package, or paid storage.

## Run locally

Open `index.html` in a modern browser, or serve the folder with any static HTTP server. Camera or video decoding support varies by browser; Chrome, Edge, and Firefox are recommended.

## Publish with GitHub Pages

Upload the complete project folder—not only `index.html`—to a GitHub repository. Keep `index.html`, `styles.css`, `app.js`, and `favicon.svg` together in the repository root. Then open **Settings → Pages**. Select **Deploy from a branch**, choose the branch and `/ (root)` folder, and save. GitHub Pages will serve the static app.

All video frames are processed in the current browser tab. If the browser cannot decode the selected file, the app automatically downloads the FFmpeg WebAssembly core from jsDelivr and transcodes the file locally to a browser-compatible H.264 MP4 before processing it. The first fallback can download roughly 30–35 MB and may take time on a phone; the core is normally cached afterward. Only slider preferences are saved in localStorage under `colour-ascii-settings-v1`; selected videos, generated WebM files, and FFmpeg intermediate files are not uploaded or stored remotely.
