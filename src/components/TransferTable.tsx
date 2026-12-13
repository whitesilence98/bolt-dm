import React from "react";
import { Icon } from "./Icon";
import type { DownloadStatus, DownloadTask } from "../types/download";
import { formatClock, formatRate, formatSize } from "../utils/format";
import { iconForFile } from "../utils/files";

interface Props {
  tasks: DownloadTask[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRemove: (id: string) => void;
  onReveal: (task: DownloadTask) => void;
  onCopy: (task: DownloadTask) => void;
  onAdd: () => void;
}

type Tone = "primary" | "warning" | "success" | "error";

function toneOf(s: DownloadStatus): Tone {
  switch (s) {
    case "downloading":
    case "probing":
    case "merging":
      return "primary";
    case "completed":
      return "success";
    case "error":
    case "cancelled":
      return "error";
    default:
      return "warning";
  }
}

const BADGE: Record<Tone, string> = {
  primary: "bg-primary-container border-primary text-on-primary-container",
  warning: "bg-warning-container border-warning text-on-warning-container",
  success: "bg-success-container border-success text-on-success-container",
  error: "bg-error-container border-error text-on-error-container",
};
const DOT: Record<Tone, string> = {
  primary: "bg-primary",
  warning: "bg-warning",
  success: "bg-success",
  error: "bg-error",
};

const STATUS_LABEL: Record<DownloadStatus, string> = {
  queued: "Queued",
  probing: "Probing",
  downloading: "Active",
  merging: "Merging",
  paused: "Paused",
  completed: "Completed",
  error: "Failed",
  cancelled: "Cancelled",
};

const TH = "px-3 py-2 font-label text-label-sm text-on-surface-muted uppercase";

const BTN_BASE =
  "row-action-btn w-6 h-6 inline-flex items-center justify-center border border-transparent ";

interface Action {
  key: string;
  title: string;
  icon: string;
  variant: "neutral" | "primary" | "danger";
  onClick?: () => void;
}

const TransferRow: React.FC<{
  task: DownloadTask;
  selected: boolean;
  p: Props;
}> = ({ task, selected, p }) => {
  const tone = toneOf(task.status);
  const isActive = task.status === "downloading";
  const total = task.total_size ?? 0;
  const pct =
    task.status === "completed"
      ? 100
      : total > 0
      ? Math.min(100, (task.downloaded / total) * 100)
      : 0;

  // 8-cell segmented progress bar
  const unit = pct / 12.5;
  const full = Math.floor(unit);
  const frac = unit - full;
  const cells = Array.from({ length: 8 }, (_, i) =>
    i < full ? "full" : i === full && full < 8 && frac >= 0.3 ? "partial" : "empty"
  );
  const fill = DOT[tone];

  const pctText = pct >= 100 ? "100%" : `${pct.toFixed(1)}%`;
  const pctCls =
    tone === "success"
      ? "text-success"
      : tone === "error"
      ? "text-error"
      : isActive || task.status === "probing" || task.status === "merging"
      ? "text-on-surface"
      : task.status === "paused"
      ? "text-on-surface-muted"
      : "text-on-surface-subtle";

  const sizeCls = isActive ? "text-on-surface" : "text-on-surface-muted";

  let eta: React.ReactNode;
  if (isActive && task.speed_bps > 0 && total > 0) {
    eta = (
      <span className="font-mono text-mono-md text-on-surface tabular-nums">
        {formatClock(Math.ceil(Math.max(0, total - task.downloaded) / task.speed_bps))}
      </span>
    );
  } else if (task.status === "completed") {
    eta = <span className="font-mono text-mono-md text-on-surface-subtle tabular-nums">00:00</span>;
  } else if (task.status === "error") {
    const m = /HTTP\s*(\d{3})/i.exec(task.error ?? "");
    eta = (
      <span className="font-mono text-mono-md text-error tabular-nums">
        {m ? `ERR_${m[1]}` : "ERR"}
      </span>
    );
  } else {
    eta = <span className="font-mono text-mono-md text-on-surface-subtle tabular-nums">--:--</span>;
  }

  const iconCls =
    tone === "error"
      ? "text-error"
      : selected && tone === "primary"
      ? "text-primary"
      : "text-on-surface-muted";

  // Row actions by state (existing capabilities only)
  const folder: Action = {
    key: "folder",
    title: "Open Folder",
    icon: "folder_open",
    variant: "neutral",
    onClick: task.status === "completed" ? () => p.onReveal(task) : undefined,
  };
  const copy: Action = {
    key: "copy",
    title: "Copy Link",
    icon: "content_copy",
    variant: "neutral",
    onClick: () => p.onCopy(task),
  };
  const del: Action = {
    key: "delete",
    title: "Delete",
    icon: "delete",
    variant: "danger",
    onClick: () => p.onRemove(task.id),
  };
  const pause: Action = {
    key: "pause",
    title: "Pause",
    icon: "pause",
    variant: "neutral",
    onClick: () => p.onPause(task.id),
  };
  const resume: Action = {
    key: "resume",
    title: "Resume",
    icon: "play_arrow",
    variant: "primary",
    onClick: () => p.onResume(task.id),
  };
  const retry: Action = {
    key: "retry",
    title: "Retry",
    icon: "refresh",
    variant: "primary",
    onClick: () => p.onResume(task.id),
  };

  let actions: Action[];
  switch (task.status) {
    case "downloading":
    case "probing":
    case "queued":
      actions = [pause, folder, copy, del];
      break;
    case "paused":
      actions = [resume, folder, copy, del];
      break;
    case "error":
      actions = [retry, copy, del];
      break;
    case "cancelled":
      actions = [copy, del];
      break;
    default:
      actions = [folder, copy, del];
  }

  const hoverBg = selected ? "hover:bg-surface-hover" : "hover:bg-surface-active";
  const variantCls = (v: Action["variant"]) =>
    v === "primary"
      ? `text-primary ${hoverBg} hover:border-border`
      : v === "danger"
      ? "text-on-surface-muted hover:text-error hover:bg-error-container hover:border-error"
      : `text-on-surface-muted hover:text-on-surface ${hoverBg} hover:border-border`;

  return (
    <tr
      aria-selected={selected}
      onClick={() => p.onSelect(task.id)}
      className={`transfer-row group border-b border-border cursor-pointer transition-colors duration-state-change ease-state-change ${
        selected ? "bg-surface-active" : "hover:bg-surface-hover"
      }`}
    >
      <td className="px-4 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Icon name={iconForFile(task.filename)} className={`text-base shrink-0 ${iconCls}`} />
          <span
            className={`font-body text-body-md truncate ${
              selected ? "text-on-surface-active" : "text-on-surface"
            }`}
            title={task.filename || task.url}
          >
            {task.filename || task.url}
          </span>
        </div>
      </td>

      <td className="px-3 py-2.5">
        <span className={`font-mono text-mono-md tabular-nums whitespace-nowrap ${sizeCls}`}>
          {total > 0
            ? `${formatSize(pct >= 100 ? total : task.downloaded)} / ${formatSize(total)}`
            : formatSize(task.downloaded)}
        </span>
      </td>

      <td className="px-3 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex-1 h-1 bg-surface-hover grid grid-cols-8 gap-0.5">
            {cells.map((c, i) => (
              <div
                key={i}
                className={c === "empty" ? "bg-border" : fill}
                style={c === "partial" ? { opacity: Math.min(0.9, Math.max(0.4, frac)) } : undefined}
              />
            ))}
          </div>
          <span className={`font-mono text-mono-sm tabular-nums w-10 text-right ${pctCls}`}>
            {pctText}
          </span>
        </div>
      </td>

      <td className="px-3 py-2.5 text-right">
        {isActive ? (
          <span className="font-mono text-mono-md text-primary tabular-nums whitespace-nowrap">
            {formatRate(task.speed_bps)}
          </span>
        ) : (
          <span className="font-mono text-mono-md text-on-surface-subtle tabular-nums">--</span>
        )}
      </td>

      <td className="px-3 py-2.5 text-right">{eta}</td>

      <td className="px-3 py-2.5">
        <span
          role="status"
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 border ${BADGE[tone]}`}
        >
          <span className={`w-1.5 h-1.5 ${DOT[tone]}`} aria-hidden="true" />
          <span className="font-label text-label-sm uppercase">{STATUS_LABEL[task.status]}</span>
        </span>
      </td>

      <td className="px-3 py-2.5 text-right">
        <div
          className={`inline-flex items-center justify-end gap-1 transition-opacity duration-state-change ease-state-change ${
            selected
              ? "opacity-100"
              : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
          }`}
        >
          {actions.map((a) => (
            <button
              key={a.key}
              type="button"
              title={a.title}
              aria-label={a.title}
              onClick={(e) => {
                e.stopPropagation();
                a.onClick?.();
              }}
              className={BTN_BASE + variantCls(a.variant)}
            >
              <Icon name={a.icon} className="text-sm" />
            </button>
          ))}
        </div>
      </td>
    </tr>
  );
};

export const TransferTable: React.FC<Props> = (p) => (
  <div className="w-full">
    <table className="w-full border-collapse text-left table-fixed">
      <thead className="sticky top-0 z-10 bg-surface border-b border-border">
        <tr>
          <th scope="col" className="w-2/5 px-4 py-2 font-label text-label-sm text-on-surface-muted uppercase">
            File Name
          </th>
          <th scope="col" className={`w-48 ${TH}`}>Size</th>
          <th scope="col" className={`w-44 ${TH}`}>Progress</th>
          <th scope="col" className={`w-28 ${TH} text-right`}>Speed</th>
          <th scope="col" className={`w-24 ${TH} text-right`}>ETA</th>
          <th scope="col" className={`w-28 ${TH}`}>Status</th>
          <th scope="col" className={`w-32 ${TH} text-right`}>
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {p.tasks.map((t) => (
          <TransferRow key={t.id} task={t} selected={t.id === p.selectedId} p={p} />
        ))}
      </tbody>
    </table>

    {p.tasks.length === 0 && (
      <div className="flex flex-col items-center gap-3 py-16 text-on-surface-muted">
        <Icon name="download" className="text-[32px]" />
        <p className="font-body text-body-md">No downloads here yet.</p>
        <button
          type="button"
          onClick={p.onAdd}
          className="inline-flex items-center gap-2 h-8 px-3 bg-primary text-on-primary font-label text-label-sm uppercase hover:opacity-90 transition-opacity duration-state-change ease-state-change"
        >
          <Icon name="add_link" className="text-base" /> Add download
        </button>
      </div>
    )}
  </div>
);
