import React, { useMemo, useState } from "react";
import { api } from "../services/tauriApi";
import type { AddDownloadRequest, DownloadTask, ProbeUrlResult } from "../types/download";
import { formatSize } from "../utils/format";
import { Icon } from "./Icon";

interface Props {
  defaultSaveDir: string;
  defaultConnections: number;
  initialUrl?: string;
  editTask?: DownloadTask | null;
  onClose: () => void;
  onSubmit: (req: AddDownloadRequest, editId?: string) => Promise<void>;
}

type ModalTab = "general" | "media" | "network";

const CATEGORY_SUBDIR: Record<string, string> = {
  video: "Videos",
  audio: "Music",
  archives: "Compressed",
  software: "Apps",
  documents: "Documents",
};

const STREAM_REGEX = /\.(m3u8|mpd|ts|mp4|mkv|webm)(\?|$)|youtube\.com|youtu\.be|vimeo\.com|twitch\.tv/i;

export const AddDownloadModal: React.FC<Props> = ({
  defaultSaveDir,
  defaultConnections,
  initialUrl = "",
  editTask = null,
  onClose,
  onSubmit,
}) => {
  const [tab, setTab] = useState<ModalTab>("general");
  const [url, setUrl] = useState(editTask?.url ?? initialUrl);
  const [filename, setFilename] = useState(editTask?.filename ?? "");
  const [category, setCategory] = useState(editTask?.category || "custom");
  const [saveDir, setSaveDir] = useState(editTask?.save_dir ?? defaultSaveDir);
  const [startMode, setStartMode] = useState(editTask?.start_mode || "now");
  const [scheduleTime, setScheduleTime] = useState(editTask?.schedule_time ?? "02:00");
  const [duplicateRule, setDuplicateRule] = useState(editTask?.duplicate_rule || "rename");

  // Media & Stream
  const [engine, setEngine] = useState(
    editTask?.engine || (editTask?.use_ytdlp ? "ytdlp" : "auto")
  );
  const [quality, setQuality] = useState(editTask?.quality || "Best");
  const [container, setContainer] = useState(editTask?.container || "MP4");
  const [clipStart, setClipStart] = useState(editTask?.clip_start ?? "");
  const [clipEnd, setClipEnd] = useState(editTask?.clip_end ?? "");
  const [embedSubtitles, setEmbedSubtitles] = useState(editTask?.embed_subtitles ?? false);
  const [stripTsHeaders, setStripTsHeaders] = useState(editTask?.strip_ts_headers ?? false);

  // Network & Request Overrides
  const [threadOverride, setThreadOverride] = useState<string>(
    editTask ? String(editTask.connections) : "inherit"
  );
  const [referer, setReferer] = useState(editTask?.headers?.Referer ?? editTask?.headers?.referer ?? "");
  const [origin, setOrigin] = useState(editTask?.headers?.Origin ?? editTask?.headers?.origin ?? "");
  const [userAgent, setUserAgent] = useState(
    editTask?.headers?.["User-Agent"] ?? editTask?.headers?.["user-agent"] ?? ""
  );
  const [cookieVal, setCookieVal] = useState(editTask?.headers?.Cookie ?? editTask?.headers?.cookie ?? "");
  const [authVal, setAuthVal] = useState(
    editTask?.headers?.Authorization ?? editTask?.headers?.authorization ?? ""
  );
  const [showAuthPaste, setShowAuthPaste] = useState(false);
  const [speedCapMb, setSpeedCapMb] = useState(
    editTask?.speed_cap_kbps ? String(Number((editTask.speed_cap_kbps / 1024).toFixed(2))) : ""
  );

  // Probe state
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<ProbeUrlResult | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isStreamUrl = useMemo(() => STREAM_REGEX.test(url), [url]);

  const handleCategoryChange = (nextCat: string) => {
    setCategory(nextCat);
    const sub = CATEGORY_SUBDIR[nextCat];
    if (sub && defaultSaveDir) {
      const base = defaultSaveDir.replace(/[\\/]+$/, "");
      setSaveDir(`${base}\\${sub}`);
    } else if (nextCat === "custom") {
      setSaveDir(defaultSaveDir);
    }
  };

  const handleProbe = async () => {
    if (!url.trim()) return;
    setProbing(true);
    setProbeError(null);
    try {
      const hdrs: Record<string, string> = {};
      if (referer.trim()) hdrs["Referer"] = referer.trim();
      if (origin.trim()) hdrs["Origin"] = origin.trim();
      if (userAgent.trim()) hdrs["User-Agent"] = userAgent.trim();
      if (cookieVal.trim()) hdrs["Cookie"] = cookieVal.trim();
      if (authVal.trim()) hdrs["Authorization"] = authVal.trim();
      const res = await api.probeUrlInfo(url.trim(), hdrs);
      setProbeResult(res);
      if (!filename.trim() && res.filename) {
        setFilename(res.filename);
      }
    } catch (e) {
      setProbeError(String(e));
    } finally {
      setProbing(false);
    }
  };

  const handleBrowse = async () => {
    const picked = await api.pickFolder(saveDir || defaultSaveDir);
    if (picked) setSaveDir(picked);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    setSubmitting(true);
    try {
      const headers: Record<string, string> = {};
      if (referer.trim()) headers["Referer"] = referer.trim();
      if (origin.trim()) headers["Origin"] = origin.trim();
      if (userAgent.trim()) headers["User-Agent"] = userAgent.trim();
      if (cookieVal.trim()) headers["Cookie"] = cookieVal.trim();
      if (authVal.trim()) headers["Authorization"] = authVal.trim();

      const connections =
        threadOverride === "inherit" ? defaultConnections : Number(threadOverride);
      const speedCapKbps = speedCapMb.trim()
        ? Math.max(0, Math.round(Number(speedCapMb) * 1024))
        : 0;

      const req: AddDownloadRequest = {
        url: url.trim(),
        filename: filename.trim() || undefined,
        save_dir: saveDir.trim() || defaultSaveDir,
        connections,
        headers: Object.keys(headers).length > 0 ? headers : undefined,
        category: category === "custom" ? undefined : category,
        engine,
        use_ytdlp: engine === "ytdlp",
        quality,
        container,
        duplicate_rule: duplicateRule,
        start_mode: startMode,
        schedule_time: startMode === "schedule" ? scheduleTime : undefined,
        clip_start: clipStart.trim() || undefined,
        clip_end: clipEnd.trim() || undefined,
        embed_subtitles: embedSubtitles,
        strip_ts_headers: stripTsHeaders,
        speed_cap_kbps: speedCapKbps,
      };
      await onSubmit(req, editTask?.id);
      onClose();
    } catch (err) {
      setProbeError(String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#1A1A23] border border-[#2E2E3E] rounded-2xl shadow-[0_18px_56px_rgba(0,0,0,0.7)] overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <header className="px-5 py-3.5 bg-canvas/70 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-xl bg-gradient-to-br from-[#2DD4BF] via-[#6366F1] to-[#A855F7] flex items-center justify-center text-white">
              <Icon name={editTask ? "tune" : "cloud_download"} className="text-base" />
            </span>
            <h2 className="font-title text-title-md text-on-surface">
              {editTask ? "Transfer Options" : "Add New Download"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
          >
            <Icon name="close" className="text-base" />
          </button>
        </header>

        {/* 3-Tab Bar */}
        <div className="px-5 pt-3 border-b border-border flex items-center gap-1.5 bg-canvas/30">
          {(
            [
              ["general", "General", "link"],
              ["media", "Media & Stream", "movie"],
              ["network", "Network & Headers", "lan"],
            ] as Array<[ModalTab, string, string]>
          ).map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-2 px-3.5 py-2 text-[12.5px] font-medium rounded-t-xl border-b-2 transition-colors ${
                tab === id
                  ? "border-primary text-on-surface bg-surface"
                  : "border-transparent text-on-surface-muted hover:text-on-surface"
              }`}
            >
              <Icon name={icon} className="text-[15px]" />
              <span>{label}</span>
              {id === "media" && isStreamUrl && (
                <span className="px-1.5 py-0.5 rounded-full bg-accent/20 text-accent font-mono text-[10px]">
                  Stream
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex flex-col gap-4 text-[13px]">
          {tab === "general" && (
            <>
              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] font-medium text-on-surface-muted">Source URL</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://example.com/archive.zip"
                    required
                    autoFocus
                    className="flex-1 h-10 px-3 rounded-xl bg-canvas border border-border text-on-surface font-mono text-[12px] focus:outline-none focus:border-primary focus:ring-0"
                  />
                  <button
                    type="button"
                    onClick={handleProbe}
                    disabled={probing || !url.trim()}
                    className="h-10 px-3.5 rounded-xl bg-surface-active border border-border hover:border-primary text-[12.5px] text-on-surface disabled:opacity-40 shrink-0"
                  >
                    {probing ? "Probing…" : "Auto-Probe"}
                  </button>
                </div>
                {probeResult && (
                  <div className="flex items-center flex-wrap gap-2 pt-1 text-[11.5px] font-mono">
                    <span className="px-2 py-0.5 rounded-full bg-canvas border border-border text-on-surface-muted">
                      {probeResult.total_size ? formatSize(probeResult.total_size) : "Unknown size"}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full border ${
                        probeResult.supports_range
                          ? "bg-success-container/60 border-success/40 text-success"
                          : "bg-warning-container/60 border-warning/40 text-warning"
                      }`}
                    >
                      {probeResult.supports_range ? "Resumable" : "Single-Stream"}
                    </span>
                  </div>
                )}
                {probeError && (
                  <p className="text-[11.5px] text-error font-mono">{probeError}</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-on-surface-muted">
                    Output Filename
                  </label>
                  <input
                    type="text"
                    value={filename}
                    onChange={(e) => setFilename(e.target.value)}
                    placeholder="Auto-detect from URL"
                    className="h-10 px-3 rounded-xl bg-canvas border border-border text-on-surface text-[12.5px] focus:outline-none focus:border-primary focus:ring-0"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-on-surface-muted">Category</label>
                  <select
                    value={category}
                    onChange={(e) => handleCategoryChange(e.target.value)}
                    className="h-10 px-3 rounded-xl bg-canvas border border-border text-on-surface text-[12.5px] focus:outline-none focus:border-primary focus:ring-0"
                  >
                    <option value="custom">Custom</option>
                    <option value="video">Videos</option>
                    <option value="audio">Music</option>
                    <option value="archives">Compressed</option>
                    <option value="software">Apps</option>
                    <option value="documents">Documents</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] font-medium text-on-surface-muted">
                  Destination Folder
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={saveDir}
                    onChange={(e) => setSaveDir(e.target.value)}
                    className="flex-1 h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-[12px] text-on-surface focus:outline-none focus:border-primary focus:ring-0"
                  />
                  <button
                    type="button"
                    onClick={handleBrowse}
                    className="h-10 px-3.5 rounded-xl bg-surface-active border border-border hover:border-primary text-[12.5px] text-on-surface shrink-0"
                  >
                    Browse
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-on-surface-muted">Start Mode</label>
                  <div className="flex items-center gap-2">
                    <select
                      value={startMode}
                      onChange={(e) => setStartMode(e.target.value)}
                      className="flex-1 h-10 px-3 rounded-xl bg-canvas border border-border text-on-surface text-[12.5px] focus:outline-none focus:border-primary focus:ring-0"
                    >
                      <option value="now">Start Now</option>
                      <option value="queue">Add to Queue (Paused)</option>
                      <option value="schedule">Schedule for Later</option>
                    </select>
                    {startMode === "schedule" && (
                      <input
                        type="time"
                        value={scheduleTime}
                        onChange={(e) => setScheduleTime(e.target.value)}
                        className="h-10 px-2.5 rounded-xl bg-canvas border border-border font-mono text-[12px] text-on-surface focus:outline-none focus:border-primary focus:ring-0"
                      />
                    )}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-on-surface-muted">
                    Duplicate File Rule
                  </label>
                  <select
                    value={duplicateRule}
                    onChange={(e) => setDuplicateRule(e.target.value)}
                    className="h-10 px-3 rounded-xl bg-canvas border border-border text-on-surface text-[12.5px] focus:outline-none focus:border-primary focus:ring-0"
                  >
                    <option value="rename">Auto-Rename (file (1).ext)</option>
                    <option value="overwrite">Overwrite</option>
                    <option value="skip">Skip</option>
                  </select>
                </div>
              </div>
            </>
          )}

          {tab === "media" && (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-on-surface-muted">
                    Engine Selector
                  </label>
                  <select
                    value={engine}
                    onChange={(e) => setEngine(e.target.value)}
                    className="h-10 px-3 rounded-xl bg-canvas border border-border text-on-surface text-[12.5px] focus:outline-none focus:border-primary focus:ring-0"
                  >
                    <option value="auto">Auto (Native Rust)</option>
                    <option value="sw_bridge">Browser SW Bridge</option>
                    <option value="ytdlp">yt-dlp + FFmpeg</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-on-surface-muted">Quality</label>
                  <select
                    value={quality}
                    onChange={(e) => setQuality(e.target.value)}
                    className="h-10 px-3 rounded-xl bg-canvas border border-border text-on-surface text-[12.5px] focus:outline-none focus:border-primary focus:ring-0"
                  >
                    <option value="Best">Best</option>
                    <option value="2160p">2160p (4K)</option>
                    <option value="1080p">1080p</option>
                    <option value="720p">720p</option>
                    <option value="480p">480p</option>
                    <option value="Audio Only">Audio Only</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-on-surface-muted">Container</label>
                  <select
                    value={container}
                    onChange={(e) => setContainer(e.target.value)}
                    className="h-10 px-3 rounded-xl bg-canvas border border-border text-on-surface text-[12.5px] focus:outline-none focus:border-primary focus:ring-0"
                  >
                    <option value="MP4">MP4</option>
                    <option value="MKV">MKV</option>
                    <option value="MP3">MP3</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-on-surface-muted">
                    Clip Start (HH:MM:SS)
                  </label>
                  <input
                    type="text"
                    value={clipStart}
                    onChange={(e) => setClipStart(e.target.value)}
                    placeholder="00:00:00"
                    className="h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-[12px] text-on-surface focus:outline-none focus:border-primary focus:ring-0"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-on-surface-muted">
                    Clip End (HH:MM:SS)
                  </label>
                  <input
                    type="text"
                    value={clipEnd}
                    onChange={(e) => setClipEnd(e.target.value)}
                    placeholder="Optional"
                    className="h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-[12px] text-on-surface focus:outline-none focus:border-primary focus:ring-0"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2.5 p-3.5 rounded-xl bg-canvas border border-border">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-[12.5px] text-on-surface">Embed Subtitles</span>
                  <input
                    type="checkbox"
                    checked={embedSubtitles}
                    onChange={(e) => setEmbedSubtitles(e.target.checked)}
                    className="w-4 h-4 rounded border-border-strong bg-surface text-primary focus:ring-0"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-[12.5px] text-on-surface">Strip Fake TS Headers</span>
                  <input
                    type="checkbox"
                    checked={stripTsHeaders}
                    onChange={(e) => setStripTsHeaders(e.target.checked)}
                    className="w-4 h-4 rounded border-border-strong bg-surface text-primary focus:ring-0"
                  />
                </label>
              </div>
            </>
          )}

          {tab === "network" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-on-surface-muted">
                    Thread Override
                  </label>
                  <select
                    value={threadOverride}
                    onChange={(e) => setThreadOverride(e.target.value)}
                    className="h-10 px-3 rounded-xl bg-canvas border border-border text-on-surface text-[12.5px] focus:outline-none focus:border-primary focus:ring-0"
                  >
                    <option value="inherit">Inherit Global ({defaultConnections})</option>
                    <option value="1">1 Thread</option>
                    <option value="4">4 Threads</option>
                    <option value="8">8 Threads</option>
                    <option value="16">16 Threads</option>
                    <option value="32">32 Threads</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-on-surface-muted">
                    Per-Download Speed Cap (MB/s)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={speedCapMb}
                    onChange={(e) => setSpeedCapMb(e.target.value)}
                    placeholder="Empty = inherit global"
                    className="h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-[12px] text-on-surface focus:outline-none focus:border-primary focus:ring-0"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-on-surface-muted">Referer</label>
                  <input
                    type="text"
                    value={referer}
                    onChange={(e) => setReferer(e.target.value)}
                    placeholder="https://example.com/"
                    className="h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-[12px] text-on-surface focus:outline-none focus:border-primary focus:ring-0"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-on-surface-muted">Origin</label>
                  <input
                    type="text"
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    placeholder="https://example.com"
                    className="h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-[12px] text-on-surface focus:outline-none focus:border-primary focus:ring-0"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] font-medium text-on-surface-muted">User-Agent</label>
                <input
                  type="text"
                  value={userAgent}
                  onChange={(e) => setUserAgent(e.target.value)}
                  placeholder="Inherit global User-Agent"
                  className="h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-[12px] text-on-surface focus:outline-none focus:border-primary focus:ring-0"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-canvas border border-border flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Icon name="lock" className="text-sm text-accent" />
                    <span className="text-[12.5px] font-medium text-on-surface">
                      Cookie &amp; Authorization
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-surface-active text-[11px] font-mono text-on-surface-muted">
                      {cookieVal || authVal ? "Set (Masked)" : "None"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAuthPaste((v) => !v)}
                      className="text-[12px] text-primary hover:underline"
                    >
                      {showAuthPaste ? "Hide" : "Paste / Edit"}
                    </button>
                    {(cookieVal || authVal) && (
                      <button
                        type="button"
                        onClick={() => {
                          setCookieVal("");
                          setAuthVal("");
                        }}
                        className="text-[12px] text-error hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                {showAuthPaste && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <input
                      type="password"
                      value={cookieVal}
                      onChange={(e) => setCookieVal(e.target.value)}
                      placeholder="Cookie header value"
                      className="h-9 px-3 rounded-xl bg-surface border border-border font-mono text-[11.5px] text-on-surface focus:outline-none focus:border-primary focus:ring-0"
                    />
                    <input
                      type="password"
                      value={authVal}
                      onChange={(e) => setAuthVal(e.target.value)}
                      placeholder="Authorization header value"
                      className="h-9 px-3 rounded-xl bg-surface border border-border font-mono text-[11.5px] text-on-surface focus:outline-none focus:border-primary focus:ring-0"
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <footer className="px-5 py-3.5 bg-canvas/70 border-t border-border flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-border text-[13px] text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !url.trim()}
            className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#2DD4BF] via-[#6366F1] to-[#A855F7] text-white text-[13px] font-medium hover:opacity-90 disabled:opacity-40 shadow-[0_4px_16px_rgba(139,92,246,0.3)]"
          >
            {submitting ? "Saving…" : editTask ? "Save Options" : "Start Download"}
          </button>
        </footer>
      </form>
    </div>
  );
};
