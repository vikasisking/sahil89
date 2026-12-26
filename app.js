(() => {
  const STORAGE_KEY_API = "autoclip_api_key";
  const STORAGE_KEY_URL = "autoclip_api_base_url";
  const STORAGE_KEY_ACTIVE_JOB = "autoclip_active_job_id";
  const DEFAULT_API_BASE = "https://api.yourdomain.com";
  const POLL_INTERVAL_MS = 5000;

  const apiBaseInput = document.getElementById("apiBaseUrl");
  const apiKeyInput = document.getElementById("apiKey");
  const toggleKeyBtn = document.getElementById("toggleKeyBtn");

  const tabNewJob = document.getElementById("tabNewJob");
  const tabHistory = document.getElementById("tabHistory");
  const newJobPanel = document.getElementById("newJobPanel");
  const historyPanel = document.getElementById("historyPanel");
  const historyList = document.getElementById("historyList");
  const refreshHistoryBtn = document.getElementById("refreshHistoryBtn");

  const clipForm = document.getElementById("clipForm");
  const youtubeUrlInput = document.getElementById("youtubeUrl");
  const jobModeSelect = document.getElementById("jobMode");
  const maxClipsField = document.getElementById("maxClipsField");
  const maxClipsSelect = document.getElementById("maxClips");
  const cropModeSelect = document.getElementById("cropMode");
  const manualRangeRow = document.getElementById("manualRangeRow");
  const manualStartInput = document.getElementById("manualStart");
  const manualEndInput = document.getElementById("manualEnd");

  const subtitleLanguageSelect = document.getElementById("subtitleLanguage");
  const subtitleStyleField = document.getElementById("subtitleStyleField");
  const subtitleStyleSelect = document.getElementById("subtitleStyle");
  const burnToggleWrap = document.getElementById("burnToggleWrap");
  const burnSubtitlesCheck = document.getElementById("burnSubtitles");
  const generateThumbnailCheck = document.getElementById("generateThumbnail");
  const submitBtn = document.getElementById("submitBtn");

  const statusBox = document.getElementById("statusBox");
  const statusText = document.getElementById("statusText");
  const progressPercent = document.getElementById("progressPercent");
  const progressBar = document.getElementById("progressBar");
  const jobMeta = document.getElementById("jobMeta");
  const etaText = document.getElementById("etaText");
  const errorBox = document.getElementById("errorBox");

  const resultsSection = document.getElementById("resultsSection");
  const resultsTitle = document.getElementById("resultsTitle");
  const resultsCount = document.getElementById("resultsCount");
  const downloadAllBtn = document.getElementById("downloadAllBtn");
  const clipsGrid = document.getElementById("clipsGrid");

  let pollTimer = null;
  let activeObjectUrls = [];
  let currentJobIdForZip = null;

  // Load saved connection settings
  apiBaseInput.value = localStorage.getItem(STORAGE_KEY_URL) || DEFAULT_API_BASE;
  apiKeyInput.value = localStorage.getItem(STORAGE_KEY_API) || "";

  apiBaseInput.addEventListener("change", () => {
    localStorage.setItem(STORAGE_KEY_URL, getApiBase());
  });
  apiKeyInput.addEventListener("change", () => {
    localStorage.setItem(STORAGE_KEY_API, apiKeyInput.value.trim());
  });

  toggleKeyBtn.addEventListener("click", () => {
    const isHidden = apiKeyInput.type === "password";
    apiKeyInput.type = isHidden ? "text" : "password";
    toggleKeyBtn.textContent = isHidden ? "Hide" : "Show";
  });

  // Mode & Subtitle Language UI toggles
  jobModeSelect.addEventListener("change", () => {
    const isManual = jobModeSelect.value === "manual";
    manualRangeRow.classList.toggle("hidden", !isManual);
    maxClipsField.classList.toggle("hidden", isManual);
  });

  subtitleLanguageSelect.addEventListener("change", () => {
    const isNone = subtitleLanguageSelect.value === "none";
    subtitleStyleSelect.disabled = isNone;
    burnSubtitlesCheck.disabled = isNone;
    subtitleStyleField.style.opacity = isNone ? "0.5" : "1";
    burnToggleWrap.style.opacity = isNone ? "0.5" : "1";
  });

  // Tabs
  tabNewJob.addEventListener("click", () => {
    tabNewJob.classList.add("active");
    tabHistory.classList.remove("active");
    newJobPanel.classList.remove("hidden");
    historyPanel.classList.add("hidden");
  });

  tabHistory.addEventListener("click", () => {
    tabHistory.classList.add("active");
    tabNewJob.classList.remove("active");
    historyPanel.classList.remove("hidden");
    newJobPanel.classList.add("hidden");
    loadHistory();
  });

  refreshHistoryBtn.addEventListener("click", loadHistory);

  function getApiBase() {
    return apiBaseInput.value.trim().replace(/\/+$/, "");
  }

  function getApiKey() {
    return apiKeyInput.value.trim();
  }

  function parseTimeInput(raw) {
    const val = (raw || "").trim();
    if (!val) return null;
    if (/^\d+(\.\d+)?$/.test(val)) return Number(val);
    const parts = val.split(":").map((p) => Number(p.trim()));
    if (parts.some((n) => Number.isNaN(n) || n < 0)) return null;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  }

  function formatEta(seconds) {
    if (seconds == null || seconds <= 0) return "";
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins === 0) return `Estimated time remaining: ~${secs}s`;
    return `Estimated time remaining: ~${mins}m ${secs}s`;
  }

  function showError(msg) {
    errorBox.textContent = msg;
    errorBox.classList.remove("hidden");
  }

  function clearError() {
    errorBox.textContent = "";
    errorBox.classList.add("hidden");
  }

  function revokeObjectUrls() {
    for (const url of activeObjectUrls) {
      URL.revokeObjectURL(url);
    }
    activeObjectUrls = [];
  }

  function stopPolling() {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function setProgress(pct, stepText, jobId, etaSeconds) {
    statusBox.classList.remove("hidden");
    const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
    progressBar.style.width = `${safePct}%`;
    progressPercent.textContent = `${safePct}%`;
    statusText.textContent = stepText || "Processing...";
    jobMeta.textContent = jobId ? `Job ID: ${jobId} · Polling every 5s` : "";
    etaText.textContent = formatEta(etaSeconds);
  }

  async function apiFetch(path, options = {}) {
    const base = getApiBase();
    const key = getApiKey();
    if (!base) throw new Error("Please enter your Backend API URL.");
    if (!key) throw new Error("Please enter your API Secret Key.");

    const headers = {
      ...(options.headers || {}),
      "X-API-Key": key,
    };

    const res = await fetch(`${base}${path}`, { ...options, headers });
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const data = await res.json();
        if (data && data.detail) detail = data.detail;
      } catch (_) {}
      const err = new Error(detail);
      err.status = res.status;
      throw err;
    }
    return res;
  }

  async function fetchProtectedBlobUrl(path) {
    const res = await apiFetch(path, { method: "GET" });
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    activeObjectUrls.push(objUrl);
    return objUrl;
  }

  async function downloadProtectedFile(path, filename, btn) {
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Downloading...";
    try {
      const res = await apiFetch(path, { method: "GET" });
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
    } catch (err) {
      showError(`Download failed: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  downloadAllBtn.addEventListener("click", () => {
    if (!currentJobIdForZip) return;
    downloadProtectedFile(
      `/api/jobs/${currentJobIdForZip}/download-all`,
      `autoclip_${currentJobIdForZip}.zip`,
      downloadAllBtn
    );
  });

  function createMetaBlock(label, text) {
    const block = document.createElement("div");
    block.className = "meta-block";

    const header = document.createElement("div");
    header.className = "meta-header";

    const lbl = document.createElement("span");
    lbl.className = "meta-label";
    lbl.textContent = label;

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn-secondary btn-sm";
    copyBtn.textContent = "Copy";
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        copyBtn.textContent = "Copied!";
        setTimeout(() => {
          copyBtn.textContent = "Copy";
        }, 1500);
      } catch (_) {
        copyBtn.textContent = "Failed";
      }
    });

    header.appendChild(lbl);
    header.appendChild(copyBtn);

    const val = document.createElement("div");
    val.className = "meta-value";
    val.textContent = text;

    block.appendChild(header);
    block.appendChild(val);
    return block;
  }

  async function renderClips(clips, jobId, heading = "Generated Clips") {
    revokeObjectUrls();
    clipsGrid.innerHTML = "";
    currentJobIdForZip = jobId;
    resultsTitle.textContent = heading;
    resultsCount.textContent = `${clips.length} clip${clips.length === 1 ? "" : "s"}`;
    downloadAllBtn.classList.toggle("hidden", clips.length < 2);
    resultsSection.classList.remove("hidden");

    for (const clip of clips) {
      const card = document.createElement("article");
      card.className = "clip-card";

      const videoWrap = document.createElement("div");
      videoWrap.className = "clip-video-wrap";
      const video = document.createElement("video");
      video.controls = true;
      video.playsInline = true;
      video.preload = "metadata";
      videoWrap.appendChild(video);

      fetchProtectedBlobUrl(clip.video_url)
        .then((objUrl) => {
          video.src = objUrl;
        })
        .catch(() => {
          videoWrap.innerHTML = `<span style="color:#94a3b8;font-size:0.85rem;">Preview unavailable</span>`;
        });

      const body = document.createElement("div");
      body.className = "clip-body";

      const top = document.createElement("div");
      top.className = "clip-top";
      top.innerHTML = `
        <span class="score-badge">Hook Score: ${clip.hook_score}/10</span>
        <span class="time-badge">${clip.start}s – ${clip.end}s (${clip.duration}s)</span>
      `;
      body.appendChild(top);

      body.appendChild(createMetaBlock("Title", clip.title || ""));
      body.appendChild(createMetaBlock("Description", clip.description || ""));
      body.appendChild(createMetaBlock("Hashtags", (clip.hashtags || []).join(" ")));
      body.appendChild(createMetaBlock("YouTube Tags", (clip.tags || []).join(", ")));

      const dlRow = document.createElement("div");
      dlRow.className = "download-row";

      const dlMp4Btn = document.createElement("button");
      dlMp4Btn.type = "button";
      dlMp4Btn.className = "btn-secondary";
      dlMp4Btn.textContent = "Download .mp4";
      dlMp4Btn.addEventListener("click", () =>
        downloadProtectedFile(clip.video_url, clip.video_filename, dlMp4Btn)
      );
      dlRow.appendChild(dlMp4Btn);

      if (clip.srt_url && clip.srt_filename) {
        const dlSrtBtn = document.createElement("button");
        dlSrtBtn.type = "button";
        dlSrtBtn.className = "btn-secondary";
        dlSrtBtn.textContent = "Download .srt";
        dlSrtBtn.addEventListener("click", () =>
          downloadProtectedFile(clip.srt_url, clip.srt_filename, dlSrtBtn)
        );
        dlRow.appendChild(dlSrtBtn);
      }

      if (clip.thumb_url && clip.thumb_filename) {
        const dlThumbBtn = document.createElement("button");
        dlThumbBtn.type = "button";
        dlThumbBtn.className = "btn-secondary";
        dlThumbBtn.textContent = "Thumbnail .jpg";
        dlThumbBtn.addEventListener("click", () =>
          downloadProtectedFile(clip.thumb_url, clip.thumb_filename, dlThumbBtn)
        );
        dlRow.appendChild(dlThumbBtn);
      }

      body.appendChild(dlRow);
      card.appendChild(videoWrap);
      card.appendChild(body);
      clipsGrid.appendChild(card);
    }
  }

  async function loadHistory() {
    historyList.innerHTML = `<p class="history-sub">Loading job history...</p>`;
    try {
      const res = await apiFetch("/api/history", { method: "GET" });
      const data = await res.json();
      const jobs = data.jobs || [];

      if (!jobs.length) {
        historyList.innerHTML = `<p class="history-sub">No completed jobs yet.</p>`;
        return;
      }

      historyList.innerHTML = "";
      for (const job of jobs) {
        const item = document.createElement("div");
        item.className = "history-item";
        const firstTitle = (job.clips && job.clips[0] && job.clips[0].title) || job.url;
        const created = new Date(job.created_at).toLocaleString();
        const clipCount = (job.clips || []).length;

        item.innerHTML = `
          <div class="history-info">
            <span class="history-title">${firstTitle}</span>
            <span class="history-sub">${created} &middot; ${clipCount} clip(s) &middot; ${job.subtitle_language} &middot; ${job.crop_mode}</span>
          </div>
          <button type="button" class="btn-secondary btn-sm">Open Clips</button>
        `;
        item.addEventListener("click", () => {
          renderClips(job.clips || [], job.job_id, `Archived Job (${job.job_id})`);
          resultsSection.scrollIntoView({ behavior: "smooth" });
        });
        historyList.appendChild(item);
      }
    } catch (err) {
      historyList.innerHTML = `<p class="error-box">${err.message}</p>`;
    }
  }

  function startPolling(jobId) {
    stopPolling();
    localStorage.setItem(STORAGE_KEY_ACTIVE_JOB, jobId);
    submitBtn.disabled = true;
    submitBtn.textContent = "Processing...";
    pollTimer = setInterval(() => pollJob(jobId), POLL_INTERVAL_MS);
    pollJob(jobId);
  }

  async function resumeActiveOrCompletedJob() {
    if (!getApiBase() || !getApiKey()) return;
    const savedJobId = localStorage.getItem(STORAGE_KEY_ACTIVE_JOB);

    try {
      // 1. Check if the server currently has an active job
      const qRes = await apiFetch("/api/queue", { method: "GET" });
      const qData = await qRes.json();
      if (qData.busy && qData.active_job && qData.active_job.job_id) {
        const active = qData.active_job;
        setProgress(active.progress, active.step, active.job_id, active.eta_seconds);
        startPolling(active.job_id);
        return;
      }

      // 2. If server is idle but we had a saved job, fetch its final result
      if (savedJobId) {
        await pollJob(savedJobId);
      }
    } catch (_) {
      // Ignore silent resume errors if user hasn't configured settings yet
    }
  }

  async function pollJob(jobId) {
    try {
      const res = await apiFetch(`/api/jobs/${jobId}`, { method: "GET" });
      const data = await res.json();
      setProgress(data.progress, data.step, jobId, data.eta_seconds);

      if (data.status === "completed") {
        stopPolling();
        localStorage.removeItem(STORAGE_KEY_ACTIVE_JOB);
        submitBtn.disabled = false;
        submitBtn.textContent = "Generate Clips";
        await renderClips(data.clips || [], jobId, "Generated Clips");
      } else if (data.status === "failed") {
        stopPolling();
        localStorage.removeItem(STORAGE_KEY_ACTIVE_JOB);
        submitBtn.disabled = false;
        submitBtn.textContent = "Generate Clips";
        showError(data.error || "Job failed on server.");
      }
    } catch (err) {
      // Stop only on auth/not-found errors; keep polling across mobile sleep/network hiccups
      if (err.status === 401 || err.status === 404) {
        stopPolling();
        if (err.status === 404) localStorage.removeItem(STORAGE_KEY_ACTIVE_JOB);
        submitBtn.disabled = false;
        submitBtn.textContent = "Generate Clips";
        showError(`Polling error: ${err.message}`);
      }
    }
  }

  // Resume automatically on page load and whenever mobile browser tab returns to foreground
  window.addEventListener("load", resumeActiveOrCompletedJob);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      const savedJobId = localStorage.getItem(STORAGE_KEY_ACTIVE_JOB);
      if (savedJobId) {
        pollJob(savedJobId);
      } else {
        resumeActiveOrCompletedJob();
      }
    }
  });

  clipForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearError();
    stopPolling();
    resultsSection.classList.add("hidden");
    revokeObjectUrls();

    localStorage.setItem(STORAGE_KEY_URL, getApiBase());
    localStorage.setItem(STORAGE_KEY_API, getApiKey());

    const mode = jobModeSelect.value;
    let manualStart = null;
    let manualEnd = null;
    if (mode === "manual") {
      manualStart = parseTimeInput(manualStartInput.value);
      manualEnd = parseTimeInput(manualEndInput.value);
      if (manualStart === null || manualEnd === null || manualEnd <= manualStart) {
        showError("Please enter valid Manual Start and End times (e.g. 01:20 to 02:05).");
        return;
      }
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Submitting...";

    try {
      const payload = {
        url: youtubeUrlInput.value.trim(),
        max_clips: Number(maxClipsSelect.value),
        burn_subtitles: burnSubtitlesCheck.checked,
        subtitle_style: subtitleStyleSelect.value,
        subtitle_language: subtitleLanguageSelect.value,
        crop_mode: cropModeSelect.value,
        mode,
        manual_start: manualStart,
        manual_end: manualEnd,
        generate_thumbnail: generateThumbnailCheck.checked,
      };

      const res = await apiFetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      const jobId = data.job_id;

      setProgress(2, "Queued", jobId, 240);
      startPolling(jobId);
    } catch (err) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Generate Clips";
      if (err.status === 429) {
        showError("Another video job is already running — attaching to its live progress...");
        await resumeActiveOrCompletedJob();
      } else {
        showError(err.message || "Failed to submit job.");
      }
    }
  });
})();
