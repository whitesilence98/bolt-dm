import React, { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Icon } from "./Icon";

export type SortKey = "date" | "name" | "size" | "status";
export type RowDensity = "compact" | "comfortable";
export type ColumnKey =
  | "name"
  | "size"
  | "progress"
  | "speed"
  | "status"
  | "eta"
  | "threads"
  | "engine"
  | "modified";

export interface TopBarMenuActions {
  // Tasks
  onAddNewUrl: () => void;
  onBatchAddUrls: () => void;
  onPasteAndStart: () => void;
  onImportFromFile: () => void;
  onExportList: () => void;
  onExit: () => void;
  // File
  hasSelectedTask: boolean;
  selectedCompleted: boolean;
  onOpenFile: () => void;
  onOpenFolder: () => void;
  onCopyUrl: () => void;
  onRenameFile: () => void;
  onMoveFile: () => void;
  onVerifySha256: () => void;
  onRemoveFromList: () => void;
  onDeleteFromDisk: () => void;
  // Downloads
  onResumeSelected: () => void;
  onPauseSelected: () => void;
  onStopAll: () => void;
  onRedownloadSelected: () => void;
  onClearCompleted: () => void;
  onClearFailed: () => void;
  speedLimitKbps: number;
  onSetSpeedLimit: (kbps: number) => void;
  onOpenSettings: (sectionId?: string) => void;
  // View
  sidebarVisible: boolean;
  onToggleSidebar: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  showDiskWidget: boolean;
  onToggleDiskWidget: () => void;
  visibleColumns: Record<ColumnKey, boolean>;
  onToggleColumn: (col: ColumnKey) => void;
  sortBy: SortKey;
  onSetSortBy: (s: SortKey) => void;
  rowDensity: RowDensity;
  onSetRowDensity: (d: RowDensity) => void;
  // Help
  onCheckHealth: () => void;
  onOpenShortcuts: () => void;
  onOpenDiagnosticsFolder: () => void;
  onCheckUpdates: () => void;
  onOpenAbout: () => void;
}

interface Props {
  appName: string;
  search: string;
  onSearchChange: (v: string) => void;
  unreadNotifications: number;
  notificationsOpen: boolean;
  onToggleNotifications: () => void;
  actions: TopBarMenuActions;
}

type MenuId = "tasks" | "file" | "downloads" | "view" | "help";

const ITEM_CLS =
  "w-full flex items-center justify-between gap-4 px-3 py-1.5 rounded-lg text-[12.5px] text-on-surface hover:bg-surface-hover disabled:opacity-40 disabled:pointer-events-none transition-colors text-left";
const SEP = <div className="my-1 border-t border-[#2A2A38]" />;

const COLUMN_LABELS: Array<[ColumnKey, string]> = [
  ["name", "Name"],
  ["size", "Size"],
  ["progress", "Progress %"],
  ["speed", "Speed"],
  ["status", "Status"],
  ["eta", "Time Left"],
  ["threads", "Threads"],
  ["engine", "Source Engine"],
  ["modified", "Last Modified"],
];

