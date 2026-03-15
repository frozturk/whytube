import { useState, useEffect, useCallback, useRef } from "react";
import { getJobs, getJob } from "./api";
import UploadArea from "./components/UploadArea";
import JobCard from "./components/JobCard";
import Toast from "./components/Toast";

function SkeletonCard() {
  return (
    <div className="bg-[#111] border border-white/10 rounded-sm p-4 animate-pulse">
      <div className="flex justify-between items-center">
        <div>
          <div className="h-4 w-40 bg-white/5 rounded-sm" />
          <div className="h-3 w-56 bg-white/5 rounded-sm mt-2" />
        </div>
        <div className="h-6 w-20 bg-white/5 rounded-sm" />
      </div>
      <div className="h-3 w-24 bg-white/5 rounded-sm mt-3" />
    </div>
  );
}

export default function App() {
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState([]);
  const polling = useRef({});
  const toastId = useRef(0);

  function addToast(message, type = "info") {
    const id = ++toastId.current;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => removeToast(id), 4000);
  }

  function removeToast(id) {
    setToasts((prev) =>
      prev.map((t) => (t.id === id ? { ...t, exiting: true } : t))
    );
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 300);
  }

  const loadJobs = useCallback(async () => {
    try {
      const data = await getJobs();
      setJobs(data);
      data.forEach((j) => {
        if (j.status !== "COMPLETE" && j.status !== "FAILED") startPolling(j.jobId);
      });
    } finally {
      setLoading(false);
    }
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
    <div className="min-h-screen bg-black text-white">
      <header className="border-b border-white/10 px-4 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <h1 className="text-lg font-semibold text-white">Video Processor</h1>
          {jobs.length > 0 && (
            <span className="text-xs bg-white/10 text-white/60 px-2 py-0.5 rounded-sm">
              {jobs.length} job{jobs.length !== 1 && "s"}
            </span>
          )}
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6">
        <UploadArea onUploaded={loadJobs} addToast={addToast} />

        <section className="mt-6 flex flex-col gap-3">
          {loading ? (
            <>
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </>
          ) : jobs.length === 0 ? (
            <div className="text-center py-16 text-white/40">
              <svg className="mx-auto mb-3 w-12 h-12 opacity-40" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="m15.75 10.5 4.72-4.72a.75.75 0 0 1 1.28.53v11.38a.75.75 0 0 1-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 0 0 2.25-2.25v-9a2.25 2.25 0 0 0-2.25-2.25h-9A2.25 2.25 0 0 0 2.25 7.5v9a2.25 2.25 0 0 0 2.25 2.25Z" />
              </svg>
              <p className="text-sm">No jobs yet — upload a video to get started</p>
            </div>
          ) : (
            jobs.map((j) => (
              <JobCard key={j.jobId} job={j} onRefresh={loadJobs} addToast={addToast} />
            ))
          )}
        </section>
      </main>

      <div className="fixed bottom-4 right-4 flex flex-col gap-2 z-50">
        {toasts.map((t) => (
          <Toast key={t.id} toast={t} onDismiss={() => removeToast(t.id)} />
        ))}
      </div>
    </div>
  );
}
