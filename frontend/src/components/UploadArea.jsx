import { useState, useRef } from "react";
import { getPresignedPost } from "../api";

export default function UploadArea({ onUploaded, addToast }) {
  const [dragover, setDragover] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [fileName, setFileName] = useState("");
  const inputRef = useRef();

  function upload(file) {
    if (!file?.type.startsWith("video/")) {
      addToast("Only video files are supported", "error");
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      addToast("File too large (max 50 MB)", "error");
      return;
    }

    setUploading(true);
    setProgress(0);
    setFileName(file.name);

    getPresignedPost(file.name, file.type)
      .then(({ url, fields }) => {
        const form = new FormData();
        Object.entries(fields).forEach(([k, v]) => form.append(k, v));
        form.append("file", file);

        const xhr = new XMLHttpRequest();
        xhr.upload.addEventListener("progress", (e) => {
          if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
        });
        xhr.addEventListener("load", () => {
          setUploading(false);
          setProgress(0);
          addToast("Upload complete", "success");
          onUploaded();
        });
        xhr.addEventListener("error", () => {
          setUploading(false);
          addToast("Upload failed", "error");
        });
        xhr.open("POST", url);
        xhr.send(form);
      })
      .catch(() => {
        setUploading(false);
        addToast("Failed to get upload URL", "error");
      });
  }

  if (uploading) {
    return (
      <div className="border-2 border-indigo-500/50 rounded-xl p-6 bg-surface">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm text-gray-300 truncate max-w-xs">{fileName}</span>
          <span className="text-sm font-mono text-indigo-400">{progress}%</span>
        </div>
        <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-indigo-500 rounded-full transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${
        dragover
          ? "border-indigo-500 bg-indigo-500/10"
          : "border-gray-700 hover:border-gray-500"
      }`}
      onClick={() => inputRef.current.click()}
      onDragOver={(e) => { e.preventDefault(); setDragover(true); }}
      onDragLeave={() => setDragover(false)}
      onDrop={(e) => { e.preventDefault(); setDragover(false); upload(e.dataTransfer.files[0]); }}
    >
      <svg
        className={`mx-auto mb-2 w-10 h-10 text-gray-500 transition-transform ${dragover ? "scale-110 text-indigo-400" : ""}`}
        fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 16.5V9.75m0 0 3 3m-3-3-3 3M6.75 19.5a4.5 4.5 0 0 1-1.41-8.775 5.25 5.25 0 0 1 10.233-2.33 3 3 0 0 1 3.758 3.848A3.752 3.752 0 0 1 18 19.5H6.75Z" />
      </svg>
      <p className="text-sm text-gray-300">
        {dragover ? "Drop to upload" : "Drop a video or click to browse"}
      </p>
      <p className="text-xs text-gray-500 mt-1">MP4, MOV, WebM — up to 50 MB</p>
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => e.target.files[0] && upload(e.target.files[0])}
      />
    </div>
  );
}