export const TopBar: React.FC<Props> = ({
  appName,
  search,
  onSearchChange,
  unreadNotifications,
  notificationsOpen,
  onToggleNotifications,
  actions,
}) => {
  const [openMenu, setOpenMenu] = useState<MenuId | null>(null);
  const [subMenu, setSubMenu] = useState<"speed" | "columns" | null>(null);
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setSubMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenu(null);
        setSubMenu(null);
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const run = (fn: () => void) => {
    setOpenMenu(null);
    setSubMenu(null);
    fn();
  };

  const handleClose = () => {
    try {
      getCurrentWindow().close().catch(console.error);
    } catch {}
  };
  const handleMinimize = () => {
    try {
      getCurrentWindow().minimize().catch(console.error);
    } catch {}
  };
  const handleMaximize = () => {
    try {
      getCurrentWindow().toggleMaximize().catch(console.error);
    } catch {}
  };

  const menuBtn = (id: MenuId, label: string) => (
    <button
      type="button"
      onClick={() => {
        setOpenMenu((cur) => (cur === id ? null : id));
        setSubMenu(null);
      }}
      onMouseEnter={() => {
        if (openMenu && openMenu !== id) {
          setOpenMenu(id);
          setSubMenu(null);
        }
      }}
      className={`text-[13px] font-medium px-2 py-1 rounded-lg transition-colors ${
        openMenu === id
          ? "bg-surface-active text-on-surface"
          : "text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
      }`}
    >
      {label}
    </button>
  );

  return (
    <header className="bg-canvas border-b border-border/70 shrink-0 z-30 select-none">
      {/* Row 1: Custom Frameless Title Bar */}
      <div
        data-tauri-drag-region
        className="h-10 px-5 flex items-center justify-between"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-2.5 pointer-events-none"
        >
          <span
            className="w-5 h-5 rounded-full bg-gradient-to-br from-emerald-400 via-cyan-400 to-blue-500 flex items-center justify-center shadow-[0_0_10px_rgba(45,212,191,0.35)]"
            aria-hidden="true"
          >
            <Icon name="bolt" className="text-[#0B1018] text-[13px]" />
          </span>
          <span className="font-title text-[13px] font-medium text-on-surface/90 tracking-tight">
            {appName} 0.1.0
          </span>
        </div>

        {/* Window controls: Minimize, Maximize, Close */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleMinimize}
            title="Minimize"
            aria-label="Minimize window"
            className="w-3 h-3 rounded-full bg-[#FFBD2E] hover:brightness-110 transition-all"
          />
          <button
            type="button"
            onClick={handleMaximize}
            title="Maximize"
            aria-label="Maximize window"
            className="w-3 h-3 rounded-full bg-[#27C93F] hover:brightness-110 transition-all"
          />
          <button
            type="button"
            onClick={handleClose}
            title="Close"
            aria-label="Close window"
            className="w-3 h-3 rounded-full bg-[#FF5F56] hover:brightness-110 transition-all"
          />
        </div>
      </div>

      {/* Row 2: Native-feeling Menu Bar + Search in the List */}
      <div className="h-12 px-5 pb-2 flex items-center justify-between gap-4">
        <nav
          ref={navRef}
          aria-label="Application menu"
          className="relative flex items-center gap-1"
        >
          {/* Tasks */}
          <div className="relative">
            {menuBtn("tasks", "Tasks")}
            {openMenu === "tasks" && (
              <div className="absolute left-0 top-full mt-1 w-64 bg-[#1E1E28]/95 backdrop-blur-md border border-[#2E2E3E] rounded-2xl shadow-[0_14px_40px_rgba(0,0,0,0.65)] p-1.5 z-50">
                <button type="button" onClick={() => run(actions.onAddNewUrl)} className={ITEM_CLS}>
                  <span>Add New URL…</span>
                  <span className="font-mono text-[11px] text-on-surface-subtle">Ctrl+N</span>
                </button>
                <button type="button" onClick={() => run(actions.onBatchAddUrls)} className={ITEM_CLS}>
                  <span>Batch Add URLs…</span>
                  <span className="font-mono text-[11px] text-on-surface-subtle">Ctrl+Shift+N</span>
                </button>
                <button type="button" onClick={() => run(actions.onPasteAndStart)} className={ITEM_CLS}>
                  <span>Paste &amp; Start from Clipboard</span>
                  <span className="font-mono text-[11px] text-on-surface-subtle">Ctrl+V</span>
                </button>
                {SEP}
                <button type="button" onClick={() => run(actions.onImportFromFile)} className={ITEM_CLS}>
                  <span>Import from Text / .m3u8…</span>
                </button>
                <button type="button" onClick={() => run(actions.onExportList)} className={ITEM_CLS}>
                  <span>Export Download List…</span>
                </button>
                {SEP}
                <button type="button" onClick={() => run(actions.onExit)} className={`${ITEM_CLS} hover:text-error`}>
                  <span>Exit</span>
                  <span className="font-mono text-[11px] text-on-surface-subtle">Alt+F4</span>
                </button>
              </div>
            )}
          </div>

          {/* File */}
          <div className="relative">
            {menuBtn("file", "File")}
            {openMenu === "file" && (
              <div className="absolute left-0 top-full mt-1 w-64 bg-[#1E1E28]/95 backdrop-blur-md border border-[#2E2E3E] rounded-2xl shadow-[0_14px_40px_rgba(0,0,0,0.65)] p-1.5 z-50">
                <button
                  type="button"
                  disabled={!actions.hasSelectedTask || !actions.selectedCompleted}
                  onClick={() => run(actions.onOpenFile)}
                  className={ITEM_CLS}
                >
                  <span>Open File</span>
                  <span className="font-mono text-[11px] text-on-surface-subtle">Enter</span>
                </button>
                <button
                  type="button"
                  disabled={!actions.hasSelectedTask}
                  onClick={() => run(actions.onOpenFolder)}
                  className={ITEM_CLS}
                >
                  <span>Open Containing Folder</span>
                  <span className="font-mono text-[11px] text-on-surface-subtle">Ctrl+O</span>
                </button>
                <button
                  type="button"
                  disabled={!actions.hasSelectedTask}
                  onClick={() => run(actions.onCopyUrl)}
                  className={ITEM_CLS}
                >
                  <span>Copy Source URL</span>
                </button>
                {SEP}
                <button
                  type="button"
                  disabled={!actions.hasSelectedTask}
                  onClick={() => run(actions.onRenameFile)}
                  className={ITEM_CLS}
                >
                  <span>Rename Output File…</span>
                  <span className="font-mono text-[11px] text-on-surface-subtle">F2</span>
                </button>
                <button
                  type="button"
                  disabled={!actions.hasSelectedTask}
                  onClick={() => run(actions.onMoveFile)}
                  className={ITEM_CLS}
                >
                  <span>Move File to Folder…</span>
                </button>
                <button
                  type="button"
                  disabled={!actions.hasSelectedTask || !actions.selectedCompleted}
                  onClick={() => run(actions.onVerifySha256)}
                  className={ITEM_CLS}
                >
                  <span>Verify SHA-256 Checksum</span>
                </button>
                {SEP}
                <button
                  type="button"
                  disabled={!actions.hasSelectedTask}
                  onClick={() => run(actions.onRemoveFromList)}
                  className={ITEM_CLS}
                >
                  <span>Remove from List</span>
                  <span className="font-mono text-[11px] text-on-surface-subtle">Del</span>
                </button>
                <button
                  type="button"
                  disabled={!actions.hasSelectedTask}
                  onClick={() => run(actions.onDeleteFromDisk)}
                  className={`${ITEM_CLS} hover:text-error`}
                >
                  <span>Delete File from Disk</span>
                  <span className="font-mono text-[11px] text-on-surface-subtle">Shift+Del</span>
                </button>
              </div>
            )}
          </div>

          {/* Downloads */}
          <div className="relative">
            {menuBtn("downloads", "Downloads")}
            {openMenu === "downloads" && (
              <div className="absolute left-0 top-full mt-1 w-64 bg-[#1E1E28]/95 backdrop-blur-md border border-[#2E2E3E] rounded-2xl shadow-[0_14px_40px_rgba(0,0,0,0.65)] p-1.5 z-50">
                <button type="button" onClick={() => run(actions.onResumeSelected)} className={ITEM_CLS}>
                  <span>Resume Selected</span>
                </button>
                <button
                  type="button"
                  disabled={!actions.hasSelectedTask}
                  onClick={() => run(actions.onPauseSelected)}
                  className={ITEM_CLS}
                >
                  <span>Pause Selected</span>
                </button>
                <button type="button" onClick={() => run(actions.onStopAll)} className={ITEM_CLS}>
                  <span>Stop All</span>
                </button>
                {SEP}
                <button
                  type="button"
                  disabled={!actions.hasSelectedTask}
                  onClick={() => run(actions.onRedownloadSelected)}
                  className={ITEM_CLS}
                >
                  <span>Redownload / Refresh Link</span>
                </button>
                <button type="button" onClick={() => run(actions.onClearCompleted)} className={ITEM_CLS}>
                  <span>Clear Completed</span>
                </button>
                <button type="button" onClick={() => run(actions.onClearFailed)} className={ITEM_CLS}>
                  <span>Clear Failed</span>
                </button>
                {SEP}
                <div className="relative">
                  <button
                    type="button"
                    onMouseEnter={() => setSubMenu("speed")}
                    onClick={() => setSubMenu((s) => (s === "speed" ? null : "speed"))}
                    className={ITEM_CLS}
                  >
                    <span>Speed Limiter</span>
                    <Icon name="chevron_right" className="text-sm text-on-surface-subtle" />
                  </button>
                  {subMenu === "speed" && (
                    <div className="absolute left-full top-0 ml-1 w-44 bg-[#1E1E28]/95 backdrop-blur-md border border-[#2E2E3E] rounded-2xl shadow-[0_14px_40px_rgba(0,0,0,0.65)] p-1.5">
                      {[
                        [0, "Off (Unlimited)"],
                        [5120, "5 MB/s"],
                        [10240, "10 MB/s"],
                      ].map(([val, label]) => (
                        <button
                          key={String(val)}
                          type="button"
                          onClick={() => run(() => actions.onSetSpeedLimit(Number(val)))}
                          className={ITEM_CLS}
                        >
                          <span>{label}</span>
                          {actions.speedLimitKbps === Number(val) && (
                            <Icon name="check" className="text-sm text-accent" />
                          )}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => run(() => actions.onOpenSettings("settings-bandwidth"))}
                        className={ITEM_CLS}
                      >
                        <span>Custom…</span>
                      </button>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => run(() => actions.onOpenSettings())}
                  className={ITEM_CLS}
                >
                  <span>Engine Options</span>
                  <span className="font-mono text-[11px] text-on-surface-subtle">Ctrl+,</span>
                </button>
              </div>
            )}
          </div>

          {/* View */}
          <div className="relative">
            {menuBtn("view", "View")}
            {openMenu === "view" && (
              <div className="absolute left-0 top-full mt-1 w-64 bg-[#1E1E28]/95 backdrop-blur-md border border-[#2E2E3E] rounded-2xl shadow-[0_14px_40px_rgba(0,0,0,0.65)] p-1.5 z-50">
                <button type="button" onClick={() => run(actions.onToggleSidebar)} className={ITEM_CLS}>
                  <span>{actions.sidebarVisible ? "Hide Sidebar" : "Show Sidebar"}</span>
                  <span className="font-mono text-[11px] text-on-surface-subtle">Ctrl+B</span>
                </button>
                <button type="button" onClick={() => run(actions.onToggleInspector)} className={ITEM_CLS}>
                  <span>{actions.inspectorOpen ? "Collapse Inspector" : "Expand Inspector"}</span>
                  <span className="font-mono text-[11px] text-on-surface-subtle">Ctrl+I</span>
                </button>
                <button type="button" onClick={() => run(actions.onToggleDiskWidget)} className={ITEM_CLS}>
                  <span>Show Disk Space Widget</span>
                  {actions.showDiskWidget && <Icon name="check" className="text-sm text-accent" />}
                </button>
                {SEP}
                <div className="relative">
                  <button
                    type="button"
                    onMouseEnter={() => setSubMenu("columns")}
                    onClick={() => setSubMenu((s) => (s === "columns" ? null : "columns"))}
                    className={ITEM_CLS}
                  >
                    <span>Columns</span>
                    <Icon name="chevron_right" className="text-sm text-on-surface-subtle" />
                  </button>
                  {subMenu === "columns" && (
                    <div className="absolute left-full top-0 ml-1 w-48 bg-[#1E1E28]/95 backdrop-blur-md border border-[#2E2E3E] rounded-2xl shadow-[0_14px_40px_rgba(0,0,0,0.65)] p-1.5">
                      {COLUMN_LABELS.map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => actions.onToggleColumn(key)}
                          className={ITEM_CLS}
                        >
                          <span>{label}</span>
                          {actions.visibleColumns[key] && (
                            <Icon name="check" className="text-sm text-accent" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {SEP}
                <div className="px-3 py-1 text-[11px] font-label text-on-surface-subtle uppercase">
                  Sort By
                </div>
                {(
                  [
                    ["date", "Date Added"],
                    ["name", "Name"],
                    ["size", "Size"],
                    ["status", "Status"],
                  ] as Array<[SortKey, string]>
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => run(() => actions.onSetSortBy(k))}
                    className={ITEM_CLS}
                  >
                    <span>{label}</span>
                    {actions.sortBy === k && <Icon name="check" className="text-sm text-accent" />}
                  </button>
                ))}
                {SEP}
                <button
                  type="button"
                  onClick={() =>
                    run(() =>
                      actions.onSetRowDensity(
                        actions.rowDensity === "compact" ? "comfortable" : "compact"
                      )
                    )
                  }
                  className={ITEM_CLS}
                >
                  <span>Row Density</span>
                  <span className="font-mono text-[11px] text-accent capitalize">
                    {actions.rowDensity}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Help */}
          <div className="relative">
            {menuBtn("help", "Help")}
            {openMenu === "help" && (
              <div className="absolute left-0 top-full mt-1 w-64 bg-[#1E1E28]/95 backdrop-blur-md border border-[#2E2E3E] rounded-2xl shadow-[0_14px_40px_rgba(0,0,0,0.65)] p-1.5 z-50">
                <button
                  type="button"
                  onClick={() => run(() => actions.onOpenSettings("settings-extension"))}
                  className={ITEM_CLS}
                >
                  <span>Extension Setup Guide</span>
                </button>
                <button type="button" onClick={() => run(actions.onCheckHealth)} className={ITEM_CLS}>
                  <span>Check Engine Health</span>
                </button>
                <button type="button" onClick={() => run(onToggleNotifications)} className={ITEM_CLS}>
                  <span>View Local Server Port &amp; Logs</span>
                </button>
                {SEP}
                <button type="button" onClick={() => run(actions.onOpenShortcuts)} className={ITEM_CLS}>
                  <span>Keyboard Shortcuts</span>
                </button>
                <button
                  type="button"
                  onClick={() => run(actions.onOpenDiagnosticsFolder)}
                  className={ITEM_CLS}
                >
                  <span>Open Diagnostics Folder</span>
                </button>
                <button type="button" onClick={() => run(actions.onCheckUpdates)} className={ITEM_CLS}>
                  <span>Check for Updates</span>
                </button>
                <button type="button" onClick={() => run(actions.onOpenAbout)} className={ITEM_CLS}>
                  <span>About Bolt DM</span>
                </button>
              </div>
            )}
          </div>
        </nav>

        <div className="flex items-center gap-2.5">
          <label className="flex items-center h-9 w-64 bg-surface border border-border rounded-xl px-3.5 gap-2.5 focus-within:border-primary/70 transition-colors">
            <Icon name="search" className="text-base text-on-surface-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search in the List"
              aria-label="Search in the List"
              className="w-full bg-transparent border-none p-0 text-[13px] text-on-surface placeholder:text-on-surface-subtle focus:outline-none focus:ring-0"
            />
            {search && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label="Clear search"
                className="text-on-surface-subtle hover:text-on-surface"
              >
                <Icon name="close" className="text-sm" />
              </button>
            )}
          </label>

          <button
            type="button"
            onClick={onToggleNotifications}
            title="Notifications"
            aria-label={
              unreadNotifications > 0
                ? `Notifications (${unreadNotifications} unread)`
                : "Notifications"
            }
            aria-expanded={notificationsOpen}
            className={`relative w-9 h-9 rounded-xl border flex items-center justify-center transition-colors ${
              notificationsOpen
                ? "bg-surface-active border-primary text-on-surface"
                : "bg-surface border-border text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
            }`}
          >
            <Icon name="notifications" className="text-base" />
            {unreadNotifications > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-primary text-on-primary font-mono text-[10px] font-semibold flex items-center justify-center">
                {unreadNotifications > 9 ? "9+" : unreadNotifications}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
