"use strict";
/**
 * Colour ASCII renderer used by the serverless function.
 * Decodes a video with ffmpeg, turns every frame into coloured ASCII, and
 * encodes the result to H.264 MP4 with the original audio.
 */
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

const CHARSETS = {
  classic: " .:-=+*cs#%@",
  blocks: " ░▒▓█",
  mixed: " .:-=+*#░▒▓█",
  compact: " .-+*#%@"
};
const CHARS = CHARSETS.classic;
const CELL_WIDTH = 6;
const CELL_HEIGHT = 10;
const DEFAULT_COLS = 180;
const MIN_COLS = 20;
const MAX_COLS = 180;
const MAX_SECONDS = 180;
const FONT_FILE = path.join(__dirname, "fonts", "DejaVuSansMono-Bold.ttf");

function binaries() {
  const ffmpegPath = require("ffmpeg-static");
  let ffprobePath;
  try { ffprobePath = require("ffprobe-static").path; } catch (_) { ffprobePath = null; }
  return { ffmpegPath, ffprobePath };
}

function run(cmd, args, { onStdout, onStderr } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stderr = "";
    child.stdout.on("data", (chunk) => onStdout && onStdout(chunk));
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
      onStderr && onStderr(stderr);
    });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(stderr) : reject(new Error(`${path.basename(cmd)} exited with ${code}: ${stderr.slice(-600)}`))));
    run.child = child;
  });
}

async function probe(ffmpegPath, inputPath) {
  // ffmpeg prints stream info on stderr even with -f null.
  let info = "";
  try {
    await run(ffmpegPath, ["-hide_banner", "-i", inputPath], { onStderr: (s) => { info = s; } });
  } catch (_) { /* expected: no output specified */ }
  const video = /Video:.*?(\d{2,5})x(\d{2,5})/.exec(info);
  const fpsMatch = /,\s([\d.]+)\sfps/.exec(info);
  const durMatch = /Duration:\s(\d+):(\d+):([\d.]+)/.exec(info);
  if (!video) throw new Error("No video stream found in this file.");
  const duration = durMatch ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]) : MAX_SECONDS;
  return {
    width: Number(video[1]),
    height: Number(video[2]),
    fps: fpsMatch ? Math.min(30, Math.max(1, Number(fpsMatch[1]))) : 30,
    duration: Math.min(duration, MAX_SECONDS),
    hasAudio: /Stream .*Audio:/.test(info)
  };
}

let fontReady = false;
function buildAtlas(createCanvas, GlobalFonts, chars = CHARS) {
  if (!fontReady) {
    // Same font as the reference tool: DejaVu Sans Mono Bold at 10px.
    const ok = GlobalFonts.registerFromPath(FONT_FILE, "AsciiMono");
    fontReady = true;
    if (!ok && !fs.existsSync(FONT_FILE)) throw new Error("ASCII font file missing");
  }
  const atlas = [];
  const font = `${CELL_HEIGHT}px "AsciiMono"`;
  for (const ch of chars) {
    const canvas = createCanvas(CELL_WIDTH, CELL_HEIGHT);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, CELL_WIDTH, CELL_HEIGHT);
    ctx.font = font;
    ctx.textBaseline = "top";
    ctx.fillStyle = "#fff";
    ctx.fillText(ch, 0, -1);
    const data = ctx.getImageData(0, 0, CELL_WIDTH, CELL_HEIGHT).data;
    const mask = new Float32Array(CELL_WIDTH * CELL_HEIGHT);
    for (let i = 0; i < mask.length; i += 1) mask[i] = data[i * 4] / 255;
    atlas.push(mask);
  }
  return atlas;
}

function boostRgb(r, g, b, satMult, briMult) {
  const rf = r / 255, gf = g / 255, bf = b / 255;
  const max = Math.max(rf, gf, bf), min = Math.min(rf, gf, bf);
  const d = max - min;
  let h = 0;
  let s = max === 0 ? 0 : d / max;
  let v = max;
  if (d !== 0) {
    if (max === rf) h = (gf - bf) / d + (gf < bf ? 6 : 0);
    else if (max === gf) h = (bf - rf) / d + 2;
    else h = (rf - gf) / d + 4;
    h /= 6;
  }
  s = Math.min(1, s * satMult);
  v = Math.min(1, (v * 255 * briMult + 30) / 255);
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  let rr, gg, bb;
  switch (i % 6) {
    case 0: rr = v; gg = t; bb = p; break;
    case 1: rr = q; gg = v; bb = p; break;
    case 2: rr = p; gg = v; bb = t; break;
    case 3: rr = p; gg = q; bb = v; break;
    case 4: rr = t; gg = p; bb = v; break;
    default: rr = v; gg = p; bb = q;
  }
  return [Math.round(rr * 255), Math.round(gg * 255), Math.round(bb * 255)];
}

