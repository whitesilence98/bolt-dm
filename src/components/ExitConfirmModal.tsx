import React from "react";
import { Icon } from "./Icon";

interface Props {
  activeCount: number;
  onRunInBackground: () => void;
  onQuitCompletely: () => void;
}

export const ExitConfirmModal: React.FC<Props> = ({
  activeCount,
  onRunInBackground,
  onQuitCompletely,
}) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
    <div className="w-[420px] max-w-[92vw] bg-surface border border-border">
      <div className="h-9 px-4 border-b border-border bg-canvas flex items-center gap-2">
        <Icon name="warning" className="text-sm text-warning" />
        <span className="font-label text-label-sm text-on-surface uppercase">Close Bolt DM?</span>
      </div>
      <div className="p-4 flex flex-col gap-3">
        <p className="font-body text-body-md text-on-surface">
          {activeCount > 0
            ? `${activeCount} active transfer${activeCount > 1 ? "s" : ""} will be interrupted if you close completely.`
            : "No active transfers."}
        </p>
        <p className="font-body text-body-sm text-on-surface-muted">
          Run in background to keep downloading from the system tray, or close completely to end the process.
        </p>
      </div>
      <div className="p-4 pt-0 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onRunInBackground}
          className="inline-flex items-center h-8 px-3 bg-canvas text-on-surface border border-border hover:bg-surface-hover font-label text-label-md"
        >
          Run in Background
        </button>
        <button
          type="button"
          onClick={onQuitCompletely}
          className="inline-flex items-center h-8 px-3 bg-error-container text-on-error-container border border-error hover:opacity-90 font-label text-label-md"
        >
          Close Completely
        </button>
      </div>
    </div>
  </div>
);
