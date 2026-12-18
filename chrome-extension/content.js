(() => {
  if (window.__boltDmOverlayInit) return;
  window.__boltDmOverlayInit = true;

  const MIN_WIDTH = 200;
  const MIN_HEIGHT = 120;
  const CURRENT_HOST = (location.hostname || "").toLowerCase();

  let enabled = true;
  let sitePaused = false;
  let activeVideo = null;
  let dismissedVideos = new WeakSet();
  let hasSniffedMedia = false;
  let isYtdlpSite = false;
  let selectedQuality = "best";
  let popoverOpen = false;
  let hoverBar = false;
  let probedDirectSize = 0;
  let probedKind = "mp4";
  let probedVariants = [];

  const QUALITIES = [
    { id: "best", label: "Best", sub: "AUTO", kbps: 4800 },
    { id: "1080", label: "1080p", sub: "MP4", kbps: 4500 },
    { id: "720", label: "720p", sub: "MP4", kbps: 2500 },
    { id: "480", label: "480p", sub: "MP4", kbps: 1200 },
    { id: "360", label: "360p", sub: "MP4", kbps: 700 },
    { id: "audio", label: "Audio", sub: "MP3", kbps: 128 },
  ];

  function formatSizeMB(bytes, approx = false) {
    if (!bytes || bytes <= 0) return "";
    const prefix = approx ? "~" : "";
    const gb = bytes / (1024 * 1024 * 1024);
    if (gb >= 1) return `${prefix}${gb.toFixed(2)} GB`;
    const mb = bytes / (1024 * 1024);
    if (mb >= 1) return `${prefix}${mb.toFixed(1)} MB`;
    const kb = bytes / 1024;
    return `${prefix}${Math.round(kb)} KB`;
  }

  function getSizeLabelForQuality(q) {
    const duration = activeVideo && Number.isFinite(activeVideo.duration) && activeVideo.duration > 0 ? activeVideo.duration : 0;

    // 1. Exact direct file size for "best"
    if (q.id === "best" && probedDirectSize > 0) {
      return formatSizeMB(probedDirectSize, false);
    }

    // 2. Matched HLS manifest variant
    if (probedVariants.length > 0) {
      if (q.id === "best") {
        const topVar = probedVariants.reduce((a, b) => ((b.bandwidth || 0) > (a.bandwidth || 0) ? b : a), probedVariants[0]);
        if (topVar?.size > 0) return formatSizeMB(topVar.size, true);
      } else {
        const targetH = parseInt(q.id, 10);
        if (!Number.isNaN(targetH)) {
          const match = probedVariants.find((v) => v.height === targetH);
          if (match?.size > 0) return formatSizeMB(match.size, true);
        }
      }
    }

    // 3. Fallback bitrate estimate when video duration is known
    if (duration > 0 && q.kbps) {
      const estBytes = Math.round(((q.kbps * 1000) / 8) * duration);
      return formatSizeMB(estBytes, true);
    }

    return "";
  }

  chrome.runtime
    .sendMessage({ type: "getTabMedia" })
    .then((res) => {
      if (res?.ok) {
        hasSniffedMedia = (res.items?.length || 0) > 0;
        isYtdlpSite = !!res.isYtdlp;
        pickAndPosition();
      }
    })
    .catch(() => {});

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "mediaDetected") {
      hasSniffedMedia = (msg.count || 0) > 0;
      pickAndPosition();
    }
  });

  chrome.storage.local.get({ showFloatingBtn: true, pausedDomains: [] }).then((cfg) => {
    enabled = cfg.showFloatingBtn !== false;
    sitePaused = Array.isArray(cfg.pausedDomains) && cfg.pausedDomains.includes(CURRENT_HOST);
    if (!enabled || sitePaused) hide();
    else pickAndPosition();
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.showFloatingBtn) {
      enabled = changes.showFloatingBtn.newValue !== false;
    }
    if (changes.pausedDomains) {
      const list = changes.pausedDomains.newValue;
      sitePaused = Array.isArray(list) && list.includes(CURRENT_HOST);
    }
    if (!enabled || sitePaused) hide();
    else pickAndPosition();
  });

  // Isolated Shadow DOM host so host website CSS never overrides fonts, spacing, or z-index
  const host = document.createElement("div");
  host.style.cssText =
    "position:fixed;top:0;left:0;z-index:2147483647;pointer-events:none;display:none;";
  const shadow = host.attachShadow({ mode: "closed" });

  const style = document.createElement("style");
  style.textContent = `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    .wrap {
      position: relative;
      pointer-events: auto;
      font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
      opacity: 0.48;
      transition: opacity 0.2s ease;
      user-select: none;
    }
    .wrap:hover, .wrap.active {
      opacity: 1;
    }
    .bar {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: rgba(15, 17, 23, 0.88);
      color: #f1f5f9;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 999px;
      padding: 4px 6px 4px 4px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
      backdrop-filter: blur(10px);
    }
    .dl-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 26px;
      padding: 0 11px;
      border: none;
      border-radius: 999px;
      background: linear-gradient(135deg, #2ee6ff, #8b5cf6);
      color: #ffffff;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: opacity 0.15s, background 0.15s;
    }
    .dl-btn:hover { opacity: 0.92; }
    .dl-btn.sent { background: #10b981; }
    .dl-btn.err { background: #ef4444; }
    .qual-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 26px;
      padding: 0 9px;
      border-radius: 999px;
      background: #141722;
      border: 1px solid rgba(255, 255, 255, 0.08);
      color: #e2e8f0;
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      transition: border-color 0.15s;
    }
    .qual-btn:hover { border-color: rgba(124, 92, 255, 0.65); }
    .close-btn {
      width: 24px;
      height: 24px;
      border: none;
      border-radius: 999px;
      background: transparent;
      color: #94a3b8;
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background 0.15s, color 0.15s;
    }
    .close-btn:hover {
      background: rgba(255, 255, 255, 0.1);
      color: #ffffff;
    }
    .popover {
      position: absolute;
      right: 0;
      top: calc(100% + 6px);
      width: 176px;
      background: #0e1017;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 12px;
      padding: 5px;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.7);
      display: none;
      flex-direction: column;
      gap: 2px;
    }
    .popover.open { display: flex; }
    .popover.flip-up {
      top: auto;
      bottom: calc(100% + 6px);
    }
    .opt {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 8px;
      border: none;
      border-left: 2px solid transparent;
      border-radius: 8px;
      background: transparent;
      color: #e2e8f0;
      font-size: 12px;
      cursor: pointer;
      text-align: left;
      transition: background 0.12s;
    }
    .opt:hover { background: #141722; }
    .opt.selected {
      background: rgba(124, 92, 255, 0.16);
      border-left-color: #7c5cff;
      color: #ffffff;
    }
    .opt-meta {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-size: 10px;
    }
    .opt-sub {
      color: #64748b;
    }
    .opt-size {
      color: #cbd5e1;
      font-weight: 500;
    }
    .opt-sep {
      height: 1px;
      background: rgba(255, 255, 255, 0.08);
      margin: 3px 0;
    }
    .mute-opt {
      color: #94a3b8;
      font-size: 11px;
    }
    .mute-opt:hover { color: #fca5a5; }
  `;

  const wrap = document.createElement("div");
  wrap.className = "wrap";

  const bar = document.createElement("div");
  bar.className = "bar";

  const dlBtn = document.createElement("button");
  dlBtn.className = "dl-btn";
  dlBtn.type = "button";
  dlBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" fill="currentColor"/></svg><span>Download</span>`;

  const qualBtn = document.createElement("button");
  qualBtn.className = "qual-btn";
  qualBtn.type = "button";
  qualBtn.textContent = "Best ▾";

  const closeBtn = document.createElement("button");
  closeBtn.className = "close-btn";
  closeBtn.type = "button";
  closeBtn.textContent = "×";
  closeBtn.title = "Hide for this video";

  const popover = document.createElement("div");
  popover.className = "popover";

  function renderPopover() {
    popover.innerHTML = "";
    const subTag = probedKind === "hls" ? "HLS" : probedKind === "dash" ? "DASH" : null;
    for (const q of QUALITIES) {
      const opt = document.createElement("button");
      opt.type = "button";
      opt.className = `opt${q.id === selectedQuality ? " selected" : ""}`;
      const sizeStr = getSizeLabelForQuality(q);
      const subLabel = q.id === "audio" ? "MP3" : subTag || q.sub;
      opt.innerHTML = `<span>${q.label}</span><span class="opt-meta"><span class="opt-sub">${subLabel}</span>${sizeStr ? `<span class="opt-size">${sizeStr}</span>` : ""}</span>`;
      opt.addEventListener("click", (e) => {
        e.stopPropagation();
        selectedQuality = q.id;
        qualBtn.textContent = `${q.label} ▾`;
        closePopover();
        renderPopover();
      });
      popover.appendChild(opt);
    }

    if (CURRENT_HOST) {
      const sep = document.createElement("div");
      sep.className = "opt-sep";
      popover.appendChild(sep);

      const muteBtn = document.createElement("button");
      muteBtn.type = "button";
      muteBtn.className = "opt mute-opt";
      muteBtn.textContent = `Mute on ${CURRENT_HOST}`;
      muteBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const cfg = await chrome.storage.local.get({ pausedDomains: [] });
        const next = Array.from(new Set([...(cfg.pausedDomains || []), CURRENT_HOST]));
        await chrome.storage.local.set({ pausedDomains: next });
        sitePaused = true;
        closePopover();
        hide();
      });
      popover.appendChild(muteBtn);
    }
  }

  function closePopover() {
    popoverOpen = false;
    popover.classList.remove("open", "flip-up");
    if (!hoverBar) wrap.classList.remove("active");
  }

  qualBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    popoverOpen = !popoverOpen;
    if (popoverOpen) {
      renderPopover();
      const rect = bar.getBoundingClientRect();
      const flip = window.innerHeight - rect.bottom < 220;
      popover.classList.toggle("flip-up", flip);
      popover.classList.add("open");
      wrap.classList.add("active");

      const src = activeVideo?.currentSrc || activeVideo?.src || "";
      const duration = activeVideo && Number.isFinite(activeVideo.duration) ? activeVideo.duration : 0;
      chrome.runtime
        .sendMessage({ type: "probeOverlayMedia", src, duration })
        .then((res) => {
          if (res?.ok) {
            probedDirectSize = res.directSize || 0;
            probedKind = res.kind || "mp4";
            probedVariants = Array.isArray(res.variants) ? res.variants : [];
            if (popoverOpen) renderPopover();
          }
        })
        .catch(() => {});
    } else {
      closePopover();
    }
  });

  wrap.addEventListener("mouseenter", () => {
    hoverBar = true;
    wrap.classList.add("active");
  });
  wrap.addEventListener("mouseleave", () => {
    hoverBar = false;
    if (!popoverOpen) wrap.classList.remove("active");
  });

  window.addEventListener("click", () => {
    if (popoverOpen) closePopover();
  });

  dlBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    closePopover();
    const labelSpan = dlBtn.querySelector("span");
    if (labelSpan) labelSpan.textContent = "Sending…";
    dlBtn.disabled = true;
    try {
      const src = activeVideo?.currentSrc || activeVideo?.src || "";
      const res = await chrome.runtime.sendMessage({
        type: "downloadFromOverlay",
        src,
        pageUrl: location.href,
        pageTitle: document.title,
        quality: selectedQuality,
      });
      if (res?.ok) {
        if (labelSpan) labelSpan.textContent = "Sent ✓";
        dlBtn.classList.add("sent");
      } else {
        if (labelSpan) labelSpan.textContent = "Offline";
        dlBtn.classList.add("err");
      }
    } catch {
      if (labelSpan) labelSpan.textContent = "Error";
      dlBtn.classList.add("err");
    }
    setTimeout(() => {
      if (labelSpan) labelSpan.textContent = "Download";
      dlBtn.classList.remove("sent", "err");
      dlBtn.disabled = false;
    }, 1800);
  });

  closeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (activeVideo) dismissedVideos.add(activeVideo);
    closePopover();
    hide();
  });

  bar.appendChild(dlBtn);
  bar.appendChild(qualBtn);
  bar.appendChild(closeBtn);
  wrap.appendChild(bar);
  wrap.appendChild(popover);
  shadow.appendChild(style);
  shadow.appendChild(wrap);
  document.documentElement.appendChild(host);

  function hide() {
    host.style.display = "none";
  }

  function findBestVideo() {
    const videos = Array.from(document.querySelectorAll("video"));
    let best = null;
    let bestArea = 0;
    for (const v of videos) {
      if (dismissedVideos.has(v)) continue;
      const r = v.getBoundingClientRect();
      if (r.width < MIN_WIDTH || r.height < MIN_HEIGHT) continue;
      if (r.bottom <= 0 || r.top >= window.innerHeight) continue;
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = v;
      }
    }
    return best;
  }

  function pickAndPosition() {
    if (!enabled || sitePaused) {
      hide();
      return;
    }
    // Hide cleanly in fullscreen unless hovered
    if (document.fullscreenElement && !hoverBar && !popoverOpen) {
      hide();
      return;
    }
    const v = findBestVideo();
    if (!v) {
      activeVideo = null;
      hide();
      return;
    }
    const src = v.currentSrc || v.src || "";
    const hasHttpSrc = /^https?:\/\//i.test(src);
    if (!hasSniffedMedia && !isYtdlpSite && !hasHttpSrc) {
      hide();
      return;
    }
    activeVideo = v;
    const r = v.getBoundingClientRect();
    const top = Math.max(8, r.top + 10);
    const left = Math.max(8, Math.min(window.innerWidth - 220, r.right - 210));
    host.style.top = `${top}px`;
    host.style.left = `${left}px`;
    host.style.display = "block";
  }

  setInterval(pickAndPosition, 1000);
  window.addEventListener("scroll", pickAndPosition, { passive: true });
  window.addEventListener("resize", pickAndPosition, { passive: true });
  document.addEventListener("fullscreenchange", pickAndPosition);
})();
