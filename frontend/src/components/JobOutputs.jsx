import { useState, useEffect, useCallback } from "react";
import { getOutputs } from "../api";

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-2">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className="aspect-video bg-white/5 rounded-sm animate-pulse" />
      ))}
    </div>
  );
}

function Lightbox({ src, type, onClose }) {
  useEffect(() => {
    function onKey(e) { if (e.key === "Escape") onClose(); }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div className="max-w-5xl max-h-[90vh] p-2" onClick={(e) => e.stopPropagation()}>
        {type === "video" ? (
          <video src={src} controls autoPlay className="max-h-[85vh] rounded-sm" />
        ) : (
          <img src={src} className="max-h-[85vh] rounded-sm" />
        )}
      </div>
    </div>
  );
}

export default function JobOutputs({ jobId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [lightbox, setLightbox] = useState(null);

  useEffect(() => {
    getOutputs(jobId)
      .then(setData)
      .catch(() => setError("No outputs yet"));
  }, [jobId]);

  const closeLightbox = useCallback(() => setLightbox(null), []);

  if (error) return <p className="text-sm text-white/40">{error}</p>;
  if (!data) return <SkeletonGrid />;

  const hasThumbnails = data.thumbnails?.length > 0;
  const hasVideos = data.videos?.length > 0;
  const hasFrame = !!data.frame;

  if (!hasThumbnails && !hasVideos && !hasFrame)
    return <p className="text-sm text-white/40">No outputs available</p>;

  return (
    <>
      {hasThumbnails && (
        <>
          <p className="text-[10px] uppercase tracking-wider text-white/40 mb-1">Thumbnails</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {data.thumbnails.map((t) => (
              <div
                key={t.key}
                className="group cursor-pointer rounded-sm overflow-hidden bg-[#111]"
                onClick={(e) => { e.stopPropagation(); setLightbox({ src: t.url, type: "image" }); }}
              >
                <img
                  src={t.url}
                  loading="lazy"
                  className="aspect-video object-cover w-full transition-transform group-hover:scale-105 group-hover:ring-1 group-hover:ring-white/40"
                />
              </div>
            ))}
          </div>
        </>
      )}

      {hasVideos && (
        <>
          <p className="text-[10px] uppercase tracking-wider text-white/40 mb-1 mt-3">Videos</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {data.videos.map((v) => (
              <div
                key={v.key}
                className="group cursor-pointer rounded-sm overflow-hidden bg-[#111]"
                onClick={(e) => { e.stopPropagation(); setLightbox({ src: v.url, type: "video" }); }}
              >
                <video
                  src={v.url}
                  preload="metadata"
                  className="aspect-video object-cover w-full transition-transform group-hover:scale-105 group-hover:ring-1 group-hover:ring-white/40"
                />
              </div>
            ))}
          </div>
        </>
      )}

      {hasFrame && (
        <>
          <p className="text-[10px] uppercase tracking-wider text-white/40 mb-1 mt-3">Source Frame</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div
              className="group cursor-pointer rounded-sm overflow-hidden bg-[#111]"
              onClick={(e) => { e.stopPropagation(); setLightbox({ src: data.frame.url, type: "image" }); }}
            >
              <img
                src={data.frame.url}
                loading="lazy"
                className="aspect-video object-cover w-full transition-transform group-hover:scale-105 group-hover:ring-1 group-hover:ring-white/40"
              />
            </div>
          </div>
        </>
      )}

      {lightbox && <Lightbox src={lightbox.src} type={lightbox.type} onClose={closeLightbox} />}
    </>
  );
}
