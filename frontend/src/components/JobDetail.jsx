import { useState, useEffect, useRef, memo } from "react";
import { getJob, getOutputs, deleteJob } from "../api";
import StatusBadge from "./StatusBadge";

const TERMINAL = ["COMPLETED", "FAILED"];

export default memo(function JobDetail({ jobId, onClose, onDeleted }) {
  const [job, setJob] = useState(null);
  const [outputs, setOutputs] = useState(null);
  const [loading, setLoading] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [selectedVideo, setSelectedVideo] = useState(0);
  const outputsLoaded = useRef(false);
  const intervalRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    outputsLoaded.current = false;
    setLoading(true);
    setJob(null);
    setOutputs(null);
    setSelectedVideo(0);
    setConfirmDelete(false);

    function stopPolling() {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }

    async function poll() {
      try {
        const jobData = await getJob(jobId);
        if (cancelled) return;
        setJob(jobData);

        if (TERMINAL.includes(jobData.status)) {
          stopPolling();
          if (!outputsLoaded.current) {
            const outputData = await getOutputs(jobId).catch(() => null);
            if (cancelled) return;
            outputsLoaded.current = true;
            setOutputs(outputData);
          }
        }
      } catch {
        /* ignore */
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    async function init() {
      try {
        const jobData = await getJob(jobId);
        if (cancelled) return;
        setJob(jobData);

        if (TERMINAL.includes(jobData.status)) {
          const outputData = await getOutputs(jobId).catch(() => null);
          if (cancelled) return;
          outputsLoaded.current = true;
          setOutputs(outputData);
        } else {
          intervalRef.current = setInterval(poll, 5000);
        }
      } catch {
        /* ignore */
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    init();
    return () => { cancelled = true; stopPolling(); };
  }, [jobId]);

  async function handleDelete() {
    await deleteJob(jobId);
    onDeleted?.();
  }

  if (loading) {
    return <div className="h-64 rounded-2xl bg-(--color-surface-card) animate-pulse backdrop-blur-sm border border-(--color-border)" />;
  }

  if (!job) {
    return <p className="text-center text-(--color-text-secondary) py-12">Job not found.</p>;
  }

  const videos = outputs?.videos || [];
  const thumbnails = outputs?.thumbnails || [];
  const frame = outputs?.frame;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <h3 className="text-lg font-bold flex-1 truncate">{job.sourceKey?.split("/").pop() || job.jobId}</h3>
        <StatusBadge status={job.status} />
        <button
          onClick={onClose}
          className="p-2 rounded-lg bg-(--color-surface-alt) hover:bg-(--color-border) cursor-pointer"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className="rounded-2xl bg-(--color-surface-card) backdrop-blur-sm border border-(--color-border) p-5 space-y-3">
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-(--color-text-secondary)">Job ID</p>
            <p className="font-mono text-xs mt-1 truncate">{job.jobId}</p>
          </div>
          <div>
            <p className="text-(--color-text-secondary)">Status</p>
            <p className="mt-1">{job.status}</p>
          </div>
          <div>
            <p className="text-(--color-text-secondary)">Created</p>
            <p className="mt-1">{new Date(job.createdAt).toLocaleString()}</p>
          </div>
          <div>
            <p className="text-(--color-text-secondary)">Updated</p>
            <p className="mt-1">{new Date(job.updatedAt).toLocaleString()}</p>
          </div>
        </div>
        {job.failureReason && (
          <div className="p-3 rounded-lg bg-(--color-surface-alt) border border-(--color-border)">
            <p className="text-sm text-(--color-text-secondary)">{job.failureReason}</p>
          </div>
        )}
      </div>

      {videos.length > 0 && (
        <div className="space-y-3">
          <h4 className="font-semibold text-sm">Videos</h4>
          {videos.length > 1 && (
            <div className="flex gap-2 flex-wrap">
              {videos.map((v, i) => (
                <button
                  key={v.key}
                  onClick={() => setSelectedVideo(i)}
                  className={`px-3 py-1.5 rounded-lg text-sm cursor-pointer transition-all ${
                    selectedVideo === i
                      ? "bg-(--color-text-primary) text-(--color-surface)"
                      : "bg-(--color-surface-alt) hover:bg-(--color-border)"
                  }`}
                >
                  {v.key.split("/").pop()}
                </button>
              ))}
            </div>
          )}
          <video
            src={videos[selectedVideo]?.url}
            controls
            className="w-full rounded-2xl bg-black"
          />
        </div>
      )}

      {frame && (
        <div className="space-y-3">
          <h4 className="font-semibold text-sm">Frame Preview</h4>
          <img src={frame.url} alt="Frame" className="w-full max-w-md rounded-2xl" />
        </div>
      )}

      {thumbnails.length > 0 && (
        <div className="space-y-3">
          <h4 className="font-semibold text-sm">Thumbnails</h4>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {thumbnails.map((t) => (
              <img key={t.key} src={t.url} alt="Thumbnail" className="rounded-xl w-full" />
            ))}
          </div>
        </div>
      )}

      <div className="pt-4 border-t border-(--color-border)">
        {confirmDelete ? (
          <div className="flex items-center gap-3">
            <span className="text-sm text-(--color-text-secondary)">Are you sure?</span>
            <button
              onClick={handleDelete}
              className="px-4 py-2 rounded-lg bg-(--color-text-primary) text-(--color-surface) text-sm font-medium cursor-pointer"
            >
              Delete
            </button>
            <button
              onClick={() => setConfirmDelete(false)}
              className="px-4 py-2 rounded-lg bg-(--color-surface-alt) text-sm hover:bg-(--color-border) cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            onClick={() => setConfirmDelete(true)}
            className="px-4 py-2 rounded-lg bg-(--color-surface-alt) text-(--color-text-secondary) text-sm font-medium hover:bg-(--color-border) cursor-pointer"
          >
            Delete Job
          </button>
        )}
      </div>
    </div>
  );
});
