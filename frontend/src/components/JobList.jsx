import JobItem from "./JobItem";

export default function JobList({ jobs, onRefresh }) {
  if (!jobs.length) return <div className="empty">No jobs yet</div>;

  return (
    <div className="jobs">
      {jobs.map((j) => (
        <JobItem key={j.jobId} job={j} onDelete={onRefresh} />
      ))}
    </div>
  );
}
