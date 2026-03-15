import { useState, useEffect, useRef, useImperativeHandle, forwardRef } from "react";
import { getJobs } from "../api";
import StatusBadge from "./StatusBadge";

function timeAgo(dateStr) {
  const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

const ACTIVE = ["PENDING", "VALIDATING", "PROCESSING"];

function hasActive(jobs) {
  return jobs.some((j) => ACTIVE.includes(j.status));
}

export default forwardRef(function JobList({ onSelectJob, selectedJob }, ref) {
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const intervalRef = useRef(null);

  async function fetchJobs() {
    try {
      const data = await getJobs();
      const sorted = data.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      setJobs(sorted);
      if (!hasActive(sorted) && intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }

  function startPolling() {
    fetchJobs();
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = setInterval(fetchJobs, 5000);
  }

  useImperativeHandle(ref, () => ({ startPolling }));

  useEffect(() => {
    fetchJobs();
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, []);

  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-32 rounded-2xl bg-(--color-surface-card) animate-pulse backdrop-blur-sm border border-(--color-border)" />
        ))}
      </div>
    );
  }

  if (jobs.length === 0) {
    return <p className="text-center text-(--color-text-secondary) py-12">No jobs yet. Upload a video to get started.</p>;
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {jobs.map((job) => (
        <button
          key={job.jobId}
          onClick={() => onSelectJob(job.jobId)}
          className={`text-left p-5 rounded-2xl bg-(--color-surface-card) backdrop-blur-sm border transition-all cursor-pointer hover:scale-[1.02] ${
            selectedJob === job.jobId ? "border-(--color-text-primary)" : "border-(--color-border) hover:border-(--color-text-secondary)"
          }`}
        >
          <div className="flex items-center justify-between mb-3">
            <StatusBadge status={job.status} />
            <span className="text-xs text-(--color-text-secondary)">{timeAgo(job.createdAt)}</span>
          </div>
          <p className="text-sm font-medium truncate">{job.sourceKey?.split("/").pop() || job.jobId}</p>
          {job.failureReason && (
            <p className="text-xs text-(--color-text-secondary) mt-2 truncate">{job.failureReason}</p>
          )}
        </button>
      ))}
    </div>
  );
});
