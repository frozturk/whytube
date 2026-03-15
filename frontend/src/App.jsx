import { useState, useRef, useCallback } from "react";
import ThemeToggle from "./components/ThemeToggle";
import Upload from "./components/Upload";
import JobList from "./components/JobList";
import JobDetail from "./components/JobDetail";

export default function App() {
  const [selectedJob, setSelectedJob] = useState(null);
  const jobListRef = useRef();

  const onUploadComplete = useCallback(() => {
    jobListRef.current?.startPolling();
  }, []);

  const onDetailClose = useCallback(() => setSelectedJob(null), []);

  const onDetailDeleted = useCallback(() => {
    setSelectedJob(null);
    jobListRef.current?.startPolling();
  }, []);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-50 backdrop-blur-xl bg-(--color-surface)/80 border-b border-(--color-border)">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <h1 className="text-lg font-bold">Video Processor</h1>
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="space-y-8">
            <Upload onUploadComplete={onUploadComplete} />
            <div>
              <h2 className="text-lg font-semibold mb-4">Jobs</h2>
              <JobList ref={jobListRef} onSelectJob={setSelectedJob} selectedJob={selectedJob} />
            </div>
          </div>

          <div className="lg:sticky lg:top-24 lg:self-start">
            {selectedJob ? (
              <JobDetail
                jobId={selectedJob}
                onClose={onDetailClose}
                onDeleted={onDetailDeleted}
              />
            ) : (
              <div className="flex items-center justify-center h-64 rounded-2xl border border-dashed border-(--color-border) text-(--color-text-secondary) text-sm">
                Select a job to view details
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
