# Server mode on Vercel (upload → process → download link)

This repo contains a complete Vercel deployment:

| File | Job |
| --- | --- |
| `server.html` + `server.js` | Page where the user picks a video. Upload and processing start automatically, then a Download button appears. |
| `api/blob-upload.js` | Gives the browser a short-lived token so the video goes straight to Vercel Blob (bypasses the 4.5 MB request limit). |
| `api/process.js` | Downloads the video to `/tmp`, converts it with `lib/ascii.js`, uploads the MP4 back to Blob and streams the download link to the page. |
| `lib/ascii.js` | ffmpeg decode → colour ASCII cells → H.264 MP4 with the original audio. |
| `vercel.json` | 300 s max duration for `/api/process`. |

No database is used. The uploaded source file is deleted from Blob right after processing; only the finished ASCII MP4 stays there as the download link.

## One-time setup (free Hobby plan works)

1. Push this repo to GitHub (it already lives there via Manus/GitHub).
2. Go to https://vercel.com/new → **Import** the repository → framework preset **Other** → root directory `/` → **Deploy**. No build command is needed (the site is plain HTML/JS).
3. In the Vercel project open **Storage** → **Create** → **Blob** → name it anything (e.g. `ascii`) → Create.
4. Blob automatically adds the `BLOB_READ_WRITE_TOKEN` environment variable. Redeploy once (Deployments → ⋯ → Redeploy) so the functions pick it up.
5. Open `https://<your-project>.vercel.app/server.html` on your phone and upload a video.

## Limits (Hobby plan)

- 200 MB upload, 3 minutes of video, 180 ASCII columns (same as the reference tool), max 30 fps.
- Processing takes about 5–15 s for a 15–30 s clip; the function allows up to 300 s.
- Blob free tier is 1 GB total storage; delete old outputs from Vercel → Storage → Blob if it fills up.

## Local test of the renderer

```bash
npm install
node -e "require('./lib/ascii').convertToAscii('input.mp4','out.mp4',{onProgress:p=>console.log(p)}).then(console.log)"
```

`server.html` on the Manus-hosted site (ascii.manus.space) is only a static page and will show an error, because `/api` routes exist only on the Vercel deployment.
