const BRIDGE_URL = "http://127.0.0.1:17890";

const DEFAULT_CONFIG = {
  enabled: true,
  minSizeMb: 0, // 0 = intercept all HTTP/HTTPS downloads
  sniffMedia: true,
};

const MAX_MEDIA_PER_TAB = 50;
const MIN_DIRECT_MEDIA_BYTES = 100 * 1024; // 100 KB minimum for direct video/audio files

// Media MIME patterns
const MANIFEST_MIME_RE =
  /^(application\/vnd\.apple\.mpegurl|application\/x-mpegurl|audio\/mpegurl|audio\/x-mpegurl|application\/dash\+xml)/i;
const MEDIA_MIME_RE = /^(video|audio)\//i;

// URL extension patterns
const MANIFEST_EXT_RE = /\.(m3u8|mpd)(?:$|[?#])/i;
const DIRECT_MEDIA_EXT_RE = /\.(mp4|webm|mkv|mov|flv|m4v|mp3|m4a|aac|ogg|opus|flac)(?:$|[?#])/i;
// Skip raw stream chunks so the list stays clean (we capture the parent .m3u8/.mpd instead)
const SEGMENT_SKIP_RE = /\.(ts|m4s|m4f|cmfv|cmfa|vtt|srt|key)(?:$|[?#])/i;

async function getConfig() {
  const stored = await chrome.storage.local.get(DEFAULT_CONFIG);
  return { ...DEFAULT_CONFIG, ...stored };
}

async function isBoltRunning() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 700);
  try {
    const res = await fetch(`${BRIDGE_URL}/health`, { signal: ctrl.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function getCookieHeader(url, topLevelSite) {
  const seen = new Map();
  try {
    const cookies = await chrome.cookies.getAll({ url });
    for (const c of cookies) seen.set(c.name, c.value);
  } catch {
    // ignore
  }
  if (topLevelSite) {
    try {
      const partitioned = await chrome.cookies.getAll({
        url,
        partitionKey: { topLevelSite },
      });
      for (const c of partitioned) {
        if (!seen.has(c.name)) seen.set(c.name, c.value);
      }
    } catch {
      // partitionKey not supported or invalid
    }
  }
  return Array.from(seen.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

async function sendToBolt({ url, filename, referer, use_ytdlp, quality, headers }) {
  const mergedHeaders = { ...(headers || {}) };
  const hasCookie = Object.keys(mergedHeaders).some((k) => k.toLowerCase() === "cookie");
  let topLevelSite = "";
  try {
    if (referer) topLevelSite = new URL(referer).origin;
  } catch {
    // ignore
  }
  const cookies = hasCookie ? undefined : await getCookieHeader(url, topLevelSite);
  if (cookies) mergedHeaders["Cookie"] = cookies;
  if (referer && !Object.keys(mergedHeaders).some((k) => k.toLowerCase() === "referer")) {
    mergedHeaders["Referer"] = referer;
  }
  if (!Object.keys(mergedHeaders).some((k) => k.toLowerCase() === "user-agent")) {
    mergedHeaders["User-Agent"] = navigator.userAgent;
  }

  const res = await fetch(`${BRIDGE_URL}/download`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url,
      filename: filename || undefined,
      cookies: cookies || undefined,
      referer: referer || undefined,
      user_agent: navigator.userAgent,
      use_ytdlp: use_ytdlp || undefined,
      quality: quality || undefined,
      headers: mergedHeaders,
    }),
  });
  return res.ok;
}

// ---------- Per-tab sniffed media store (persisted in session storage) ----------

function tabKey(tabId) {
  return `media_${tabId}`;
}

async function getTabMedia(tabId) {
  const key = tabKey(tabId);
  const res = await chrome.storage.session.get(key);
  return Array.isArray(res[key]) ? res[key] : [];
}

async function setTabMedia(tabId, items) {
  const key = tabKey(tabId);
  await chrome.storage.session.set({ [key]: items });
  updateBadge(tabId, items.length);
  if (tabId >= 0) {
    chrome.tabs.sendMessage(tabId, { type: "mediaDetected", count: items.length }).catch(() => {});
  }
}

async function clearTabMedia(tabId) {
  await chrome.storage.session.remove(tabKey(tabId));
  updateBadge(tabId, 0);
}

function updateBadge(tabId, count) {
  if (tabId < 0) return;
  const text = count > 0 ? (count > 99 ? "99+" : String(count)) : "";
  chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  if (count > 0) {
    chrome.action.setBadgeBackgroundColor({ tabId, color: "#2563eb" }).catch(() => {});
  }
}

// Sites that must go through yt-dlp (SABR / MSE / split A+V)
const YTDLP_HOST_RE =
  /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|twitter\.com|x\.com|vimeo\.com|twitch\.tv|bilibili\.com|dailymotion\.com|soundcloud\.com|reddit\.com)$/i;

function isYtdlpPage(url) {
  try {
    return YTDLP_HOST_RE.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function classifyMedia(url, contentType) {
  const ct = (contentType || "").split(";")[0].trim().toLowerCase();

  // Skip YouTube SABR/videoplayback chunks (direct GET returns sabr.malformed_config; use yt-dlp instead)
  try {
    const parsed = new URL(url);
    if (
      parsed.hostname.endsWith("googlevideo.com") &&
      parsed.pathname.includes("/videoplayback")
    ) {
      return null;
    }
  } catch {
    // ignore
  }

  if (
    ct === "application/vnd.apple.mpegurl" ||
    ct === "application/x-mpegurl" ||
    ct === "audio/mpegurl" ||
    ct === "audio/x-mpegurl" ||
    /\.m3u8(?:$|[?#])/i.test(url)
  ) {
    return { kind: "hls", label: "HLS", ext: "mp4" };
  }

  if (ct === "application/dash+xml" || /\.mpd(?:$|[?#])/i.test(url)) {
    return { kind: "dash", label: "DASH", ext: "mp4" };
  }

  if (SEGMENT_SKIP_RE.test(url) || ct === "video/mp2t") {
    return null;
  }

  if (MEDIA_MIME_RE.test(ct) || DIRECT_MEDIA_EXT_RE.test(url)) {
    let ext = "mp4";
    const extMatch = url.match(DIRECT_MEDIA_EXT_RE);
    if (extMatch) {
      ext = extMatch[1].toLowerCase();
    } else if (ct.includes("webm")) {
      ext = "webm";
    } else if (ct.includes("mpeg") || ct.includes("mp3")) {
      ext = "mp3";
    } else if (ct.includes("ogg")) {
      ext = "ogg";
    } else if (ct.includes("aac") || ct.includes("mp4a")) {
      ext = "m4a";
    }
    const isAudio = ct.startsWith("audio/") || /^(mp3|m4a|aac|ogg|opus|flac)$/.test(ext);
    return {
      kind: isAudio ? "audio" : "video",
      label: ext.toUpperCase(),
      ext,
    };
  }

  return null;
}

function deriveFilename(url, pageTitle, ext) {
  if (pageTitle) {
    const cleanTitle = pageTitle
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 90);
    if (cleanTitle) {
      return `${cleanTitle}.${ext}`;
    }
  }
  try {
    const parsed = new URL(url);
    const seg = parsed.pathname.split("/").filter(Boolean).pop() || "video";
    const cleanSeg = decodeURIComponent(seg).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
    if (/\.[a-z0-9]{2,5}$/i.test(cleanSeg) && !/\.(m3u8|mpd)$/i.test(cleanSeg)) {
      return cleanSeg;
    }
    const base = cleanSeg.replace(/\.(m3u8|mpd)$/i, "") || "video";
    return `${base}.${ext}`;
  } catch {
    return `video.${ext}`;
  }
}

function getHeader(headers, name) {
  if (!headers) return "";
  const lower = name.toLowerCase();
  const h = headers.find((x) => x.name && x.name.toLowerCase() === lower);
  return h ? h.value || "" : "";
}

// ---------- Two-phase correlated request header snapshot ----------

const CAPTURE_HEADER_ALLOWLIST = new Set([
  "referer",
  "origin",
  "user-agent",
  "cookie",
  "authorization",
  "accept",
  "accept-language",
  "sec-fetch-site",
  "sec-fetch-mode",
  "sec-fetch-dest",
  "sec-ch-ua",
  "sec-ch-ua-mobile",
  "sec-ch-ua-platform",
]);

const REQUEST_HEADER_TTL_MS = 30_000;
const requestHeaderCache = new Map(); // requestId -> { headers, initiator, ts }

function evictStaleRequestHeaders() {
  const cutoff = Date.now() - REQUEST_HEADER_TTL_MS;
  for (const [reqId, entry] of requestHeaderCache.entries()) {
    if (entry.ts < cutoff) requestHeaderCache.delete(reqId);
  }
}

chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    if (details.tabId < 0 || !/^https?:\/\//i.test(details.url)) return;
    if (requestHeaderCache.size > 400) evictStaleRequestHeaders();

    const captured = {};
    if (Array.isArray(details.requestHeaders)) {
      for (const h of details.requestHeaders) {
        if (!h.name || h.value == null) continue;
        const lower = h.name.toLowerCase();
        if (CAPTURE_HEADER_ALLOWLIST.has(lower)) {
          captured[h.name] = h.value;
        }
      }
    }

    requestHeaderCache.set(details.requestId, {
      headers: captured,
      initiator: details.initiator || "",
      ts: Date.now(),
    });
  },
  { urls: ["<all_urls>"] },
  ["requestHeaders", "extraHeaders"]
);

// Sniff video/audio & HLS/DASH streams from network responses
chrome.webRequest.onHeadersReceived.addListener(
  async (details) => {
    const cachedReq = requestHeaderCache.get(details.requestId);
    if (cachedReq) requestHeaderCache.delete(details.requestId);

    if (details.tabId < 0) return;
    if (details.statusCode < 200 || details.statusCode >= 400) return;
    if (!/^https?:\/\//i.test(details.url)) return;

    const cfg = await getConfig();
    if (!cfg.sniffMedia) return;

    const contentType = getHeader(details.responseHeaders, "content-type");
    const media = classifyMedia(details.url, contentType);
    if (!media) return;

    const contentLengthRaw = getHeader(details.responseHeaders, "content-length");
    const contentRange = getHeader(details.responseHeaders, "content-range");
    let size = parseInt(contentLengthRaw, 10);
    if (Number.isNaN(size)) size = 0;

    // Prefer total size from Content-Range: bytes 0-1023/12345678
    if (contentRange) {
      const m = contentRange.match(/\/(\d+)\s*$/);
      if (m) {
        const total = parseInt(m[1], 10);
        if (!Number.isNaN(total) && total > size) size = total;
      }
    }

    const finalUrl = media.cleanUrl || details.url;
    const dedupeKey = media.dedupeKey || finalUrl;
    if (media.sizeHint && media.sizeHint > size) {
      size = media.sizeHint;
    }

    // Ignore tiny non-manifest media (e.g. UI sound effects, tiny previews)
    if (media.kind !== "hls" && media.kind !== "dash" && size > 0 && size < MIN_DIRECT_MEDIA_BYTES) {
      return;
    }

    let pageUrl = cachedReq?.initiator || details.initiator || "";
    let pageTitle = "";
    try {
      const tab = await chrome.tabs.get(details.tabId);
      if (tab?.url) pageUrl = tab.url;
      if (tab?.title) pageTitle = tab.title;
    } catch {
      // tab may have closed
    }

    // Build correlated headers + cookie fallback (including partitioned cookies)
    const headers = { ...(cachedReq?.headers || {}) };
    const hasCookie = Object.keys(headers).some((k) => k.toLowerCase() === "cookie");
    if (!hasCookie) {
      let topSite = "";
      try {
        topSite = new URL(cachedReq?.initiator || pageUrl).origin;
      } catch {
        // ignore
      }
      const fallbackCookie = await getCookieHeader(finalUrl, topSite);
      if (fallbackCookie) headers["Cookie"] = fallbackCookie;
    }

    const existing = await getTabMedia(details.tabId);
    // Deduplicate by dedupeKey (or URL)
    const idx = existing.findIndex((item) => (item.dedupeKey || item.url) === dedupeKey);
    if (idx !== -1) {
      let changed = false;
      if (size > (existing[idx].size || 0)) {
        existing[idx].size = size;
        changed = true;
      }
      if (Object.keys(headers).length > Object.keys(existing[idx].headers || {}).length) {
        existing[idx].headers = headers;
        changed = true;
      }
      if (changed) await setTabMedia(details.tabId, existing);
      return;
    }

    const entry = {
      url: finalUrl,
      dedupeKey,
      kind: media.kind,
      label: media.label,
      ext: media.ext,
      size,
      contentType,
      initiator: cachedReq?.initiator || details.initiator || "",
      headers,
      filename: deriveFilename(finalUrl, pageTitle, media.ext),
      referer: pageUrl,
      detectedAt: Date.now(),
    };

    const next = [entry, ...existing].slice(0, MAX_MEDIA_PER_TAB);
    await setTabMedia(details.tabId, next);
  },
  { urls: ["<all_urls>"] },
  ["responseHeaders", "extraHeaders"]
);

// Clear sniffed media when a tab navigates to a new page or closes
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading" && changeInfo.url) {
    clearTabMedia(tabId);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(tabKey(tabId)).catch(() => {});
});

// Message bridge for popup.js
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg?.type === "getTabMedia") {
      const targetTabId = typeof msg.tabId === "number" ? msg.tabId : sender?.tab?.id;
      const items = typeof targetTabId === "number" ? await getTabMedia(targetTabId) : [];
      const pageUrl = sender?.tab?.url || "";
      sendResponse({ ok: true, items, isYtdlp: isYtdlpPage(pageUrl) });
      return;
    }
    if (msg?.type === "clearTabMedia") {
      await clearTabMedia(msg.tabId);
      sendResponse({ ok: true });
      return;
    }
    if (msg?.type === "probeOverlayMedia") {
      const tabId = sender?.tab?.id;
      const duration = typeof msg.duration === "number" && Number.isFinite(msg.duration) && msg.duration > 0 ? msg.duration : 0;
      const items = typeof tabId === "number" ? await getTabMedia(tabId) : [];
      const top = items[0] || null;

      let directSize = top?.size || 0;
      let kind = top?.kind || "mp4";
      const variants = [];

      // 1. Parse HLS master playlist variants if top item is .m3u8
      if (top && top.kind === "hls" && top.url) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 2500);
          const resp = await fetch(top.url, { signal: ctrl.signal, credentials: "omit" });
          clearTimeout(timer);
          if (resp.ok) {
            const text = await resp.text();
            const lines = text.split(/\r?\n/);
            for (const line of lines) {
              if (!line.startsWith("#EXT-X-STREAM-INF:")) continue;
              const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
              const resMatch = line.match(/RESOLUTION=\d+x(\d+)/i);
              const bandwidth = bwMatch ? parseInt(bwMatch[1], 10) : 0;
              const height = resMatch ? parseInt(resMatch[1], 10) : 0;
              if (height > 0 || bandwidth > 0) {
                const estBytes = duration > 0 && bandwidth > 0 ? Math.round((bandwidth / 8) * duration) : 0;
                variants.push({ height, bandwidth, size: estBytes });
              }
            }
          }
        } catch {}
      }

      // 2. HEAD probe direct HTTP(S) video src if we don't have a size yet
      if (directSize <= 0 && variants.length === 0 && msg.src && /^https?:\/\//i.test(msg.src)) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 2500);
          const resp = await fetch(msg.src, { method: "HEAD", signal: ctrl.signal, credentials: "omit" });
          clearTimeout(timer);
          const cl = parseInt(resp.headers.get("content-length") || "0", 10);
          if (!Number.isNaN(cl) && cl > 0) directSize = cl;
        } catch {}
      }

      sendResponse({ ok: true, directSize, kind, variants });
      return;
    }
    if (msg?.type === "downloadFromOverlay") {
      const alive = await isBoltRunning();
      if (!alive) {
        sendResponse({ ok: false, error: "Bolt DM is not running" });
        return;
      }
      const tabId = sender?.tab?.id;
      const pageUrl = msg.pageUrl || sender?.tab?.url || "";
      const pageTitle = sender?.tab?.title || msg.pageTitle || "";
      const quality = msg.quality || "best";
      const ext = quality === "audio" ? "mp3" : "mp4";

      // 0. YouTube / social sites -> always use yt-dlp (handles SABR + A/V muxing)
      if (isYtdlpPage(pageUrl)) {
        const ok = await sendToBolt({
          url: pageUrl,
          filename: deriveFilename(pageUrl, pageTitle, ext),
          referer: pageUrl,
          use_ytdlp: true,
          quality,
        });
        sendResponse({ ok });
        return;
      }

      // 1. Latest sniffed stream for this tab (with correlated request headers)
      if (typeof tabId === "number" && tabId >= 0) {
        const items = await getTabMedia(tabId);
        if (items.length > 0) {
          const top = items[0];
          const ok = await sendToBolt({
            url: top.url,
            filename: top.filename,
            referer: top.referer || pageUrl,
            headers: top.headers,
            quality,
          });
          sendResponse({ ok });
          return;
        }
      }

      // 2. Fallback to direct HTTP(S) video src when no sniffed stream exists
      if (msg.src && /^https?:\/\//i.test(msg.src)) {
        const ok = await sendToBolt({
          url: msg.src,
          filename: deriveFilename(msg.src, pageTitle, ext),
          referer: pageUrl,
          quality,
        });
        sendResponse({ ok });
        return;
      }

      // 3. Fallback: send page URL via yt-dlp
      if (/^https?:\/\//i.test(pageUrl)) {
        const ok = await sendToBolt({
          url: pageUrl,
          filename: deriveFilename(pageUrl, pageTitle, ext),
          referer: pageUrl,
          use_ytdlp: true,
          quality,
        });
        sendResponse({ ok });
        return;
      }

      sendResponse({ ok: false, error: "No media found" });
      return;
    }
    if (msg?.type === "downloadMedia") {
      const alive = await isBoltRunning();
      if (!alive) {
        sendResponse({ ok: false, error: "Bolt DM is not running" });
        return;
      }
      const ok = await sendToBolt({
        url: msg.url,
        filename: msg.filename,
        referer: msg.referer,
        use_ytdlp: msg.use_ytdlp,
      });
      sendResponse({ ok });
      return;
    }
    sendResponse({ ok: false, error: "unknown message" });
  })();
  return true;
});

