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

  return json(404, { error: "not found" });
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

