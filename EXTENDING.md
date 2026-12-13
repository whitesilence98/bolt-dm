# Extending Bolt DM

Bolt DM is structured so you can add new features cleanly without untangling spaghetti code.

## Project Layout

```
src-tauri/src/
  models.rs            # Shared Rust structs (DownloadTask, SegmentState, AppSettings)
  storage.rs           # JSON persistence in %LOCALAPPDATA%\bolt-dm\
  commands.rs          # Tauri #[tauri::command] handlers exposed to the UI
  engine/
    mod.rs             # DownloadManager state (tasks, cancellation tokens, HTTP client)
    probe.rs           # HEAD / Range=0-0 prober + filename extraction
    downloader.rs      # Multi-part worker pool, dynamic work-stealing, temp-file merger

src/
  types/download.ts    # TypeScript types mirroring models.rs
  services/tauriApi.ts # Single wrapper for all Tauri invoke() and listen() calls
  components/          # Modular UI components (AddDownloadModal, DownloadRow, SettingsModal)
  App.tsx              # Main shell, filters, and event listener
```

## How to Run

```powershell
cd C:\Users\kenko\Desktop\bolt-dm
npm install
npm run tauri dev
```

To build a standalone `.exe` installer:

```powershell
npm run tauri build
```

## Ideas & Where to Plug Them In

1. **Speed Limiter:** Add `max_speed_bps: Option<u64>` to `AppSettings` (`models.rs`) and sleep in `download_segment` (`engine/downloader.rs`) using a simple token bucket.
2. **Browser Extension Integration:** Add a tiny local HTTP listener (e.g., `axum` or `tiny_http` on `127.0.0.1:17890`) in `lib.rs` that accepts `{ url, filename, cookies }` from a Chrome/Firefox extension and calls `spawn_download`.
3. **Video/HLS Grabber (`yt-dlp` / `ffmpeg`):** Add a new command in `commands.rs` that spawns `yt-dlp` as a subprocess and streams its stdout progress to the UI via `app.emit(...)`.
4. **Download Queue / Max Concurrent:** Add a `tokio::sync::Semaphore` inside `DownloadManager` (`engine/mod.rs`) and acquire a permit at the start of `run_download`.
5. **Checksum Verification (SHA-256):** Compute the hash during the merge loop in `engine/downloader.rs` and display it on `DownloadRow.tsx`.
