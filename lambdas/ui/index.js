const { DynamoDBClient, GetItemCommand } = require("@aws-sdk/client-dynamodb");

const dynamo = new DynamoDBClient({ region: process.env.REGION });

exports.handler = async (event) => {
  const route = event.routeKey || "";

  if (route === "GET /job/{id}") {
    return handleJobStatus(event);
  }

  return {
    statusCode: 200,
    headers: { "Content-Type": "text/html" },
    body: html(),
  };
};

async function handleJobStatus(event) {
  const jobId = event.pathParameters?.id;
  if (!jobId) {
    return json(400, { error: "missing job id" });
  }

  const result = await dynamo.send(new GetItemCommand({
    TableName: process.env.JOBS_TABLE,
    Key: { job_id: { S: jobId } },
  }));

  if (!result.Item) {
    return json(404, { error: "job not found" });
  }

  const item = result.Item;
  return json(200, {
    jobId: item.job_id?.S,
    status: item.status?.S,
    createdAt: item.created_at?.S,
    updatedAt: item.updated_at?.S,
    sourceKey: item.source_key?.S,
    failureReason: item.failure_reason?.S,
  });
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
body{font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;min-height:100vh;display:flex;align-items:center;justify-content:center}
.container{max-width:480px;width:100%;padding:2rem}
h1{font-size:1.5rem;margin-bottom:1.5rem;color:#f8fafc}
.upload-area{border:2px dashed #334155;border-radius:12px;padding:2rem;text-align:center;cursor:pointer;transition:border-color .2s}
.upload-area:hover,.upload-area.dragover{border-color:#3b82f6}
.upload-area input{display:none}
.upload-area p{color:#94a3b8;margin-top:.5rem;font-size:.875rem}
.status{margin-top:1.5rem;padding:1rem;border-radius:8px;background:#1e293b;display:none}
.status.visible{display:block}
.status h3{font-size:.875rem;color:#94a3b8;margin-bottom:.5rem}
.status .state{font-size:1.125rem;font-weight:600}
.state.PENDING,.state.VALIDATING{color:#facc15}
.state.TRANSCODING,.state.GENERATING_THUMBNAILS{color:#3b82f6}
.state.COMPLETE{color:#22c55e}
.state.FAILED{color:#ef4444}
.error{color:#ef4444;margin-top:.5rem;font-size:.875rem}
.progress-bar{height:4px;background:#334155;border-radius:2px;margin-top:.75rem;overflow:hidden}
.progress-bar .fill{height:100%;background:#3b82f6;transition:width .3s;border-radius:2px}
</style>
</head>
<body>
<div class="container">
  <h1>Video Processor</h1>
  <div class="upload-area" id="drop">
    <div>Drop a video file or click to select</div>
    <p>Supported: video/*</p>
    <input type="file" id="file" accept="video/*">
  </div>
  <div class="status" id="status">
    <h3>Job <span id="jid"></span></h3>
    <div class="state" id="state"></div>
    <div class="error" id="err"></div>
    <div class="progress-bar"><div class="fill" id="bar"></div></div>
  </div>
</div>
<script>
const API = window.location.pathname.replace(/\\/ui$/, '');
const drop = document.getElementById('drop');
const fileInput = document.getElementById('file');
const statusEl = document.getElementById('status');
const stateEl = document.getElementById('state');
const jidEl = document.getElementById('jid');
const errEl = document.getElementById('err');
const bar = document.getElementById('bar');

const PROGRESS = {PENDING:10,VALIDATING:25,TRANSCODING:50,GENERATING_THUMBNAILS:75,COMPLETE:100,FAILED:100};

drop.addEventListener('click', () => fileInput.click());
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('dragover'); });
drop.addEventListener('dragleave', () => drop.classList.remove('dragover'));
drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('dragover'); upload(e.dataTransfer.files[0]); });
fileInput.addEventListener('change', () => { if (fileInput.files[0]) upload(fileInput.files[0]); });

async function upload(file) {
  if (!file.type.startsWith('video/')) { alert('Only video files'); return; }
  stateEl.textContent = 'UPLOADING';
  stateEl.className = 'state';
  errEl.textContent = '';
  bar.style.width = '5%';
  statusEl.classList.add('visible');

  const res = await fetch(API + '/upload-url?filename=' + encodeURIComponent(file.name) + '&content_type=' + encodeURIComponent(file.type));
  const { uploadUrl, jobId } = await res.json();
  jidEl.textContent = jobId;

  await fetch(uploadUrl, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } });
  poll(jobId);
}

async function poll(jobId) {
  const res = await fetch(API + '/job/' + jobId);
  const data = await res.json();
  const s = data.status || 'PENDING';
  stateEl.textContent = s;
  stateEl.className = 'state ' + s;
  bar.style.width = (PROGRESS[s] || 10) + '%';
  if (data.failureReason) errEl.textContent = data.failureReason;
  if (s !== 'COMPLETE' && s !== 'FAILED') setTimeout(() => poll(jobId), 3000);
}
</script>
</body>
</html>`;
}
