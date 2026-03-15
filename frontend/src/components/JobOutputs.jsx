import { useState, useEffect } from "react";
import { getOutputs } from "../api";

export default function JobOutputs({ jobId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    getOutputs(jobId)
      .then(setData)
      .catch(() => setError("No outputs yet"));
  }, [jobId]);

  if (error) return <div className="loading">{error}</div>;
  if (!data) return <div className="loading">Loading outputs...</div>;

  const hasThumbnails = data.thumbnails?.length > 0;
  const hasVideos = data.videos?.length > 0;
  const hasFrame = !!data.frame;

  if (!hasThumbnails && !hasVideos && !hasFrame)
    return <div className="loading">No outputs available</div>;

  return (
    <>
      {hasThumbnails && (
        <>
          <div className="section-label">Thumbnails</div>
          <div className="outputs-grid">
            {data.thumbnails.map((t) => (
              <div key={t.key} className="output-card">
                <img src={t.url} loading="lazy" />
                <div className="label">{t.key.split("/").pop()}</div>
              </div>
            ))}
          </div>
        </>
      )}
      {hasVideos && (
        <>
          <div className="section-label">Videos</div>
          <div className="outputs-grid">
            {data.videos.map((v) => (
              <div key={v.key} className="output-card">
                <video src={v.url} controls preload="none" />
                <div className="label">{v.key.split("/").pop()}</div>
              </div>
            ))}
          </div>
        </>
      )}
      {hasFrame && (
        <>
          <div className="section-label">Source Frame</div>
          <div className="outputs-grid">
            <div className="output-card">
              <img src={data.frame.url} loading="lazy" />
              <div className="label">frame.jpg</div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
