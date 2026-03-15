import { useState, useRef } from "react";
import { getPresignedPost } from "../api";

export default function UploadArea({ onUploaded }) {
  const [dragover, setDragover] = useState(false);
  const inputRef = useRef();

  async function upload(file) {
    if (!file?.type.startsWith("video/")) {
      alert("Only video files");
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      alert("File too large (max 50 MB)");
      return;
    }
    const { url, fields } = await getPresignedPost(file.name, file.type);
    const form = new FormData();
    Object.entries(fields).forEach(([k, v]) => form.append(k, v));
    form.append("file", file);
    await fetch(url, { method: "POST", body: form });
    onUploaded();
  }

  return (
    <div
      className={`upload-area${dragover ? " dragover" : ""}`}
      onClick={() => inputRef.current.click()}
      onDragOver={(e) => { e.preventDefault(); setDragover(true); }}
      onDragLeave={() => setDragover(false)}
      onDrop={(e) => { e.preventDefault(); setDragover(false); upload(e.dataTransfer.files[0]); }}
    >
      <div>Drop a video file or click to select</div>
      <p>Supported: video/* (max 50 MB)</p>
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        style={{ display: "none" }}
        onChange={(e) => e.target.files[0] && upload(e.target.files[0])}
      />
    </div>
  );
}
