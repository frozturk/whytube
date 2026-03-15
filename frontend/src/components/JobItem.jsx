import { useState } from "react";
import StatusBadge from "./StatusBadge";
import JobOutputs from "./JobOutputs";
import { deleteJob } from "../api";

export default function JobItem({ job, onDelete }) {
  const [expanded, setExpanded] = useState(false);
  const name = job.sourceKey ? job.sourceKey.split("/").pop() : "unknown";
  const time = job.createdAt ? new Date(job.createdAt).toLocaleString() : "";

  function handleDelete(e) {
    e.stopPropagation();
    if (!confirm("Delete this job and all its files?")) return;
    deleteJob(job.jobId).then(onDelete);
  }

  return (
    <div className="job" onClick={() => setExpanded(!expanded)}>
      <div className="job-header">
        <div>
          <div className="job-name">{name}</div>
          <div className="job-id">{job.jobId}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: ".5rem" }}>
          <StatusBadge status={job.status} />
          <button className="del-btn" onClick={handleDelete}>&times;</button>
        </div>
      </div>
      <div className="job-time">{time}</div>
      {job.failureReason && <div className="error">{job.failureReason}</div>}
      {expanded && (
        <div className="outputs">
          <JobOutputs jobId={job.jobId} />
        </div>
      )}
    </div>
  );
}
