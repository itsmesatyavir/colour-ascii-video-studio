/* Colour ASCII Video Studio - server mode (Vercel Blob + serverless function). */
(() => {
  const BLOB_CLIENT = "https://esm.sh/@vercel/blob@3.0.1/client";
  const $ = (id) => document.getElementById(id);
  const input = $("server-file");
  const fileLine = document.getElementById("file-line");
  const bar = document.getElementById("bar");
  const statusEl = document.getElementById("status");
  const result = document.getElementById("result");
  const video = document.getElementById("result-video");
  const dlBtn = document.getElementById("download-btn");
  const meta = document.getElementById("result-meta");
  const steps = {
    upload: document.getElementById("step-upload"),
    process: document.getElementById("step-process"),
    download: document.getElementById("step-download")
  };
  let running = false;

  const pctEl = document.getElementById("server-pct");
  const SETTINGS_KEY = "ascii-server-settings-v1";
  const tune = {
    charset: { input: $("sChars"), output: $("sCharsVal"), format: (v) => ({ classic: "Classic", blocks: "Blocks", mixed: "Mixed", compact: "Compact" })[v] || "Classic", def: "classic", text: true },
    cols: { input: $("sCols"), output: $("sColsVal"), format: (v) => String(v), def: 180 },
    sat: { input: $("sSat"), output: $("sSatVal"), format: (v) => `${Number(v).toFixed(1)}×`, def: 1.4 },
    bri: { input: $("sBri"), output: $("sBriVal"), format: (v) => `${Number(v).toFixed(1)}×`, def: 1.3 },
    glow: { input: $("sGlow"), output: $("sGlowVal"), format: (v) => Number(v).toFixed(2), def: 0.3 }
  };
  function readSettings() {
    return Object.fromEntries(Object.entries(tune).map(([k, c]) => [k, c.text ? c.input.value : Number(c.input.value)]));
  }
  function updateTuneLabels() {
    Object.values(tune).forEach((c) => {
      const input = c.input;
      c.output.textContent = c.text ? c.format(input.value) : c.format(Number(input.value));
      if (c.text) return;
      const pct = ((Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100;
      input.style.setProperty("--fill", `${pct}%`);
    });
  }
  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      Object.entries(tune).forEach(([k, c]) => {
        if (c.text) { if (["classic", "blocks", "mixed", "compact"].includes(saved[k])) c.input.value = saved[k]; return; }
        if (Number.isFinite(Number(saved[k])) && saved[k] !== null && saved[k] !== "") c.input.value = saved[k];
      });
    } catch (_) { /* ignore */ }
    updateTuneLabels();
  }
  Object.values(tune).forEach((c) => c.input.addEventListener(c.text ? "change" : "input", () => {
    updateTuneLabels();
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(readSettings())); } catch (_) { /* ignore */ }
  }));
  document.getElementById("server-reset").addEventListener("click", () => {
    Object.values(tune).forEach((c) => { c.input.value = c.def; });
    updateTuneLabels();
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(readSettings())); } catch (_) { /* ignore */ }
  });
  loadSettings();

  const fmtSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

  // ---------- Instant local ASCII preview (preview only; final file is rendered on the server) ----------
  const CHARS = " .:-=+*cs#%@";
  const CELL_W = 6, CELL_H = 10, PREVIEW_COLS = 56;
  const previewBox = document.getElementById("live-preview");
  const liveCanvas = document.getElementById("live-canvas");
  const liveCtx = liveCanvas.getContext("2d");
  const sampleCanvas = document.createElement("canvas");
  const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
  const glyphs = CHARS.split("").map((ch) => {
    const c = document.createElement("canvas");
    c.width = CELL_W; c.height = CELL_H;
    const g = c.getContext("2d");
    g.font = '10px "DejaVu Sans Mono", monospace';
    g.textBaseline = "top";
    g.fillStyle = "#fff";
    g.fillText(ch, 0, -1);
    return c;
  });
  let srcVideo = null, srcUrl = null, previewRunning = false;

  function stopPreview() {
    previewRunning = false;
    if (srcVideo) { srcVideo.pause(); srcVideo.removeAttribute("src"); srcVideo.load(); srcVideo = null; }
    if (srcUrl) { URL.revokeObjectURL(srcUrl); srcUrl = null; }
  }

  function drawAsciiFrame() {
    if (!previewRunning || !srcVideo || srcVideo.readyState < 2 || !srcVideo.videoWidth) return;
    const cols = PREVIEW_COLS;
    const rows = Math.max(1, Math.round(cols * (srcVideo.videoHeight / srcVideo.videoWidth) * (CELL_W / CELL_H)));
    sampleCanvas.width = cols; sampleCanvas.height = rows;
    sampleCtx.drawImage(srcVideo, 0, 0, cols, rows);
    const data = sampleCtx.getImageData(0, 0, cols, rows).data;
    liveCanvas.width = cols * CELL_W; liveCanvas.height = rows * CELL_H;
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const i = (y * cols + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        const idx = Math.min(CHARS.length - 1, Math.floor((gray / 256) * CHARS.length));
        liveCtx.globalCompositeOperation = "source-over";
        liveCtx.fillStyle = `rgb(${(r * 1.3 + 30) | 0},${(g * 1.3 + 30) | 0},${(b * 1.3 + 30) | 0})`;
        liveCtx.fillRect(x * CELL_W, y * CELL_H, CELL_W, CELL_H);
        liveCtx.globalCompositeOperation = "lighter";
        liveCtx.drawImage(glyphs[idx], x * CELL_W, y * CELL_H);
      }
    }
  }

  function startPreview(file) {
    stopPreview();
    srcUrl = URL.createObjectURL(file);
    srcVideo = document.createElement("video");
    srcVideo.muted = true; srcVideo.playsInline = true; srcVideo.loop = true; srcVideo.preload = "auto";
    srcVideo.src = srcUrl;
    previewRunning = true;
    previewBox.hidden = false;
    const tick = () => {
      if (!previewRunning) return;
      drawAsciiFrame();
      if (srcVideo.paused) srcVideo.play().catch(() => {});
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function setStatus(text, isError) {
    statusEl.textContent = text;
    statusEl.classList.toggle("error", Boolean(isError));
  }
  function setBar(pct) {
    const v = Math.max(0, Math.min(100, Math.round(pct)));
    bar.style.width = `${v}%`;
    pctEl.textContent = `${v}%`;
  }
  function markStep(name, state) {
    const el = steps[name];
    el.classList.toggle("done", state === "done");
    el.classList.toggle("active", state === "active");
  }

  async function readNdjson(response, onLine) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) onLine(JSON.parse(line));
      }
    }
  }

  async function handleFile(file) {
    if (running) return;
    running = true;
    result.hidden = true;
    setBar(0);
    Object.values(steps).forEach((el) => el.classList.remove("done", "active"));
    fileLine.textContent = `${file.name} · ${fmtSize(file.size)}`;
    fileLine.classList.add("has-file");
    startPreview(file);

    try {
      setStatus("Loading upload client…");
      const { upload } = await import(BLOB_CLIENT);

      markStep("upload", "active");
      setStatus("Uploading your video… 0%");
      const blob = await upload(file.name || "video.mp4", file, {
        access: "public",
        handleUploadUrl: "/api/blob-upload",
        contentType: file.type || "application/octet-stream",
        onUploadProgress: ({ percentage }) => {
          setStatus(`Uploading your video… ${Math.round(percentage)}%`);
          setBar(percentage * 0.3);
        }
      });
      markStep("upload", "done");

      markStep("process", "active");
      setStatus("Server is converting to colour ASCII…");
      const response = await fetch("/api/process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: blob.url, name: file.name, ...readSettings() })
      });
      if (!response.ok || !response.body) {
        const text = await response.text().catch(() => "");
        throw new Error(text.slice(0, 200) || `Server error (${response.status})`);
      }

      let finished = null;
      await readNdjson(response, (msg) => {
        if (msg.stage === "download") {
          setStatus(msg.message);
          setBar(32);
        } else if (msg.stage === "process") {
          setStatus(msg.message);
          setBar(35 + (msg.progress || 0) * 0.5);
        } else if (msg.stage === "upload") {
          setStatus(msg.message);
          setBar(88);
        } else if (msg.stage === "done") {
          finished = msg;
        } else if (msg.stage === "error") {
          throw new Error(msg.message);
        }
      });
      if (!finished) throw new Error("Server finished without a download link.");

      markStep("process", "done");
      markStep("download", "done");
      setBar(100);
      video.src = finished.downloadUrl;
      dlBtn.href = finished.downloadUrl;
      dlBtn.setAttribute("download", finished.filename || "ascii.mp4");
      meta.textContent = `${finished.filename} · ${fmtSize(finished.size)} · ${finished.width}×${finished.height} · ${finished.duration}s`;
      result.hidden = false;
      setStatus("Done. Tap Download to save your ASCII video.");
      result.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      console.error(error);
      const msg = String((error && error.message) || error);
      if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
        setStatus("Server mode needs the Vercel deployment with /api (see VERCEL_DEPLOY.md). Error: " + msg, true);
      } else {
        setStatus("Error: " + msg, true);
      }
    } finally {
      running = false;
      input.value = "";
    }
  }

  const dropZone = document.getElementById("drop-zone");
  ["dragenter", "dragover"].forEach((ev) => dropZone.addEventListener(ev, (e) => { e.preventDefault(); dropZone.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => dropZone.addEventListener(ev, (e) => { e.preventDefault(); dropZone.classList.remove("over"); }));
  dropZone.addEventListener("drop", (e) => {
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  input.addEventListener("change", () => {
    const file = input.files && input.files[0];
    if (file) handleFile(file);
  });
})();
