import { useState, useEffect, useCallback, useRef } from "react";
import { getJobs, getJob } from "./api";
import UploadArea from "./components/UploadArea";
import JobList from "./components/JobList";

export default function App() {
  const [jobs, setJobs] = useState([]);
  const polling = useRef({});

  const loadJobs = useCallback(async () => {
    const data = await getJobs();
    setJobs(data);
    data.forEach((j) => {
      if (j.status !== "COMPLETE" && j.status !== "FAILED") startPolling(j.jobId);
    });
  }, []);

  function startPolling(jobId) {
    if (polling.current[jobId]) return;
    polling.current[jobId] = true;

    (async function poll() {
      try {
        const data = await getJob(jobId);
        setJobs((prev) =>
          prev.map((j) => (j.jobId === jobId ? { ...j, status: data.status } : j))
        );
        if (data.status !== "COMPLETE" && data.status !== "FAILED") {
          setTimeout(poll, 3000);
        } else {
          delete polling.current[jobId];
          loadJobs();
        }
      } catch {
        delete polling.current[jobId];
      }
    })();
  }

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  return (
    <div className="wrap">
      <h1>Video Processor</h1>
      <UploadArea onUploaded={loadJobs} />
      <h2>Jobs</h2>
      <JobList jobs={jobs} onRefresh={loadJobs} />
    </div>
  );
}
