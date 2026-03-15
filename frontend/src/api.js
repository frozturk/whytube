const BASE = import.meta.env.VITE_API_URL || "";

async function request(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, opts);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

export const getJobs = () => request("/jobs");
export const getJob = (id) => request(`/job/${id}`);
export const getOutputs = (id) => request(`/job/${id}/outputs`);
export const deleteJob = (id) => request(`/job/${id}`, { method: "DELETE" });
export const getPresignedPost = (filename, contentType) =>
  request(`/upload-url?filename=${encodeURIComponent(filename)}&content_type=${encodeURIComponent(contentType)}`);
