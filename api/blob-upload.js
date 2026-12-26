"use strict";
const { handleUpload } = require("@vercel/blob/client");

const ALLOWED_TYPES = ["video/mp4", "video/webm", "video/quicktime", "video/x-matroska", "video/x-msvideo", "video/3gpp", "video/x-m4v", "application/octet-stream"];
const MAX_SIZE = 200 * 1024 * 1024;

async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  try {
    const body = await readJson(req);
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async () => ({
        allowedContentTypes: ALLOWED_TYPES,
        maximumSizeInBytes: MAX_SIZE,
        addRandomSuffix: true
      }),
      onUploadCompleted: async () => {}
    });
    res.status(200).json(result);
  } catch (error) {
    console.error("blob token error", error);
    res.status(400).json({ error: String(error.message || error) });
  }
};
