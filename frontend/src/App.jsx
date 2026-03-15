import { useState, useCallback } from "react";
import ThemeToggle from "./components/ThemeToggle";
import Upload from "./components/Upload";
import JobList from "./components/JobList";
import JobDetail from "./components/JobDetail";

export default function App() {
  const [selectedJob, setSelectedJob] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const handleUploadComplete = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-50 backdrop-blur-xl bg-(--color-surface)/80 border-b border-(--color-border)">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <h1 className="text-lg font-bold bg-gradient-to-r from-violet-500 via-indigo-500 to-blue-500 bg-clip-text text-transparent">
            Video Processor
          </h1>
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        {selectedJob ? (
          <JobDetail jobId={selectedJob} onBack={() => setSelectedJob(null)} />
        ) : (
          <>
            <Upload onUploadComplete={handleUploadComplete} />
            <div>
              <h2 className="text-lg font-semibold mb-4">Jobs</h2>
              <JobList key={refreshKey} onSelectJob={setSelectedJob} />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
