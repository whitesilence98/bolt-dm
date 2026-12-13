use std::path::Path;

pub const ALL_SUBFOLDERS: &[&str] = &[
    "Video",
    "Archives",
    "Software",
    "Documents",
    "Audio",
    "Other",
];

/// Eagerly create all category subfolders directly inside `default_save_dir`.
pub fn ensure_category_tree(default_save_dir: &str) {
    let base = Path::new(default_save_dir);
    for sub in ALL_SUBFOLDERS {
        let _ = std::fs::create_dir_all(base.join(sub));
    }
}

/// Classify a filename into (category_key, subfolder_name).
pub fn classify_filename(filename: &str) -> (&'static str, &'static str) {
    let ext = filename
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();

    match ext.as_str() {
        "mp4" | "mkv" | "avi" | "mov" | "webm" | "wmv" | "flv" | "m4v" | "ts" => {
            ("video", "Video")
        }
        "zip" | "rar" | "7z" | "tar" | "gz" | "xz" | "bz2" | "tgz" | "zst" | "iso" | "img" => {
            ("archives", "Archives")
        }
        "exe" | "msi" | "dmg" | "deb" | "rpm" | "apk" | "appimage" | "bat" | "sh" => {
            ("software", "Software")
        }
        "pdf" | "doc" | "docx" | "txt" | "epub" | "xls" | "xlsx" | "ppt" | "pptx" | "md" => {
            ("documents", "Documents")
        }
        "mp3" | "flac" | "wav" | "aac" | "ogg" | "m4a" | "opus" | "wma" => ("audio", "Audio"),
        _ => ("other", "Other"),
    }
}
