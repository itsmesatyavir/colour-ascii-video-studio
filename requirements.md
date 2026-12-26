# Requirements

## Product
Create a responsive static web app named **Colour ASCII Video Studio**. It converts a locally selected video into a coloured ASCII-art video entirely in the browser and is suitable for GitHub Pages hosting.

## User experience
The app should feel like a compact mobile-first creative tool. It needs a branded header, local video picker, four adjustable controls, a preview canvas, conversion progress, stop control, and download/share actions for the rendered video.

## Core behavior
Users can choose a video from their device, preview the current frame, adjust ASCII detail, saturation boost, brightness boost, and background glow, then start and stop an on-device conversion and recording process. The rendered output is recorded from a canvas using MediaRecorder when supported, then can be downloaded or shared through the browser. If native browser decoding fails, the app must automatically load FFmpeg WebAssembly and transcode the source into a browser-compatible H.264/AAC MP4 locally before continuing.

## Persistence and privacy
Only the four slider preferences are persisted in browser localStorage under a versioned key. Video files, blobs, generated output, and FFmpeg intermediate files remain in the browser and are never uploaded. The UI must clearly communicate the local-only behavior and warn that the first fallback transcode downloads a large WASM core.

## Constraints
Use plain static HTML, CSS, and JavaScript with no backend, database, authentication, external packages, or paid storage. It must run from GitHub Pages and gracefully explain unsupported browser capabilities.

## Server mode (Vercel) — added later
A second page, `server.html`, offers a serverless flow on Vercel: the user picks a video, it uploads to Vercel Blob automatically, `api/process.js` converts it to a colour ASCII MP4 and the page shows a Download button with a preview as soon as the file is ready. No database is used; the uploaded source is deleted after processing. The on-device page remains the default at `/`.
