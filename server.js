/* Colour ASCII Video Studio - server mode (Vercel Blob + serverless function). */
(() => {
  const BLOB_CLIENT = "https://esm.sh/@vercel/blob@3.0.1/client";
  const input = document.getElementById("server-file");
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

  const fmtSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

  function setStatus(text, isError) {
    statusEl.textContent = text;
    statusEl.classList.toggle("error", Boolean(isError));
  }
  function setBar(pct) {
    bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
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
        body: JSON.stringify({ url: blob.url, name: file.name, cols: 120, sat: 1.4, bri: 1.3, glow: 0.3 })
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

  input.addEventListener("change", () => {
    const file = input.files && input.files[0];
    if (file) handleFile(file);
  });
})();