function renderCell(frame, cols, rows, out, outWidth, cellX, cellY, atlas, satMult, briMult, glow, charCount) {
  const index = (cellY * cols + cellX) * 3;
  const r = frame[index], g = frame[index + 1], b = frame[index + 2];
  const gray = 0.299 * r + 0.587 * g + 0.114 * b;
  const charIndex = Math.min(charCount - 1, Math.floor((gray / 256) * charCount));
  const [br, bg, bb] = boostRgb(r, g, b, satMult, briMult);
  const mask = atlas[charIndex];
  const baseX = cellX * CELL_WIDTH;
  const baseY = cellY * CELL_HEIGHT;
  const dimR = br * glow, dimG = bg * glow, dimB = bb * glow;
  for (let y = 0; y < CELL_HEIGHT; y += 1) {
    let offset = ((baseY + y) * outWidth + baseX) * 3;
    const maskRow = y * CELL_WIDTH;
    for (let x = 0; x < CELL_WIDTH; x += 1) {
      const m = mask[maskRow + x];
      out[offset] = dimR + (br - dimR) * m;
      out[offset + 1] = dimG + (bg - dimG) * m;
      out[offset + 2] = dimB + (bb - dimB) * m;
      offset += 3;
    }
  }
}

/**
 * @param {string} inputPath
 * @param {string} outputPath
 * @param {{cols?:number, sat?:number, bri?:number, glow?:number, onProgress?:(p:number)=>void}} options
 */
async function convertToAscii(inputPath, outputPath, options = {}) {
  const { createCanvas, GlobalFonts } = require("@napi-rs/canvas");
  const { ffmpegPath } = binaries();
  const cols = Math.max(MIN_COLS, Math.min(MAX_COLS, Number(options.cols) || DEFAULT_COLS));
  const sat = Number(options.sat) || 1.4;
  const bri = Number(options.bri) || 1.3;
  const glow = options.glow === undefined ? 0.3 : Math.max(0, Math.min(0.7, Number(options.glow)));
  const onProgress = options.onProgress || (() => {});

  const meta = await probe(ffmpegPath, inputPath);
  const rows = Math.max(1, Math.round(cols * (meta.height / meta.width) * (CELL_WIDTH / CELL_HEIGHT)));
  const outWidth = cols * CELL_WIDTH + ((cols * CELL_WIDTH) % 2);
  const outHeight = rows * CELL_HEIGHT + ((rows * CELL_HEIGHT) % 2);
  const charset = String(options.charset || "").toLowerCase();
  const chars = [...(CHARSETS[charset] || CHARS)];
  const atlas = buildAtlas(createCanvas, GlobalFonts, chars);
  const frameBytes = cols * rows * 3;
  const outBytes = outWidth * outHeight * 3;
  const totalFrames = Math.max(1, Math.round(meta.duration * meta.fps));

  const encoderArgs = [
    "-y", "-hide_banner", "-loglevel", "error",
    "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", `${outWidth}x${outHeight}`, "-r", String(meta.fps), "-i", "pipe:0",
    "-i", inputPath,
    "-map", "0:v:0"
  ];
  if (meta.hasAudio) encoderArgs.push("-map", "1:a:0?", "-c:a", "aac", "-b:a", "128k", "-shortest");
  encoderArgs.push(
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p",
    "-movflags", "+faststart", outputPath
  );

  const encoder = spawn(ffmpegPath, encoderArgs, { stdio: ["pipe", "ignore", "pipe"] });
  let encoderErr = "";
  encoder.stderr.on("data", (chunk) => { encoderErr += chunk.toString(); });
  const encoderDone = new Promise((resolve, reject) => {
    encoder.on("error", reject);
    encoder.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`Encoder failed (${code}): ${encoderErr.slice(-500)}`))));
  });

  // One reusable frame buffer: memory stays flat no matter how long the video is.
  const outBuf = Buffer.alloc(outBytes);
  const out = new Uint8Array(outBuf.buffer, outBuf.byteOffset, outBytes);
  let frames = 0;
  const decoderArgs = [
    "-hide_banner", "-loglevel", "error", "-i", inputPath,
    "-t", String(meta.duration),
    "-vf", `scale=${cols}:${rows}:flags=area`,
    "-f", "rawvideo", "-pix_fmt", "bgr24", "pipe:1"
  ];

  const decoder = spawn(ffmpegPath, decoderArgs, { stdio: ["ignore", "pipe", "pipe"] });
  let pending = Buffer.alloc(0);
  const drainEncoder = () => new Promise((resolve) => encoder.stdin.once("drain", resolve));

  const decoderDone = new Promise((resolve, reject) => {
    decoder.on("error", reject);
    decoder.stderr.on("data", () => {});
    decoder.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`Decoder failed (${code})`))));
  });

  const renderStream = (async () => {
    for await (const chunk of decoder.stdout) {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      while (pending.length >= frameBytes) {
        const frame = pending.subarray(0, frameBytes);
        for (let y = 0; y < rows; y += 1) {
          for (let x = 0; x < cols; x += 1) renderCell(frame, cols, rows, out, outWidth, x, y, atlas, sat, bri, glow, chars.length);
        }
        pending = pending.subarray(frameBytes);
        frames += 1;
        if (frames % 5 === 0) onProgress(Math.min(99, Math.round((frames / totalFrames) * 100)));
        if (!encoder.stdin.write(outBuf)) await drainEncoder();
      }
    }
  })();

  try {
    encoder.stdin.on("error", () => {});
    await renderStream;
    await decoderDone;
  } finally {
    encoder.stdin.end();
  }
  await encoderDone;
  if (!frames) throw new Error("No frames could be decoded from this video.");
  onProgress(100);
  return { ...meta, cols, rows, outWidth, outHeight, frames, bytes: fs.statSync(outputPath).size };
}

module.exports = { convertToAscii, CHARS, CHARSETS };
