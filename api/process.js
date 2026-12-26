"use strict";
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs/promises");
const { put, del } = require("@vercel/blob");
const { convertToAscii } = require("../lib/ascii");

module.exports.config = { maxDuration: 300 };

// Same credential rule as api/blob-upload.js.
function blobAuthOptions() {
  if (process.env.BLOB_READ_WRITE_TOKEN) return {};
  if (process.env.BLOB_STORE_ID && process.env.VERCEL_OIDC_TOKEN) {
    return { storeId: process.env.BLOB_STORE_ID, oidcToken: process.env.VERCEL_OIDC_TOKEN };
  }
  throw new Error("Blob storage is not connected to this project.");
}

const MAX_INPUT_BYTES = 200 * 1024 * 1024;

async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function allowedOrigin(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && (parsed.hostname.endsWith(".public.blob.vercel-storage.com") || parsed.hostname.endsWith(".blob.vercel-storage.com"));
  } catch (_) {
    return false;
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  const send = (payload) => res.write(`${JSON.stringify(payload)}\n`);

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "ascii-"));
  const inputPath = path.join(workDir, "input.bin");
  const outputPath = path.join(workDir, "ascii.mp4");
  let inputUrl = null;

  try {
    const body = await readJson(req);
    inputUrl = body.url;
    if (!allowedOrigin(inputUrl)) throw new Error("Invalid upload URL.");

    const head = await fetch(inputUrl, { method: "HEAD" });
    const size = Number(head.headers.get("content-length") || 0);
    if (size > MAX_INPUT_BYTES) throw new Error(`Video is too large (${Math.round(size / 1048576)} MB). Maximum is 200 MB.`);

    send({ stage: "download", message: "Downloading your video to the server…" });
    const response = await fetch(inputUrl);
    if (!response.ok) throw new Error(`Could not download the uploaded video (${response.status}).`);
    await fs.writeFile(inputPath, Buffer.from(await response.arrayBuffer()));

    send({ stage: "process", progress: 0, message: "Converting to colour ASCII…" });
    let lastSent = 0;
    const clamp = (v, lo, hi, def) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : def);
    const CHARSETS = ["classic", "blocks", "mixed", "compact"];
    const charset = CHARSETS.includes(String(body.charset)) ? String(body.charset) : "classic";
    const result = await convertToAscii(inputPath, outputPath, {
      charset,
      cols: clamp(body.cols, 20, 180, 180),
      sat: clamp(body.sat, 0.5, 3, 1.4),
      bri: clamp(body.bri, 0.5, 3, 1.3),
      glow: clamp(body.glow, 0, 0.9, 0.3),
      onProgress: (progress) => {
        const now = Date.now();
        if (now - lastSent > 400 || progress === 100) {
          lastSent = now;
          send({ stage: "process", progress, message: `Converting to colour ASCII… ${progress}%` });
        }
      }
    });

    send({ stage: "upload", message: "Preparing your download link…" });
    const safeName = String(body.name || "video").replace(/\.[^.]+$/, "").replace(/[^a-z0-9_-]+/gi, "_").slice(0, 60) || "video";
    const output = await put(`ascii/${safeName}_ascii_${Date.now()}.mp4`, await fs.readFile(outputPath), {
      ...blobAuthOptions(),
      access: "public",
      contentType: "video/mp4",
      addRandomSuffix: false,
      allowOverwrite: false
    });

    send({
      stage: "done",
      downloadUrl: output.url,
      filename: `${safeName}_ascii.mp4`,
      size: result.bytes,
      duration: Math.round(result.duration * 10) / 10,
      width: result.outWidth,
      height: result.outHeight
    });
  } catch (error) {
    console.error("process failed", error);
    send({ stage: "error", message: String((error && error.message) || error).slice(0, 300) });
  } finally {
    if (inputUrl) del(inputUrl, blobAuthOptions()).catch(() => {});
    fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    res.end();
  }
};
