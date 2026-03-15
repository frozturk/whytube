import { useState, useRef } from "react";
import { getUploadUrl } from "../api";

export default function UploadArea({ onUploaded }) {
  const [dragover, setDragover] = useState(false);
  const inputRef = useRef();

  async function upload(file) {
    if (!file?.type.startsWith("video/")) {
      alert("Only video files");
      return;
    }
    const { uploadUrl } = await getUploadUrl(file.name, file.type);
    await fetch(uploadUrl, {
      method: "PUT",
      body: file,
      headers: { "Content-Type": file.type },
    });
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
      <p>Supported: video/*</p>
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
