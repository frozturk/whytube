const { DynamoDBClient, GetItemCommand, DeleteItemCommand, ScanCommand } = require("@aws-sdk/client-dynamodb");
const { S3Client, GetObjectCommand, ListObjectsV2Command, DeleteObjectsCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");

const dynamo = new DynamoDBClient({ region: process.env.REGION });
const s3 = new S3Client({ region: process.env.REGION });

exports.handler = async (event) => {
  const route = event.routeKey || "";

  if (route === "GET /jobs") return handleListJobs();
  if (route === "GET /job/{id}") return handleGetJob(event);
  if (route === "GET /job/{id}/outputs") return handleGetOutputs(event);
  if (route === "DELETE /job/{id}") return handleDeleteJob(event);

  return {
    statusCode: 200,
    headers: { "Content-Type": "text/html" },
    body: html(),
  };
};

async function handleListJobs() {
  const result = await dynamo.send(new ScanCommand({
    TableName: process.env.JOBS_TABLE,
    ProjectionExpression: "job_id, #s, created_at, updated_at, source_key",
    ExpressionAttributeNames: { "#s": "status" },
  }));

  const jobs = (result.Items || []).map(parseItem).sort((a, b) =>
    (b.createdAt || "").localeCompare(a.createdAt || "")
  );

  return json(200, jobs);
}

async function handleGetJob(event) {
  const jobId = event.pathParameters?.id;
  if (!jobId) return json(400, { error: "missing job id" });

  const result = await dynamo.send(new GetItemCommand({
    TableName: process.env.JOBS_TABLE,
    Key: { job_id: { S: jobId } },
  }));

  if (!result.Item) return json(404, { error: "job not found" });

  return json(200, parseItem(result.Item));
}

async function handleGetOutputs(event) {
  const jobId = event.pathParameters?.id;
  if (!jobId) return json(400, { error: "missing job id" });

  const result = await dynamo.send(new GetItemCommand({
    TableName: process.env.JOBS_TABLE,
    Key: { job_id: { S: jobId } },
  }));

  if (!result.Item) return json(404, { error: "job not found" });

  const item = result.Item;
  const bucket = process.env.PROCESSED_BUCKET;

  const videos = await signKeys(bucket, listAttr(item.videos));
  const thumbnails = await signKeys(bucket, listAttr(item.thumbnails));
  const frame = item.frame_key?.S
    ? { key: item.frame_key.S, url: await sign(bucket, item.frame_key.S) }
    : null;

  return json(200, { jobId, videos, thumbnails, frame });
}

async function handleDeleteJob(event) {
  const jobId = event.pathParameters?.id;
  if (!jobId) return json(400, { error: "missing job id" });

  const result = await dynamo.send(new GetItemCommand({
    TableName: process.env.JOBS_TABLE,
    Key: { job_id: { S: jobId } },
  }));

  if (!result.Item) return json(404, { error: "job not found" });

  await deleteS3Prefix(process.env.RAW_BUCKET, jobId + "/");
  await deleteS3Prefix(process.env.PROCESSED_BUCKET, jobId + "/");

  await dynamo.send(new DeleteItemCommand({
    TableName: process.env.JOBS_TABLE,
    Key: { job_id: { S: jobId } },
  }));

  return json(200, { deleted: jobId });
}

async function deleteS3Prefix(bucket, prefix) {
  const list = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix }));
  if (!list.Contents || !list.Contents.length) return;
  await s3.send(new DeleteObjectsCommand({
    Bucket: bucket,
    Delete: { Objects: list.Contents.map(o => ({ Key: o.Key })) },
  }));
}

async function sign(bucket, key) {
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 3600 });
}

async function signKeys(bucket, keys) {
  return Promise.all(keys.map(async (key) => ({ key, url: await sign(bucket, key) })));
}

function listAttr(attr) {
  return (attr?.L || []).map(i => i.S);
}

function parseItem(item) {
  return {
    jobId: item.job_id?.S,
    status: item.status?.S,
    createdAt: item.created_at?.S,
    updatedAt: item.updated_at?.S,
    sourceKey: item.source_key?.S,
    failureReason: item.failure_reason?.S,
    videos: listAttr(item.videos),
    thumbnails: listAttr(item.thumbnails),
    frameKey: item.frame_key?.S,
  };
}

