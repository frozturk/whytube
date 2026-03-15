import { useState, useRef } from "react";
import { getPresignedPost } from "../api";

export default function Upload({ onUploadComplete }) {
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);
  const inputRef = useRef();

  async function handleFile(file) {
    if (!file.type.startsWith("video/")) {
      setError("Please select a video file");
      return;
    }
    setError(null);
    setUploading(true);
    setProgress(0);

    try {
      const { url, fields } = await getPresignedPost(file.name, file.type);
      const formData = new FormData();
      Object.entries(fields).forEach(([k, v]) => formData.append(k, v));
      formData.append("file", file);

      await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", url);
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
        };
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed: ${xhr.status}`)));
        xhr.onerror = () => reject(new Error("Upload failed"));
        xhr.send(formData);
      });

      setProgress(100);
      onUploadComplete?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      onClick={() => !uploading && inputRef.current?.click()}
      className={`relative rounded-2xl border-2 border-dashed p-8 text-center cursor-pointer transition-all
        ${dragging ? "border-(--color-text-primary) bg-(--color-surface-alt) scale-[1.02]" : "border-(--color-border) hover:border-(--color-text-secondary)"}
        ${uploading ? "pointer-events-none" : ""}`}
    >
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => e.target.files[0] && handleFile(e.target.files[0])}
      />
      {uploading ? (
        <div className="space-y-3">
          <div className="w-full bg-(--color-surface-alt) rounded-full h-2 overflow-hidden">
            <div
              className="h-full rounded-full bg-(--color-text-primary) transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-sm text-(--color-text-secondary)">{progress}% uploaded</p>
        </div>
      ) : (
        <div className="space-y-2">
          <svg className="w-10 h-10 mx-auto text-(--color-text-secondary)" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
          </svg>
          <p className="font-medium">Drop a video here or click to browse</p>
          <p className="text-sm text-(--color-text-secondary)">Supports all video formats</p>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-(--color-text-secondary)">{error}</p>}
    </div>
  );
}
