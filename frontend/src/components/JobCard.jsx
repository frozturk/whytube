import { useState, useRef } from "react";
import { deleteJob } from "../api";
import JobOutputs from "./JobOutputs";

const STEPS = ["PENDING", "VALIDATING", "TRANSCODING", "GENERATING_THUMBNAILS", "COMPLETE"];

const STEP_LABELS = ["Queued", "Valid", "Transcode", "Thumbs", "Done"];

function stepIndex(status) {
  const idx = STEPS.indexOf(status);
  return idx === -1 ? -1 : idx;
}

function relativeTime(iso) {
  if (!iso) return "";
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function Pipeline({ status }) {
  const current = stepIndex(status);
  const failed = status === "FAILED";

  return (
    <div className="mt-3">
      <div className="flex items-center">
        {STEPS.map((step, i) => {
          const completed = current > i;
          const active = current === i && !failed;
          const isFailed = failed && current === i;

          return (
            <div key={step} className="flex items-center">
              {i > 0 && (
                <div className={`w-6 h-0.5 ${completed ? "bg-indigo-500" : "bg-gray-700"}`} />
              )}
              <div
                className={`w-3 h-3 rounded-full flex items-center justify-center text-[8px] ${
                  isFailed
                    ? "bg-red-500"
                    : completed
                    ? "bg-indigo-500"
                    : active
                    ? "bg-indigo-500 animate-pulse-glow"
                    : "bg-gray-700"
                }`}
              >
                {isFailed && <span className="text-white font-bold">×</span>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center mt-1">
        {STEPS.map((step, i) => {
          const completed = current > i;
          const active = current === i && !failed;
          const isFailed = failed && current === i;

          return (
            <div key={step} className="flex items-center">
              {i > 0 && <div className="w-6" />}
              <span className={`w-3 text-center text-[10px] ${
                isFailed ? "text-red-400" : completed || active ? "text-gray-300" : "text-gray-600"
              }`}>
                {STEP_LABELS[i]}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function JobCard({ job, onRefresh, addToast }) {
  const [expanded, setExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const timerRef = useRef(null);

  const name = job.sourceKey ? job.sourceKey.split("/").pop() : "unknown";

  function handleDelete(e) {
    e.stopPropagation();
    if (!confirmDelete) {
      setConfirmDelete(true);
      timerRef.current = setTimeout(() => setConfirmDelete(false), 3000);
      return;
    }
    clearTimeout(timerRef.current);
    setConfirmDelete(false);
    deleteJob(job.jobId).then(() => {
      addToast("Job deleted", "success");
      onRefresh();
    }).catch(() => addToast("Failed to delete job", "error"));
  }

  return (
    <div
      className="bg-surface hover:bg-surface-hover rounded-xl p-4 cursor-pointer transition-colors"
      onClick={() => setExpanded(!expanded)}
    >
      <div className="flex justify-between items-start">
        <div className="min-w-0 flex-1">
          <div className="text-sm text-gray-200 truncate">{name}</div>
          <div className="text-xs text-gray-500 font-mono mt-0.5">{job.jobId}</div>
        </div>
        <div className="flex items-center gap-2 shrink-0 ml-3">
          <button
            onClick={handleDelete}
            className={`text-xs px-2 py-0.5 rounded border transition-all ${
              confirmDelete
                ? "border-red-500 text-red-400 bg-red-500/10"
                : "border-gray-700 text-gray-500 hover:border-red-500 hover:text-red-400"
            }`}
          >
            {confirmDelete ? "Delete?" : "×"}
          </button>
          <svg
            className={`w-4 h-4 text-gray-500 transition-transform ${expanded ? "rotate-180" : ""}`}
            fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
          </svg>
        </div>
      </div>

      <div className="flex items-center justify-between mt-1">
        <span className="text-xs text-gray-600">{relativeTime(job.createdAt)}</span>
      </div>

      <Pipeline status={job.status} />

      {job.failureReason && (
        <div className="mt-3 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
          {job.failureReason}
        </div>
      )}

      <div
        className="grid transition-[grid-template-rows] duration-300"
        style={{ gridTemplateRows: expanded ? "1fr" : "0fr" }}
      >
        <div className="overflow-hidden">
          {expanded && (
            <div className="pt-4 mt-3 border-t border-gray-800">
              <JobOutputs jobId={job.jobId} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
