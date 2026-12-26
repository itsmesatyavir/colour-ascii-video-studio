# Colour ASCII Video Studio

A no-build static website that converts a local video into colourful ASCII art in the browser. It uses no database, backend, login, external package, or paid storage.

## Run locally

Open `index.html` in a modern browser, or serve the folder with any static HTTP server. Camera or video decoding support varies by browser; Chrome, Edge, and Firefox are recommended.

## Publish with GitHub Pages

Upload the project files to a GitHub repository, keep `index.html` at the repository root, then open **Settings → Pages**. Select **Deploy from a branch**, choose the branch and `/ (root)` folder, and save. GitHub Pages will serve the static app.

All video frames are processed in the current browser tab. Only slider preferences are saved in localStorage under `colour-ascii-settings-v1`; selected videos and generated WebM files are not uploaded or stored remotely.
