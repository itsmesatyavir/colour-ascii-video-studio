# Colour ASCII Video Studio

Convert any video into a colourful ASCII video with the original audio.

- **Server mode** (`/`): upload a video, a Vercel serverless function renders it (ffmpeg + @napi-rs/canvas) and you get a ready MP4 download link.
- **On-device mode** (`/local.html`): renders live in the browser, with FFmpeg WebAssembly fallback for unsupported formats.

Tune columns, saturation, brightness, glow and the character style (Classic ` .:-=+*cs#%@`, Blocks ` ░▒▓█`, Mixed, Compact).

## Live
https://asciicolourstudio.vercel.app

## Run / deploy
See [VERCEL_DEPLOY.md](VERCEL_DEPLOY.md). Requires a Vercel account with Blob storage connected (free Hobby plan is enough).

## Made by
- YouTube: [@ForestArmy](https://www.youtube.com/@ForestArmy)
- Telegram: [t.me/ForestArmy](https://t.me/ForestArmy)
- GitHub: [itsmesatyavir](https://github.com/itsmesatyavir)
