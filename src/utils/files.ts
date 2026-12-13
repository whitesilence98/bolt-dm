const VIDEO = ["mp4", "mkv", "avi", "mov", "webm", "wmv", "flv", "m4v", "ts"];
const AUDIO = ["mp3", "flac", "wav", "aac", "ogg", "m4a", "opus", "wma"];
const ARCHIVE = ["zip", "rar", "7z", "tar", "gz", "xz", "bz2", "tgz", "zst"];
const DISC = ["iso", "img"];
const SOFTWARE = ["exe", "msi", "dmg", "deb", "rpm", "apk", "appimage", "bat", "sh"];
const DOCS = ["pdf", "doc", "docx", "txt", "epub", "xls", "xlsx", "ppt", "pptx", "md"];

/** Material Symbols glyph name for a filename's extension. */
export function iconForFile(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (DISC.includes(ext)) return "album";
  if (VIDEO.includes(ext)) return "movie";
  if (AUDIO.includes(ext)) return "audio_file";
  if (ARCHIVE.includes(ext)) return "folder_zip";
  if (SOFTWARE.includes(ext)) return "terminal";
  if (DOCS.includes(ext)) return "description";
  return "draft";
}
