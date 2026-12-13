const BRIDGE_URL = "http://127.0.0.1:17890";

const DEFAULT_CONFIG = {
  enabled: true,
  minSizeMb: 0, // 0 = intercept all HTTP/HTTPS downloads
};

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

async function getCookieHeader(url) {
  try {
    const cookies = await chrome.cookies.getAll({ url });
    return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  } catch {
    return "";
  }
}

async function sendToBolt({ url, filename, referer }) {
  const cookies = await getCookieHeader(url);
  const res = await fetch(`${BRIDGE_URL}/download`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url,
      filename: filename || undefined,
      cookies: cookies || undefined,
      referer: referer || undefined,
      user_agent: navigator.userAgent,
    }),
  });
  return res.ok;
}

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