// Right-click "Download with Bolt DM" context menu
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "bolt-dm-download-link",
    title: "Download with Bolt DM",
    contexts: ["link", "image", "video", "audio"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "bolt-dm-download-link") return;
  const targetUrl = info.linkUrl || info.srcUrl;
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return;

  if (await isBoltRunning()) {
    await sendToBolt({
      url: targetUrl,
      referer: tab?.url || info.pageUrl,
    });
  }
});

// Intercept Chrome downloads automatically
chrome.downloads.onCreated.addListener(async (item) => {
  const cfg = await getConfig();
  if (!cfg.enabled) return;

  const url = item.finalUrl || item.url;
  if (!url || !/^https?:\/\//i.test(url)) return;

  // Respect per-site pause list
  try {
    const { pausedDomains = [] } = await chrome.storage.local.get({ pausedDomains: [] });
    const refHost = item.referrer ? new URL(item.referrer).hostname.toLowerCase() : "";
    const urlHost = new URL(url).hostname.toLowerCase();
    if (
      Array.isArray(pausedDomains) &&
      (pausedDomains.includes(urlHost) || (refHost && pausedDomains.includes(refHost)))
    ) {
      return;
    }
  } catch {}

  // Respect minimum file size if known
  if (cfg.minSizeMb > 0 && item.fileSize > 0) {
    if (item.fileSize < cfg.minSizeMb * 1024 * 1024) return;
  }

  // Only hijack if Bolt DM is actually running
  const alive = await isBoltRunning();
  if (!alive) return;

  try {
    // Cancel Chrome's built-in download immediately
    await chrome.downloads.cancel(item.id);
    await chrome.downloads.erase({ id: item.id });

    // Extract clean filename if Chrome already knows it
    const basename = item.filename
      ? item.filename.split(/[/\\]/).pop()
      : undefined;

    await sendToBolt({
      url,
      filename: basename,
      referer: item.referrer,
    });
  } catch (err) {
    console.error("Bolt DM intercept failed:", err);
  }
});