function json(statusCode, body) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
    },
    body: JSON.stringify(body),
  };
}

function html() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Video Processor</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;min-height:100vh;padding:2rem}
.wrap{max-width:800px;margin:0 auto}
h1{font-size:1.5rem;margin-bottom:1.5rem;color:#f8fafc}
h2{font-size:1.125rem;margin:1.5rem 0 .75rem;color:#f8fafc}
.upload-area{border:2px dashed #334155;border-radius:12px;padding:2rem;text-align:center;cursor:pointer;transition:border-color .2s}
.upload-area:hover,.upload-area.dragover{border-color:#3b82f6}
.upload-area input{display:none}
.upload-area p{color:#94a3b8;margin-top:.5rem;font-size:.875rem}
.jobs{display:flex;flex-direction:column;gap:.5rem}
.job{background:#1e293b;border-radius:8px;padding:1rem;cursor:pointer;transition:background .15s}
.job:hover{background:#253349}
.job-header{display:flex;justify-content:space-between;align-items:center}
.job-id{font-size:.75rem;color:#64748b;font-family:monospace}
.job-name{font-size:.875rem;color:#cbd5e1}
.badge{font-size:.75rem;font-weight:600;padding:.125rem .5rem;border-radius:4px}
.badge.PENDING,.badge.VALIDATING{background:#422006;color:#facc15}
.badge.TRANSCODING,.badge.GENERATING_THUMBNAILS{background:#172554;color:#3b82f6}
.badge.COMPLETE{background:#052e16;color:#22c55e}
.badge.FAILED{background:#450a0a;color:#ef4444}
.job-time{font-size:.75rem;color:#475569;margin-top:.25rem}
.outputs{margin-top:1rem;padding-top:1rem;border-top:1px solid #334155}
.outputs-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:.75rem;margin-top:.5rem}
.output-card{background:#0f172a;border-radius:6px;overflow:hidden}
.output-card img,.output-card video{width:100%;display:block}
.output-card .label{padding:.375rem .5rem;font-size:.75rem;color:#94a3b8}
.loading{color:#64748b;font-size:.875rem}
.error{color:#ef4444;font-size:.875rem;margin-top:.25rem}
.del-btn{background:none;border:1px solid #334155;color:#94a3b8;border-radius:4px;cursor:pointer;font-size:1rem;line-height:1;padding:0 .375rem;transition:all .15s}
.del-btn:hover{border-color:#ef4444;color:#ef4444}
.empty{color:#475569;text-align:center;padding:2rem}
</style>
</head>
<body>
<div class="wrap">
  <h1>Video Processor</h1>
  <div class="upload-area" id="drop">
    <div>Drop a video file or click to select</div>
    <p>Supported: video/*</p>
    <input type="file" id="file" accept="video/*">
  </div>
  <h2>Jobs</h2>
  <div class="jobs" id="jobs"><div class="empty">Loading...</div></div>
</div>
<script>
const API = window.location.pathname.replace(/\\/ui$/, '');
const drop = document.getElementById('drop');
const fileInput = document.getElementById('file');
const jobsEl = document.getElementById('jobs');
let polling = {};

drop.addEventListener('click', () => fileInput.click());
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('dragover'); });
drop.addEventListener('dragleave', () => drop.classList.remove('dragover'));
drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('dragover'); upload(e.dataTransfer.files[0]); });
fileInput.addEventListener('change', () => { if (fileInput.files[0]) upload(fileInput.files[0]); });

async function upload(file) {
  if (!file.type.startsWith('video/')) { alert('Only video files'); return; }
  const res = await fetch(API + '/upload-url?filename=' + encodeURIComponent(file.name) + '&content_type=' + encodeURIComponent(file.type));
  const { uploadUrl, jobId } = await res.json();
  await fetch(uploadUrl, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } });
  loadJobs();
  startPolling(jobId);
}

async function loadJobs() {
  const res = await fetch(API + '/jobs');
  const jobs = await res.json();
  if (!jobs.length) { jobsEl.innerHTML = '<div class="empty">No jobs yet</div>'; return; }
  jobsEl.innerHTML = jobs.map(j => jobHtml(j)).join('');
  jobs.forEach(j => {
    if (j.status !== 'COMPLETE' && j.status !== 'FAILED') startPolling(j.jobId);
  });
}

function jobHtml(j) {
  const name = j.sourceKey ? j.sourceKey.split('/').pop() : 'unknown';
  const time = j.createdAt ? new Date(j.createdAt).toLocaleString() : '';
  return '<div class="job" id="job-'+j.jobId+'" onclick="toggleOutputs(\\'' + j.jobId + '\\')">'
    + '<div class="job-header"><div><div class="job-name">'+esc(name)+'</div><div class="job-id">'+j.jobId+'</div></div>'
    + '<div style="display:flex;align-items:center;gap:.5rem"><span class="badge '+j.status+'">'+j.status+'</span>'
    + '<button class="del-btn" onclick="event.stopPropagation();deleteJob(\\'' + j.jobId + '\\')">&times;</button></div></div>'
    + '<div class="job-time">'+esc(time)+'</div>'
    + (j.failureReason ? '<div class="error">'+esc(j.failureReason)+'</div>' : '')
    + '<div class="outputs" id="out-'+j.jobId+'" style="display:none"></div></div>';
}

async function toggleOutputs(jobId) {
  const el = document.getElementById('out-' + jobId);
  if (el.style.display !== 'none') { el.style.display = 'none'; return; }
  el.style.display = 'block';
  el.innerHTML = '<div class="loading">Loading outputs...</div>';
  const res = await fetch(API + '/job/' + jobId + '/outputs');
  if (!res.ok) { el.innerHTML = '<div class="loading">No outputs yet</div>'; return; }
  const data = await res.json();
  let h = '';
  if (data.thumbnails && data.thumbnails.length) {
    h += '<div style="font-size:.8rem;color:#94a3b8;margin-bottom:.25rem">Thumbnails</div><div class="outputs-grid">';
    data.thumbnails.forEach(t => { h += '<div class="output-card"><img src="'+t.url+'" loading="lazy"><div class="label">'+t.key.split('/').pop()+'</div></div>'; });
    h += '</div>';
  }
  if (data.videos && data.videos.length) {
    h += '<div style="font-size:.8rem;color:#94a3b8;margin:.75rem 0 .25rem">Videos</div><div class="outputs-grid">';
    data.videos.forEach(v => { h += '<div class="output-card"><video src="'+v.url+'" controls preload="none"></video><div class="label">'+v.key.split('/').pop()+'</div></div>'; });
    h += '</div>';
  }
  if (data.frame) {
    h += '<div style="font-size:.8rem;color:#94a3b8;margin:.75rem 0 .25rem">Source Frame</div><div class="outputs-grid">';
    h += '<div class="output-card"><img src="'+data.frame.url+'" loading="lazy"><div class="label">frame.jpg</div></div></div>';
  }
  if (!h) h = '<div class="loading">No outputs available</div>';
  el.innerHTML = h;
}

function startPolling(jobId) {
  if (polling[jobId]) return;
  polling[jobId] = true;
  (async function p() {
    const res = await fetch(API + '/job/' + jobId);
    const data = await res.json();
    const el = document.getElementById('job-' + jobId);
    if (el) {
      const badge = el.querySelector('.badge');
      if (badge) { badge.textContent = data.status; badge.className = 'badge ' + data.status; }
    }
    if (data.status !== 'COMPLETE' && data.status !== 'FAILED') {
      setTimeout(p, 3000);
    } else {
      delete polling[jobId];
      loadJobs();
    }
  })();
}

async function deleteJob(jobId) {
  if (!confirm('Delete this job and all its files?')) return;
  await fetch(API + '/job/' + jobId, { method: 'DELETE' });
  loadJobs();
}

function esc(s) { const d = document.createElement('div'); d.textContent = s || ''; return d.innerHTML; }

loadJobs();
</script>
</body>
</html>`;
}
