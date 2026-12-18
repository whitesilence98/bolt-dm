const BRIDGE_URL = "http://127.0.0.1:17890";

const statusEl = document.getElementById("status");
const enabledEl = document.getElementById("enabled");
const showFloatingBtnEl = document.getElementById("showFloatingBtn");
const minSizeEl = document.getElementById("minSizeMb");

async function checkHealth() {
  try {
    const res = await fetch(`${BRIDGE_URL}/health`);
    if (res.ok) {
      statusEl.textContent = "Connected";
      statusEl.className = "pill online";
      return;
    }
  } catch {
    // offline
  }
  statusEl.textContent = "Bolt DM Offline";
  statusEl.className = "pill offline";
}

async function init() {
  const cfg = await chrome.storage.local.get({
    enabled: true,
    showFloatingBtn: true,
    minSizeMb: 0,
  });

  enabledEl.checked = cfg.enabled;
  showFloatingBtnEl.checked = cfg.showFloatingBtn;
  minSizeEl.value = String(cfg.minSizeMb);

  enabledEl.addEventListener("change", () => {
    chrome.storage.local.set({ enabled: enabledEl.checked });
  });

  showFloatingBtnEl.addEventListener("change", () => {
    chrome.storage.local.set({ showFloatingBtn: showFloatingBtnEl.checked });
  });

  minSizeEl.addEventListener("change", () => {
    const val = Math.max(0, Number(minSizeEl.value) || 0);
    minSizeEl.value = String(val);
    chrome.storage.local.set({ minSizeMb: val });
  });

  checkHealth();
}

init();
