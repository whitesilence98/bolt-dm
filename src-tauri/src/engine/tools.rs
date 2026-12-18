use crate::storage;
use reqwest::Client;
use std::path::{Path, PathBuf};
use tokio::fs;
use tokio::io::AsyncWriteExt;

const YTDLP_URL: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";
const FFMPEG_ZIP_URL: &str =
    "https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip";

pub fn bin_dir() -> PathBuf {
    storage::app_data_dir().join("bin")
}

fn cmd_works(exe: &str, arg: &str) -> bool {
    let mut cmd = std::process::Command::new(exe);
    cmd.arg(arg);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.output().map(|o| o.status.success()).unwrap_or(false)
}

async fn download_to_file(client: &Client, url: &str, dest: &Path) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Failed to create bin dir: {e}"))?;
    }

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Failed to download {url}: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Download failed with HTTP {} for {url}", resp.status()));
    }

    let tmp = dest.with_extension("tmp");
    let mut file = fs::File::create(&tmp)
        .await
        .map_err(|e| format!("Failed to create temp file: {e}"))?;

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed to read response body: {e}"))?;
    file.write_all(&bytes)
        .await
        .map_err(|e| format!("Failed to write file: {e}"))?;
    file.flush()
        .await
        .map_err(|e| format!("Failed to flush file: {e}"))?;
    drop(file);

    if dest.exists() {
        let _ = fs::remove_file(dest).await;
    }
    fs::rename(&tmp, dest)
        .await
        .map_err(|e| format!("Failed to finalize binary: {e}"))?;
    Ok(())
}

pub async fn ensure_ytdlp(client: &Client) -> Result<PathBuf, String> {
    let local = bin_dir().join("yt-dlp.exe");
    if local.exists() {
        return Ok(local);
    }
    if cmd_works("yt-dlp", "--version") {
        return Ok(PathBuf::from("yt-dlp"));
    }

    download_to_file(client, YTDLP_URL, &local).await?;
    Ok(local)
}

pub async fn ensure_ffmpeg(client: &Client) -> Result<PathBuf, String> {
    let local = bin_dir().join("ffmpeg.exe");
    if local.exists() {
        return Ok(local);
    }
    if cmd_works("ffmpeg", "-version") {
        return Ok(PathBuf::from("ffmpeg"));
    }

    // Check common Windows install locations before downloading
    let mut candidates: Vec<PathBuf> = vec![
        PathBuf::from(r"C:\ffmpeg\bin\ffmpeg.exe"),
        PathBuf::from(r"C:\Program Files\ffmpeg\bin\ffmpeg.exe"),
        PathBuf::from(r"C:\ProgramData\chocolatey\bin\ffmpeg.exe"),
    ];
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        candidates.push(Path::new(&local_app).join(r"Microsoft\WinGet\Links\ffmpeg.exe"));
    }
    if let Ok(home) = std::env::var("USERPROFILE") {
        candidates.push(Path::new(&home).join(r"scoop\shims\ffmpeg.exe"));
    }
    for cand in candidates {
        if cand.exists() {
            return Ok(cand);
        }
    }

    // Auto-download official yt-dlp FFmpeg build and extract ffmpeg.exe into %APPDATA%\bolt-dm\bin\
    let dir = bin_dir();
    fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("Failed to create bin dir: {e}"))?;
    let zip_path = dir.join("ffmpeg-download.zip");
    let extract_dir = dir.join("ffmpeg-extract");

    download_to_file(client, FFMPEG_ZIP_URL, &zip_path).await?;

    let zip_str = zip_path.to_string_lossy().to_string();
    let ext_str = extract_dir.to_string_lossy().to_string();
    let dest_str = local.to_string_lossy().to_string();

    let ok = tokio::task::spawn_blocking(move || {
        let script = format!(
            "$ErrorActionPreference='Stop'; \
             if (Test-Path '{ext_str}') {{ Remove-Item -Recurse -Force '{ext_str}' }}; \
             Expand-Archive -Path '{zip_str}' -DestinationPath '{ext_str}' -Force; \
             $ff = Get-ChildItem -Path '{ext_str}' -Recurse -Filter 'ffmpeg.exe' | Select-Object -First 1; \
             if (-not $ff) {{ exit 1 }}; \
             Copy-Item -Path $ff.FullName -Destination '{dest_str}' -Force"
        );
        let mut cmd = std::process::Command::new("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", &script]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        cmd.output().map(|o| o.status.success()).unwrap_or(false)
    })
    .await
    .unwrap_or(false);

    let _ = fs::remove_file(&zip_path).await;
    let _ = fs::remove_dir_all(&extract_dir).await;

    if ok && local.exists() {
        Ok(local)
    } else {
        Err("Failed to extract ffmpeg.exe".to_string())
    }
}
