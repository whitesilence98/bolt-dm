const BRIDGE_URL = "http://127.0.0.1:17890";

const statusBtn = document.getElementById("statusBtn");
const statusText = document.getElementById("statusText");
const mediaTitle = document.getElementById("mediaTitle");
const mediaList = document.getElementById("mediaList");
const toggleEnabled = document.getElementById("toggleEnabled");
const toggleFloating = document.getElementById("toggleFloating");
const toggleSitePause = document.getElementById("toggleSitePause");
const siteHostEl = document.getElementById("siteHost");
const minSizeInput = document.getElementById("minSizeMb");
const sizeDec = document.getElementById("sizeDec");
const sizeInc = document.getElementById("sizeInc");
const openAppBtn = document.getElementById("openAppBtn");
const openSettingsBtn = document.getElementById("openSettingsBtn");

let currentHost = "";
let pausedDomains = [];

function setSwitch(el, on) {
  el.classList.toggle("on", !!on);
  el.setAttribute("aria-checked", on ? "true" : "false");
}

function formatSize(bytes) {
  if (!bytes || bytes <= 0) return "";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

async function checkHealth() {
  statusBtn.className = "status-pill checking";
  statusText.textContent = "Checking…";
  try {
    const res = await fetch(`${BRIDGE_URL}/health`);
    if (res.ok) {
      statusBtn.className = "status-pill online";
      statusText.textContent = "Connected";
      return true;
    }
  } catch {
    // offline
  }
  statusBtn.className = "status-pill offline";
  statusText.textContent = "Offline · Retry";
  return false;
}

function renderMedia(items) {
  const list = Array.isArray(items) ? items : [];
  mediaTitle.textContent = `DETECTED ON THIS TAB (${list.length})`;
  mediaList.innerHTML = "";

  if (list.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No media detected on this tab yet — play a video to capture";
    mediaList.appendChild(empty);
    return;
  }

  for (const item of list) {
    const card = document.createElement("div");
    card.className = "media-card";

    const info = document.createElement("div");
    info.className = "media-info";

    const name = document.createElement("div");
    name.className = "media-name";
    name.textContent = item.filename || "Detected stream";
    name.title = item.url || "";

    const meta = document.createElement("div");
    meta.className = "media-meta";
    const isHls = /\.m3u8(\?|$)/i.test(item.url || "") || item.kind === "hls";
    const sizeStr = formatSize(item.size);
    meta.textContent = isHls
      ? `HLS Stream · Auto${sizeStr ? ` · ${sizeStr}` : ""}`
      : `${(item.ext || "MP4").toUpperCase()}${sizeStr ? ` · ${sizeStr}` : ""}`;

    info.appendChild(name);
    info.appendChild(meta);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "media-dl-btn";
    btn.textContent = "Download";
    btn.addEventListener("click", async () => {
      btn.textContent = "…";
      btn.disabled = true;
      try {
        const res = await chrome.runtime.sendMessage({
          type: "downloadMedia",
          item,
        });
        if (res?.ok) {
          btn.textContent = "✓";
          btn.classList.add("sent");
        } else {
          btn.textContent = "Retry";
          btn.disabled = false;
        }
      } catch {
        btn.textContent = "Retry";
        btn.disabled = false;
      }
    });

    card.appendChild(info);
    card.appendChild(btn);
    mediaList.appendChild(card);
  }
}

async function init() {
  const cfg = await chrome.storage.local.get({
    enabled: true,
    showFloatingBtn: true,
    minSizeMb: 0,
    pausedDomains: [],
  });

  pausedDomains = Array.isArray(cfg.pausedDomains) ? cfg.pausedDomains : [];
  setSwitch(toggleEnabled, cfg.enabled);
  setSwitch(toggleFloating, cfg.showFloatingBtn);
  minSizeInput.value = String(cfg.minSizeMb || 0);

  // Active tab hostname + sniffed media
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) {
      try {
        currentHost = new URL(tab.url).hostname.toLowerCase();
        siteHostEl.textContent = currentHost || "—";
        setSwitch(toggleSitePause, pausedDomains.includes(currentHost));
      } catch {
        siteHostEl.textContent = "—";
      }
    }
    if (typeof tab?.id === "number") {
      const res = await chrome.runtime.sendMessage({
        type: "getTabMedia",
        tabId: tab.id,
      });
      renderMedia(res?.items || []);
    }
  } catch {
    renderMedia([]);
  }

  statusBtn.addEventListener("click", () => {
    if (!statusBtn.classList.contains("online")) checkHealth();
  });

  toggleEnabled.addEventListener("click", () => {
    const next = !toggleEnabled.classList.contains("on");
    setSwitch(toggleEnabled, next);
    chrome.storage.local.set({ enabled: next });
  });

  toggleFloating.addEventListener("click", () => {
    const next = !toggleFloating.classList.contains("on");
    setSwitch(toggleFloating, next);
    chrome.storage.local.set({ showFloatingBtn: next });
  });

  toggleSitePause.addEventListener("click", () => {
    if (!currentHost) return;
    const next = !toggleSitePause.classList.contains("on");
    setSwitch(toggleSitePause, next);
    pausedDomains = next
      ? Array.from(new Set([...pausedDomains, currentHost]))
      : pausedDomains.filter((d) => d !== currentHost);
    chrome.storage.local.set({ pausedDomains });
    fetch(`${BRIDGE_URL}/ignore-domain`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ domain: currentHost, paused: next }),
    }).catch(() => {});
  });

  const saveMinSize = (val) => {
    const clean = Math.max(0, Math.min(9999, Math.round(Number(val) || 0)));
    minSizeInput.value = String(clean);
    chrome.storage.local.set({ minSizeMb: clean });
  };

  sizeDec.addEventListener("click", () => saveMinSize((Number(minSizeInput.value) || 0) - 1));
  sizeInc.addEventListener("click", () => saveMinSize((Number(minSizeInput.value) || 0) + 1));
  minSizeInput.addEventListener("change", () => saveMinSize(minSizeInput.value));

  openAppBtn.addEventListener("click", () => {
    fetch(`${BRIDGE_URL}/focus`, { method: "POST" }).catch(() => {});
  });

  openSettingsBtn.addEventListener("click", () => {
    fetch(`${BRIDGE_URL}/open-settings`, { method: "POST" }).catch(() => {});
  });

  checkHealth();
}

init();
