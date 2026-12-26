(() => {
  "use strict";

  const CHARSETS = { classic: " .:-=+*cs#%@", blocks: " ░▒▓█", mixed: " .:-=+*#░▒▓█", compact: " .-+*#%@" };
  const CHARSET_KEY = "colour-ascii-charset-v1";
  let charSetSelect = null;
  let CHARS = CHARSETS.classic;
  const CELL_WIDTH = 6;
  const CELL_HEIGHT = 10;
  const SETTINGS_KEY = "colour-ascii-settings-v1";
  const localAsset = (name) => new URL(`./${name}`, document.baseURI).href;
  const FFMPEG_SCRIPT_URL = localAsset("ffmpeg.js");
  const FFMPEG_CORE_URL = localAsset("ffmpeg-core.js");
  const FFMPEG_WASM_URL = localAsset("ffmpeg-core.wasm");
  const DEFAULTS = { cols: 120, sat: 1.4, bri: 1.3, glow: 0.30 };

  const $ = (id) => document.getElementById(id);
  const videoInput = $("videoInput");
  const fileTitle = $("fileTitle");
  const fileMeta = $("fileMeta");
  const srcVideo = $("srcVideo");
  const sourceThumb = $("sourceThumb");
  const sampleCanvas = $("sampleCanvas");
  const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
  const outCanvas = $("outCanvas");
  const outCtx = outCanvas.getContext("2d");
  const canvasPlaceholder = $("canvasPlaceholder");
  const convertBtn = $("convertBtn");
  const stopBtn = $("stopBtn");
  const previewBtn = $("previewBtn");
  const resetSettingsBtn = $("resetSettingsBtn");
  const downloadBtn = $("downloadBtn");
  const shareBtn = $("shareBtn");
  const exportRow = $("exportRow");
  const statusText = $("statusText");
  const progressFill = $("progressFill");
  const progressLabel = $("progressLabel");
  const progressBar = document.querySelector(".progress-bar");
  const previewModal = $("previewModal");
  const closePreviewBtn = $("closePreviewBtn");
  const previewStage = $("previewStage");
  const previewAsciiCanvas = $("previewAsciiCanvas");
  const previewCtx = previewAsciiCanvas.getContext("2d");
  const previewLoading = $("previewLoading");
  const playPauseBtn = $("playPauseBtn");
  const previewTime = $("previewTime");
  const previewSeek = $("previewSeek");
  const previewFullscreenBtn = $("previewFullscreenBtn");

  function applyCharset(name) {
    CHARS = CHARSETS[name] || CHARSETS.classic;
    if (document.getElementById("charSetVal")) document.getElementById("charSetVal").textContent = ({ classic: "Classic", blocks: "Blocks", mixed: "Mixed", compact: "Compact" })[name] || "Classic";
  }
  const controls = {
    cols: { input: $("colsRange"), output: $("colsVal"), format: (value) => value },
    sat: { input: $("satRange"), output: $("satVal"), format: (value) => `${Number(value).toFixed(1)}×` },
    bri: { input: $("briRange"), output: $("briVal"), format: (value) => `${Number(value).toFixed(1)}×` },
    glow: { input: $("bgRange"), output: $("bgVal"), format: (value) => Number(value).toFixed(2) }
  };

  let videoUrl = null;
  let isProcessing = false;
  let recorder = null;
  let recordedChunks = [];
  let finalBlob = null;
  let finalFilename = "ascii_video.webm";
  let animationId = null;
  let lastFrameTime = 0;
  let selectedFile = null;
  let selectionId = 0;
  let ffmpegInstance = null;
  let ffmpegLoadPromise = null;
  let ffmpegScriptPromise = null;
  let isTranscoding = false;
  let wasTranscoded = false;
  let previewRafId = null;
  let previewSeeking = false;
  let ffmpegLogs = [];
  let nativeRetries = 0;
  let sourceBlob = null;
  let sourceBytes = null;

  function readSettings() {
    try {
      const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
      return stored ? { ...DEFAULTS, ...stored } : DEFAULTS;
    } catch (_) {
      return DEFAULTS;
    }
  }

  function saveSettings() {
    const values = Object.fromEntries(Object.entries(controls).map(([key, control]) => [key, Number(control.input.value)]));
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(values)); } catch (_) { /* Private browsing may block storage. */ }
  }

  charSetSelect = document.getElementById("charSet");
  if (charSetSelect) {
    let saved = "classic";
    try { saved = localStorage.getItem(CHARSET_KEY) || "classic"; } catch (_) { /* ignore */ }
    charSetSelect.value = CHARSETS[saved] ? saved : "classic";
    applyCharset(charSetSelect.value);
    charSetSelect.addEventListener("change", () => {
      applyCharset(charSetSelect.value);
      try { localStorage.setItem(CHARSET_KEY, charSetSelect.value); } catch (_) { /* ignore */ }
    });
  }
  function fillTrack(input) {
    const pct = ((Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100;
    input.style.setProperty("--fill", `${pct}%`);
  }
  function updateLabels() {
    Object.values(controls).forEach(({ input, output, format }) => { output.textContent = format(input.value); fillTrack(input); });
  }

  function restoreSettings() {
    const settings = readSettings();
    Object.entries(controls).forEach(([key, { input }]) => { input.value = settings[key]; });
    updateLabels();
  }

  function setStatus(message) { statusText.textContent = message; }
  function logDebug(key, value) {
    console.debug(`[ascii] ${key}: ${typeof value === "object" ? JSON.stringify(value) : value}`);
  }
  logDebug("browser", navigator.userAgent);
  logDebug("canPlay H.264", srcVideo.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"') || "no");
  logDebug("canPlay VP9", srcVideo.canPlayType('video/webm; codecs="vp9"') || "no");
  logDebug("MediaRecorder", window.MediaRecorder ? "yes" : "no");

  function setProgress(value) {
    const safeValue = Math.max(0, Math.min(100, Number(value) || 0));
    progressFill.style.width = `${safeValue}%`;
    progressLabel.textContent = `${Math.round(safeValue)}%`;
    progressBar.setAttribute("aria-valuenow", String(Math.round(safeValue)));
  }

  function clearOutput() {
    finalBlob = null;
    downloadBtn.disabled = true;
    shareBtn.disabled = true;
    exportRow.classList.add("hidden");
    canvasPlaceholder.classList.remove("hidden");
    setProgress(0);
  }

  function closeVideoPreview() {
    if (srcVideo.paused) stopPreviewPlayback();
    previewModal.classList.add("hidden");
    document.body.classList.remove("modal-open");
    if (document.fullscreenElement === previewStage) document.exitFullscreen().catch(() => {});
  }

  function openVideoPreview() {
    if (!selectedFile && !srcVideo.src) return;
    previewModal.classList.remove("hidden");
    document.body.classList.add("modal-open");
    setPreviewMessage("Preparing ASCII preview…");
    if (srcVideo.readyState >= 2) startPreviewPlayback();
  }

  function setPreviewMessage(message) {
    previewLoading.textContent = message;
    previewLoading.classList.toggle("hidden", !message);
  }

  function sizePreviewCanvas() {
    if (previewAsciiCanvas.width !== outCanvas.width || previewAsciiCanvas.height !== outCanvas.height) {
      previewAsciiCanvas.width = outCanvas.width;
      previewAsciiCanvas.height = outCanvas.height;
    }
  }

  function paintPreviewFrame() {
    sizePreviewCanvas();
    previewCtx.drawImage(outCanvas, 0, 0);
  }

  function previewLoop(timestamp) {
    if (isProcessing || srcVideo.paused) { previewRafId = null; return; }
    if (!previewLastTime || timestamp - previewLastTime > 24) {
      renderFrame();
      if (!previewModal.classList.contains("hidden")) paintPreviewFrame();
      previewLastTime = timestamp;
    }
    previewRafId = requestAnimationFrame(previewLoop);
  }

  let previewLastTime = 0;

  function startPreviewPlayback() {
    if (isProcessing || !srcVideo.src || srcVideo.readyState < 2) return;
    setupDimensions();
    renderFrame();
    paintPreviewFrame();
    setPreviewMessage("");
    srcVideo.play().then(() => {
      playPauseBtn.textContent = "❚❚";
      startLiveRender();
    }).catch(() => {
      playPauseBtn.textContent = "▶";
      setPreviewMessage("Tap ▶ to play the ASCII preview.");
    });
  }

  function stopPreviewPlayback() {
    srcVideo.pause();
    playPauseBtn.textContent = "▶";
  }

  // Live ASCII rendering runs whenever the source video plays, with or without the popup open.
  function startLiveRender() {
    if (previewRafId || isProcessing) return;
    previewLastTime = 0;
    previewRafId = requestAnimationFrame(previewLoop);
  }

  function togglePreviewPlayback() {
    if (srcVideo.paused) {
      if (srcVideo.ended || srcVideo.currentTime >= srcVideo.duration - 0.05) srcVideo.currentTime = 0;
      startPreviewPlayback();
    } else {
      stopPreviewPlayback();
    }
  }

  function updatePreviewTime() {
    const duration = Number.isFinite(srcVideo.duration) ? srcVideo.duration : 0;
    previewTime.textContent = `${formatDuration(srcVideo.currentTime || 0)} / ${formatDuration(duration)}`;
    if (!previewSeeking && duration > 0) previewSeek.value = String(Math.round(((srcVideo.currentTime || 0) / duration) * 1000));
  }

  playPauseBtn.addEventListener("click", togglePreviewPlayback);
  srcVideo.addEventListener("timeupdate", updatePreviewTime);
  srcVideo.addEventListener("ended", () => { stopPreviewPlayback(); updatePreviewTime(); });
  previewSeek.addEventListener("pointerdown", () => { previewSeeking = true; });
  previewSeek.addEventListener("input", () => {
    const duration = Number.isFinite(srcVideo.duration) ? srcVideo.duration : 0;
    if (duration > 0) {
      srcVideo.currentTime = (Number(previewSeek.value) / 1000) * duration;
      updatePreviewTime();
    }
  });
  previewSeek.addEventListener("change", () => { previewSeeking = false; });
  previewFullscreenBtn.addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (previewStage.requestFullscreen) previewStage.requestFullscreen().catch(() => {});
    else setPreviewMessage("Fullscreen is not supported in this browser.");
  });

  ["loadeddata", "canplay"].forEach((eventName) => {
    srcVideo.addEventListener(eventName, () => {
      if (!previewModal.classList.contains("hidden") && srcVideo.paused && !isProcessing) startPreviewPlayback();
    });
  });

  srcVideo.addEventListener("play", () => {
    if (isProcessing) return;
    if (srcVideo.readyState >= 2) {
      setupDimensions();
      setPreviewMessage("");
    }
    playPauseBtn.textContent = "❚❚";
    startLiveRender();
  });
  srcVideo.addEventListener("pause", () => {
    if (!isProcessing) playPauseBtn.textContent = "▶";
  });

  closePreviewBtn.addEventListener("click", closeVideoPreview);
  previewModal.addEventListener("click", (event) => {
    if (event.target.dataset.closePreview === "true") closeVideoPreview();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !previewModal.classList.contains("hidden")) closeVideoPreview();
  });

  function setReadyState(ready) {
    convertBtn.disabled = !ready || isProcessing;
    previewBtn.disabled = !ready || isProcessing;
  }

  Object.values(controls).forEach(({ input }) => {
    input.addEventListener("input", () => {
      updateLabels();
      saveSettings();
      if (srcVideo.readyState >= 2 && !isProcessing) {
        setupDimensions();
        renderFrame();
      }
    });
  });

  resetSettingsBtn.addEventListener("click", () => {
    Object.entries(controls).forEach(([key, { input }]) => { input.value = DEFAULTS[key]; });
    updateLabels();
    saveSettings();
    if (srcVideo.readyState >= 2 && !isProcessing) { setupDimensions(); renderFrame(); }
    setStatus(srcVideo.src ? "Default settings restored." : "Default settings restored. Select a video to begin.");
  });

  videoInput.addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    selectedFile = file;
    selectionId += 1;
    logDebug("file", `${file.name} · ${formatBytes(file.size)} · type=${file.type || "unknown"}`);
    logDebug("decode error", "none yet");
    logDebug("file read", "reading…");
    const currentSelection = selectionId;
    wasTranscoded = false;
    nativeRetries = 0;
    closeVideoPreview();
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = null;
    sourceBlob = null;
    sourceBytes = null;

    sourceThumb.classList.remove("hidden");
    finalFilename = `${file.name.replace(/\.[^/.]+$/, "")}_ascii.webm`;
    fileTitle.textContent = file.name;
    fileMeta.textContent = `${formatBytes(file.size)} · Reading file…`;
    clearOutput();
    setReadyState(false);
    setStatus("Reading your video on this device…");
    updatePreviewTime();
    previewSeek.value = "0";
    openVideoPreview();

    // Read the file immediately: Android Chrome may lose permission to the picked
    // gallery/cloud file reference once the picker closes.
    try {
      sourceBytes = new Uint8Array(await file.arrayBuffer());
      logDebug("file read", `ok (${formatBytes(sourceBytes.length)})`);
    } catch (readError) {
      logDebug("file read", `FAILED: ${readError && readError.name}`);
      try {
        sourceBytes = new Uint8Array(await new Response(file.stream()).arrayBuffer());
      } catch (streamError) {
        console.error("Could not read selected file", streamError);
        if (currentSelection === selectionId) {
          failVideo("Could not read this file. Copy it to your phone's Downloads or Camera folder, then choose it again.");
        }
        return;
      }
    }
    if (currentSelection !== selectionId) return;
    const type = file.type && file.type.startsWith("video/") ? file.type : guessVideoType(file.name);
    sourceBlob = new Blob([sourceBytes], { type });
    videoUrl = URL.createObjectURL(sourceBlob);
    srcVideo.src = videoUrl;
    srcVideo.load();
    fileMeta.textContent = `${formatBytes(file.size)} · Loading video…`;
    setStatus("Loading video metadata…");
  });

  function guessVideoType(name) {
    const ext = (name.split(".").pop() || "").toLowerCase();
    return { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska", avi: "video/x-msvideo", "3gp": "video/3gpp" }[ext] || "video/mp4";
  }

  srcVideo.addEventListener("loadedmetadata", () => {
    const dimensions = `${srcVideo.videoWidth}×${srcVideo.videoHeight}`;
    fileMeta.textContent = `${dimensions} · ${formatDuration(srcVideo.duration)} · ${wasTranscoded ? "converted locally" : "local only"}`;
    setReadyState(true);
    setStatus(wasTranscoded ? "Converted locally. Ready to preview or render." : "Ready. Preview a frame or start conversion.");
    setupDimensions();
    updatePreviewTime();
  });

  srcVideo.addEventListener("error", () => {
    const err = srcVideo.error;
    logDebug("decode error", err ? `code ${err.code}: ${err.message || "no message"} · network=${srcVideo.networkState} ready=${srcVideo.readyState}` : "unknown");
    if (isTranscoding) {
      failVideo("FFmpeg created a file that this browser still cannot decode. Try a shorter H.264 MP4.");
      return;
    }
    if (selectedFile && !wasTranscoded && nativeRetries < 1 && videoUrl) {
      nativeRetries += 1;
      setStatus("Retrying native video decoding…");
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      videoUrl = URL.createObjectURL(sourceBlob || selectedFile);
      srcVideo.src = videoUrl;
      srcVideo.load();
      return;
    }
    if (selectedFile && !wasTranscoded) {
      transcodeUnsupportedVideo(selectedFile, selectionId);
      return;
    }
    failVideo("This video could not be decoded, even after local conversion.");
  });

  function failVideo(message) {
    setReadyState(false);
    clearOutput();
    logDebug("result", message);
    srcVideo.removeAttribute("src");
    srcVideo.load();
    sourceThumb.classList.add("hidden");
    videoInput.value = "";
    setStatus(message);
    setPreviewMessage(message);
    fileMeta.textContent = "Automatic conversion failed. Try a shorter H.264/AAC MP4 or VP8/VP9 WebM.";
  }

  async function loadFfmpeg() {
    if (ffmpegInstance) return ffmpegInstance;
    if (ffmpegLoadPromise) return ffmpegLoadPromise;
    ffmpegLoadPromise = (async () => {
      await loadFfmpegScript();
      const { FFmpeg } = window.FFmpegWASM;
      const instance = new FFmpeg();
      instance.on("progress", ({ progress }) => {
        const percent = Math.max(0, Math.min(100, Math.round((progress || 0) * 100)));
        setProgress(percent);
        setStatus(`Converting locally with FFmpeg… ${percent}%`);
        setPreviewMessage(`Converting this video for your browser… ${percent}%`);
      });
      setStatus("Loading local FFmpeg engine… first time is about 32 MB.");
      setPreviewMessage("Loading the local conversion engine… about 32 MB, first time only.");
      await instance.load({ coreURL: FFMPEG_CORE_URL, wasmURL: FFMPEG_WASM_URL });
      ffmpegInstance = instance;
      return instance;
    })().catch((error) => {
      ffmpegLoadPromise = null;
      throw error;
    });
    return ffmpegLoadPromise;
  }

  function loadFfmpegScript() {
    if (window.FFmpegWASM) return Promise.resolve();
    if (ffmpegScriptPromise) return ffmpegScriptPromise;
    ffmpegScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = FFMPEG_SCRIPT_URL;
      script.async = true;
      script.onload = () => window.FFmpegWASM ? resolve() : reject(new Error("FFmpeg script loaded without its API."));
      script.onerror = () => reject(new Error("Could not download the FFmpeg browser module."));
      document.head.appendChild(script);
    }).catch((error) => {
      ffmpegScriptPromise = null;
      throw error;
    });
    return ffmpegScriptPromise;
  }

  async function transcodeUnsupportedVideo(file, currentSelection) {
    isTranscoding = true;
    setReadyState(false);
    clearOutput();
    setStatus("Browser decoder rejected this file. Starting local FFmpeg fallback…");
    setPreviewMessage("This format needs a quick local conversion. Starting…");
    fileMeta.textContent = `${formatBytes(file.size)} · preparing an in-browser conversion`;
    try {
      const ffmpeg = await loadFfmpeg();
      if (currentSelection !== selectionId) return;
      const extension = (file.name.split(".").pop() || "bin").replace(/[^a-z0-9]/gi, "").slice(0, 8) || "bin";
      const inputName = `source_${currentSelection}.${extension}`;
      const outputName = `decoded_${currentSelection}.mp4`;
      const inputBytes = sourceBytes ? sourceBytes.slice() : new Uint8Array(await file.arrayBuffer());
      await ffmpeg.writeFile(inputName, inputBytes);

      const attempts = [
        "scale=w='min(1280,iw)':h=-2:force_original_aspect_ratio=decrease",
        "scale=w='min(854,iw)':h=-2:force_original_aspect_ratio=decrease,fps=30",
        "scale=w='min(640,iw)':h=-2:force_original_aspect_ratio=decrease,fps=24"
      ];
      let outputData = null;
      let lastError = "";
      for (let index = 0; index < attempts.length; index += 1) {
        if (index > 0) setPreviewMessage(`First attempt failed — retrying (attempt ${index + 1})…`);
        ffmpegLogs = [];
        setProgress(0);
        const code = await ffmpeg.exec([
          "-i", inputName,
          "-map", "0:v:0",
          "-vf", attempts[index],
          "-c:v", "libx264",
          "-preset", "ultrafast",
          "-pix_fmt", "yuv420p",
          "-an", "-sn", "-dn",
          "-threads", "1",
          "-max_muxing_queue_size", "1024",
          outputName
        ]);
        if (code === 0) {
          const candidate = await ffmpeg.readFile(outputName);
          if (candidate && candidate.length > 0) { outputData = candidate; break; }
          lastError = "Conversion produced an empty file";
        } else {
          lastError = ffmpegLogs.filter((line) => /error|invalid|not found|failed|unsupported|denied|memory|abort/i.test(line)).slice(-2).join(" ") || `FFmpeg exit code ${code}`;
        }
        await ffmpeg.deleteFile(outputName).catch(() => {});
        if (currentSelection !== selectionId) return;
      }
      if (!outputData) throw new Error(lastError || "Conversion produced no output");
      const data = outputData;
      if (currentSelection !== selectionId) return;
      if (typeof ffmpeg.deleteFile === "function") {
        await ffmpeg.deleteFile(inputName).catch(() => {});
        await ffmpeg.deleteFile(outputName).catch(() => {});
      }
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      videoUrl = URL.createObjectURL(new Blob([new Uint8Array(data).buffer], { type: "video/mp4" }));
      wasTranscoded = true;
      logDebug("result", "converted with FFmpeg");
      srcVideo.src = videoUrl;
      srcVideo.load();
      fileMeta.textContent = `${formatBytes(file.size)} · converted locally to H.264 MP4`;
      setStatus("Local conversion complete. Loading the compatible video…");
      setProgress(0);
    } catch (error) {
      console.error("FFmpeg WASM transcode failed", error);
      failVideo(`Conversion failed: ${String(error.message || error).slice(0, 90)}`);
    } finally {
      isTranscoding = false;
    }
  }

  srcVideo.addEventListener("seeked", () => {
    if (!isProcessing && srcVideo.readyState >= 2) {
      renderFrame();
      if (!previewModal.classList.contains("hidden")) { setPreviewMessage(""); paintPreviewFrame(); }
    }
  });

  function setupDimensions() {
    const cols = Number(controls.cols.input.value);
    const width = srcVideo.videoWidth || 360;
    const height = srcVideo.videoHeight || 640;
    const rows = Math.max(1, Math.round(cols * (height / width) * (CELL_WIDTH / CELL_HEIGHT)));
    sampleCanvas.width = cols;
    sampleCanvas.height = rows;
    outCanvas.width = cols * CELL_WIDTH;
    outCanvas.height = rows * CELL_HEIGHT;
    return { cols, rows };
  }

  function boostRgb(r, g, b, saturationMultiplier, brightnessMultiplier) {
    let red = r / 255, green = g / 255, blue = b / 255;
    const max = Math.max(red, green, blue), min = Math.min(red, green, blue);
    const delta = max - min;
    let hue = 0;
    let saturation = max === 0 ? 0 : delta / max;
    let value = max;

    if (delta !== 0) {
      if (max === red) hue = (green - blue) / delta + (green < blue ? 6 : 0);
      else if (max === green) hue = (blue - red) / delta + 2;
      else hue = (red - green) / delta + 4;
      hue /= 6;
    }

    saturation = Math.min(1, saturation * saturationMultiplier);
    value = Math.min(1, (value * 255 * brightnessMultiplier + 30) / 255);
    const sector = Math.floor(hue * 6);
    const fraction = hue * 6 - sector;
    const p = value * (1 - saturation);
    const q = value * (1 - fraction * saturation);
    const t = value * (1 - (1 - fraction) * saturation);
    let rr, gg, bb;
    switch (sector % 6) {
      case 0: rr = value; gg = t; bb = p; break;
      case 1: rr = q; gg = value; bb = p; break;
      case 2: rr = p; gg = value; bb = t; break;
      case 3: rr = p; gg = q; bb = value; break;
      case 4: rr = t; gg = p; bb = value; break;
      default: rr = value; gg = p; bb = q;
    }
    return [Math.round(rr * 255), Math.round(gg * 255), Math.round(bb * 255)];
  }

  function renderFrame() {
    if (!srcVideo.src || !sampleCanvas.width || !sampleCanvas.height) return;
    const cols = sampleCanvas.width;
    const rows = sampleCanvas.height;
    const saturationMultiplier = Number(controls.sat.input.value);
    const brightnessMultiplier = Number(controls.bri.input.value);
    const backgroundGlow = Number(controls.glow.input.value);

    sampleCtx.drawImage(srcVideo, 0, 0, cols, rows);
    const pixels = sampleCtx.getImageData(0, 0, cols, rows).data;
    outCtx.fillStyle = "#000000";
    outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    outCtx.font = "bold 10px monospace";
    outCtx.textBaseline = "top";

    for (let y = 0; y < rows; y += 1) {
      const py = y * CELL_HEIGHT;
      for (let x = 0; x < cols; x += 1) {
        const index = (y * cols + x) * 4;
        const red = pixels[index], green = pixels[index + 1], blue = pixels[index + 2];
        const gray = 0.299 * red + 0.587 * green + 0.114 * blue;
        const charIndex = Math.min(CHARS.length - 1, Math.floor((gray / 256) * CHARS.length));
        const character = CHARS[charIndex];
        const [boostedRed, boostedGreen, boostedBlue] = boostRgb(red, green, blue, saturationMultiplier, brightnessMultiplier);
        const px = x * CELL_WIDTH;

        if (backgroundGlow > 0) {
          outCtx.fillStyle = `rgb(${Math.round(boostedRed * backgroundGlow)},${Math.round(boostedGreen * backgroundGlow)},${Math.round(boostedBlue * backgroundGlow)})`;
          outCtx.fillRect(px, py, CELL_WIDTH, CELL_HEIGHT);
        }
        if (character !== " ") {
          outCtx.fillStyle = `rgb(${boostedRed},${boostedGreen},${boostedBlue})`;
          outCtx.fillText(character, px, py - 1);
        }
      }
    }
    canvasPlaceholder.classList.add("hidden");
  }

  previewBtn.addEventListener("click", () => {
    if (!srcVideo.src) return;
    setupDimensions();
    renderFrame();
    setStatus("Preview updated with current tuning.");
  });

  function getSupportedMimeType() {
    if (!window.MediaRecorder) return "";
    return ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"].find((type) => MediaRecorder.isTypeSupported(type)) || "";
  }

  convertBtn.addEventListener("click", async () => {
    if (!srcVideo.src || isProcessing) return;
    if (!window.MediaRecorder || !outCanvas.captureStream) {
      setStatus("Recording is not supported in this browser. Try Chrome, Edge, or Firefox.");
      return;
    }

    setupDimensions();
    renderFrame();
    recordedChunks = [];
    clearOutput();
    const stream = outCanvas.captureStream(30);
    const mimeType = getSupportedMimeType();

    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 }) : new MediaRecorder(stream);
    } catch (_) {
      setStatus("MediaRecorder could not start in this browser.");
      return;
    }

    recorder.ondataavailable = (event) => { if (event.data && event.data.size > 0) recordedChunks.push(event.data); };
    recorder.onstop = () => {
      finalBlob = new Blob(recordedChunks, { type: mimeType || "video/webm" });
      downloadBtn.disabled = false;
      shareBtn.disabled = false;
      exportRow.classList.remove("hidden");
      convertBtn.disabled = false;
      stopBtn.disabled = true;
      previewBtn.disabled = false;
      isProcessing = false;
      setProgress(100);
      setStatus(`Done. Output size: ${formatBytes(finalBlob.size)}.`);
    };

    isProcessing = true;
    closeVideoPreview();
    convertBtn.disabled = true;
    stopBtn.disabled = false;
    previewBtn.disabled = true;
    srcVideo.currentTime = 0;
    recorder.start();
    setStatus("Processing and recording on your device…");

    try { await srcVideo.play(); } catch (_) {
      setStatus("Playback was blocked. Tap Start again after interacting with the page.");
      stopProcessing();
      return;
    }
    lastFrameTime = 0;
    animationId = requestAnimationFrame(tick);
  });

  function tick(timestamp) {
    if (!isProcessing) return;
    if (srcVideo.paused || srcVideo.ended) { stopProcessing(); return; }
    if (!lastFrameTime || timestamp - lastFrameTime > 24) {
      renderFrame();
      const percent = Math.min(100, (srcVideo.currentTime / (srcVideo.duration || 1)) * 100);
      setProgress(percent);
      setStatus(`Processing on device… ${Math.round(percent)}%`);
      lastFrameTime = timestamp;
    }
    animationId = requestAnimationFrame(tick);
  }

  function stopProcessing() {
    if (!isProcessing) return;
    isProcessing = false;
    if (animationId) cancelAnimationFrame(animationId);
    srcVideo.pause();
    if (recorder && recorder.state !== "inactive") recorder.stop();
    else {
      convertBtn.disabled = false;
      stopBtn.disabled = true;
      previewBtn.disabled = false;
    }
  }

  stopBtn.addEventListener("click", () => {
    stopProcessing();
    setStatus("Recording stopped. Preparing your output…");
  });

  downloadBtn.addEventListener("click", () => {
    if (!finalBlob) return;
    const href = URL.createObjectURL(finalBlob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = finalFilename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    setStatus(`Saved as ${finalFilename}.`);
  });

  shareBtn.addEventListener("click", async () => {
    if (!finalBlob) return;
    const file = new File([finalBlob], finalFilename, { type: finalBlob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "Colour ASCII Video", text: "Made with Colour ASCII Video Studio" });
        setStatus("Share sheet opened.");
      } catch (_) { /* User cancelled the share sheet. */ }
    } else {
      setStatus("Direct sharing is not supported here. Download the video instead.");
    }
  });

  function formatBytes(bytes) {
    if (!bytes) return "0 KB";
    const units = ["B", "KB", "MB", "GB"];
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / (1024 ** index)).toFixed(index ? 2 : 0)} ${units[index]}`;
  }

  function formatDuration(seconds) {
    if (!Number.isFinite(seconds)) return "unknown length";
    const minutes = Math.floor(seconds / 60);
    const remainder = Math.floor(seconds % 60).toString().padStart(2, "0");
    return `${minutes}:${remainder}`;
  }

  restoreSettings();
})();
