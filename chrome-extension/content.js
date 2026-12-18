(() => {
  if (window.__boltDmOverlayInit) return;
  window.__boltDmOverlayInit = true;

  const MIN_WIDTH = 200;
  const MIN_HEIGHT = 120;

  let enabled = true;
  let activeVideo = null;
  let dismissedVideos = new WeakSet();
  let hasSniffedMedia = false;
  let isYtdlpSite = false;

  chrome.runtime.sendMessage({ type: "getTabMedia" }).then((res) => {
    if (res?.ok) {
      hasSniffedMedia = (res.items?.length || 0) > 0;
      isYtdlpSite = !!res.isYtdlp;
      pickAndPosition();
    }
  }).catch(() => {});

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "mediaDetected") {
      hasSniffedMedia = (msg.count || 0) > 0;
      pickAndPosition();
    }
  });

  chrome.storage.local.get({ showFloatingBtn: true }).then((cfg) => {
    enabled = cfg.showFloatingBtn !== false;
    if (!enabled) hide();
    else pickAndPosition();
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.showFloatingBtn) {
      enabled = changes.showFloatingBtn.newValue !== false;
      if (!enabled) hide();
      else pickAndPosition();
    }
  });

  // Isolated Shadow DOM host so page CSS never breaks our floating bar
  const host = document.createElement("div");
  host.style.cssText =
    "position:fixed;top:0;left:0;z-index:2147483647;pointer-events:none;display:none;";
  const shadow = host.attachShadow({ mode: "closed" });

  const style = document.createElement("style");
  style.textContent = `
    .bar {
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: rgba(15, 17, 23, 0.92);
      color: #e6e9f2;
      border: 1px solid rgba(59, 130, 246, 0.55);
      border-radius: 999px;
      padding: 4px 6px 4px 10px;
      font-family: "Segoe UI", system-ui, sans-serif;
      font-size: 12px;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
      backdrop-filter: blur(6px);
      user-select: none;
    }
    .dl-btn {
      background: #2563eb;
      color: #fff;
      border: none;
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s;
      white-space: nowrap;
    }
    .dl-btn:hover { background: #1d4ed8; }
    .dl-btn.sent { background: #16a34a; }
    .dl-btn.err { background: #dc2626; }
    .qual {
      background: #161922;
      color: #e6e9f2;
      border: 1px solid #2e364a;
      border-radius: 999px;
      padding: 3px 6px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      outline: none;
    }
    .qual:hover { border-color: #60a5fa; }
    .close-btn {
      background: transparent;
      border: none;
      color: #8b93a7;
      font-size: 14px;
      line-height: 1;
      padding: 2px 5px;
      cursor: pointer;
      border-radius: 999px;
    }
    .close-btn:hover { color: #fff; background: rgba(255,255,255,0.1); }
  `;

  const bar = document.createElement("div");
  bar.className = "bar";

  const dlBtn = document.createElement("button");
  dlBtn.className = "dl-btn";
  dlBtn.type = "button";
  dlBtn.textContent = "⚡ Download";

  const qualSelect = document.createElement("select");
  qualSelect.className = "qual";
  qualSelect.title = "Video quality";
  const qualities = [
    ["best", "Best"],
    ["1080", "1080p"],
    ["720", "720p"],
    ["480", "480p"],
    ["360", "360p"],
    ["audio", "Audio"],
  ];
  for (const [val, label] of qualities) {
    const opt = document.createElement("option");
    opt.value = val;
    opt.textContent = label;
    qualSelect.appendChild(opt);
  }

  const closeBtn = document.createElement("button");
  closeBtn.className = "close-btn";
  closeBtn.type = "button";
  closeBtn.title = "Hide for this video";
  closeBtn.textContent = "×";

  bar.appendChild(dlBtn);
  bar.appendChild(qualSelect);
  bar.appendChild(closeBtn);
  shadow.appendChild(style);
  shadow.appendChild(bar);

  function getMountRoot() {
    return document.fullscreenElement || document.documentElement || document.body;
  }

  function ensureMounted() {
    const root = getMountRoot();
    if (root && host.parentNode !== root) {
      root.appendChild(host);
    }
  }

  function hide() {
    host.style.display = "none";
  }

  function isVideoVisible(v) {
    if (!v || !v.isConnected || dismissedVideos.has(v)) return false;
    const r = v.getBoundingClientRect();
    if (r.width < MIN_WIDTH || r.height < MIN_HEIGHT) return false;
    if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) {
      return false;
    }
    const cs = getComputedStyle(v);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) {
      return false;
    }
    return true;
  }

  function hasDownloadableSource(v) {
    if (hasSniffedMedia || isYtdlpSite) return true;
    const src = v?.currentSrc || v?.src || "";
    return /^https?:\/\//i.test(src) && v.readyState >= 1;
  }

  function positionOver(video) {
    if (!enabled || !isVideoVisible(video) || !hasDownloadableSource(video)) {
      hide();
      return;
    }
    ensureMounted();
    host.style.display = "block";
    const rect = video.getBoundingClientRect();
    const barWidth = bar.offsetWidth || 200;
    const top = Math.max(8, Math.min(window.innerHeight - 40, rect.top + 10));
    const left = Math.max(8, Math.min(window.innerWidth - barWidth - 8, rect.right - barWidth - 10));
    host.style.top = `${top}px`;
    host.style.left = `${left}px`;
  }

  function pickBestVideo() {
    const videos = Array.from(document.querySelectorAll("video")).filter(isVideoVisible);
    if (!videos.length) return null;
    // Prefer actively playing video, otherwise largest visible video
    const playing = videos.find((v) => !v.paused && !v.ended);
    if (playing) return playing;
    videos.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    });
    return videos[0];
  }

  function pickAndPosition() {
    if (!enabled) {
      hide();
      return;
    }
    if (!isVideoVisible(activeVideo)) {
      activeVideo = pickBestVideo();
    }
    if (activeVideo) {
      positionOver(activeVideo);
    } else {
      hide();
    }
  }

  closeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (activeVideo) dismissedVideos.add(activeVideo);
    activeVideo = null;
    hide();
  });

  qualSelect.addEventListener("click", (e) => e.stopPropagation());
  qualSelect.addEventListener("mousedown", (e) => e.stopPropagation());

  function findVideoPermalink(video) {
    if (!video) return location.href;
    // Walk up a few ancestors (e.g. Facebook/X/Reddit feed cards) to find a direct video/reel link
    let node = video.parentElement;
    for (let depth = 0; depth < 12 && node; depth++) {
      const link = node.querySelector(
        'a[href*="/reel/"], a[href*="/videos/"], a[href*="/watch?v="], a[href*="/watch/?v="], a[href*="/status/"]'
      );
      if (link && link.href && /^https?:\/\//i.test(link.href)) {
        return link.href;
      }
      node = node.parentElement;
    }
    return location.href;
  }

  dlBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    e.preventDefault();
    const video = activeVideo || pickBestVideo();
    const src = video ? video.currentSrc || video.src || "" : "";
    const quality = qualSelect.value || "best";
    const resolvedPageUrl = findVideoPermalink(video);

    dlBtn.textContent = "Sending...";
    dlBtn.classList.remove("sent", "err");

    try {
      const res = await chrome.runtime.sendMessage({
        type: "downloadFromOverlay",
        src,
        quality,
        pageUrl: resolvedPageUrl,
        pageTitle: document.title,
      });
      if (res?.ok) {
        dlBtn.textContent = "✓ Sent";
        dlBtn.classList.add("sent");
      } else {
        dlBtn.textContent = res?.error || "Offline";
        dlBtn.classList.add("err");
      }
    } catch {
      dlBtn.textContent = "Reload Ext";
      dlBtn.classList.add("err");
    }

    setTimeout(() => {
      dlBtn.textContent = "⚡ Download";
      dlBtn.classList.remove("sent", "err");
    }, 2000);
  });

  function bindVideo(video) {
    if (video.__boltDmBound) return;
    video.__boltDmBound = true;
    const activate = () => {
      if (!dismissedVideos.has(video)) {
        activeVideo = video;
        positionOver(video);
      }
    };
    video.addEventListener("loadedmetadata", activate);
    video.addEventListener("canplay", activate);
    video.addEventListener("play", activate);
    video.addEventListener("mouseenter", activate);
  }

  function scan() {
    document.querySelectorAll("video").forEach(bindVideo);
    pickAndPosition();
  }

  scan();
  setInterval(scan, 500);

  const observer = new MutationObserver(() => scan());
  if (document.documentElement) {
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  document.addEventListener("fullscreenchange", () => {
    ensureMounted();
    pickAndPosition();
  });

  window.addEventListener("scroll", () => pickAndPosition(), true);
  window.addEventListener("resize", () => pickAndPosition());
})();
