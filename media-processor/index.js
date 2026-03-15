const { execFile } = require("child_process");
const { promisify } = require("util");
const { createWriteStream, createReadStream } = require("fs");
const { pipeline } = require("stream/promises");
const { S3Client, GetObjectCommand, PutObjectCommand } = require("@aws-sdk/client-s3");
const { DynamoDBClient, UpdateItemCommand } = require("@aws-sdk/client-dynamodb");
const { SFNClient, SendTaskSuccessCommand, SendTaskFailureCommand } = require("@aws-sdk/client-sfn");

const execFileAsync = promisify(execFile);

const RESOLUTIONS = [
  { label: "720p", width: 1280, height: 720 },
  { label: "480p", width: 854, height: 480 },
  { label: "360p", width: 640, height: 360 },
];

const {
  JOB_ID,
  SOURCE_KEY,
  SOURCE_BUCKET,
  OUTPUT_BUCKET,
  JOBS_TABLE,
  AWS_REGION,
  TASK_TOKEN,
} = process.env;

const required = { JOB_ID, SOURCE_KEY, SOURCE_BUCKET, OUTPUT_BUCKET, JOBS_TABLE, AWS_REGION, TASK_TOKEN };
for (const [k, v] of Object.entries(required)) {
  if (!v) {
    console.error(`Missing env var: ${k}`);
    process.exit(1);
  }
}

const s3 = new S3Client({ region: AWS_REGION });
const dynamo = new DynamoDBClient({ region: AWS_REGION });
const sfn = new SFNClient({ region: AWS_REGION });

async function updateStatus(status) {
  await dynamo.send(new UpdateItemCommand({
    TableName: JOBS_TABLE,
    Key: { id: { S: JOB_ID } },
    UpdateExpression: "SET #s = :s, updatedAt = :t",
    ExpressionAttributeNames: { "#s": "status" },
    ExpressionAttributeValues: {
      ":s": { S: status },
      ":t": { S: new Date().toISOString() },
    },
  }));
}

async function downloadSource() {
  const { Body } = await s3.send(new GetObjectCommand({ Bucket: SOURCE_BUCKET, Key: SOURCE_KEY }));
  await pipeline(Body, createWriteStream("/tmp/input"));
}

async function upload(key, filePath, contentType) {
  const body = createReadStream(filePath);
  await s3.send(new PutObjectCommand({ Bucket: OUTPUT_BUCKET, Key: key, Body: body, ContentType: contentType }));
}

async function transcode() {
  const outputs = [];
  for (const { label, width, height } of RESOLUTIONS) {
    const outputPath = `/tmp/output-${label}.mp4`;
    await execFileAsync("ffmpeg", [
      "-i", "/tmp/input",
      "-vf", `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
      "-c:v", "libx264",
      "-c:a", "aac",
      "-movflags", "+faststart",
      "-y", outputPath,
    ]);
    const key = `${JOB_ID}/${label}.mp4`;
    await upload(key, outputPath, "video/mp4");
    outputs.push(key);
  }
  return outputs;
}

async function extractFrame() {
  const outputPath = "/tmp/frame.jpg";
  await execFileAsync("ffmpeg", [
    "-i", "/tmp/input",
    "-ss", "1",
    "-vframes", "1",
    "-q:v", "2",
    "-y", outputPath,
  ]);
  const key = `${JOB_ID}/frame.jpg`;
  await upload(key, outputPath, "image/jpeg");
  return key;
}

async function main() {
  await updateStatus("PROCESSING");
  await downloadSource();
  const videoOutputs = await transcode();
  const frameKey = await extractFrame();

  await sfn.send(new SendTaskSuccessCommand({
    taskToken: TASK_TOKEN,
    output: JSON.stringify({ jobId: JOB_ID, outputs: videoOutputs, frameKey }),
  }));
}

main().catch(async (err) => {
  console.error(err);
  try {
    await sfn.send(new SendTaskFailureCommand({
      taskToken: TASK_TOKEN,
      error: err.name || "ProcessingError",
      cause: err.message?.slice(0, 256) || "Unknown error",
    }));
  } catch (sfnErr) {
    console.error("Failed to send task failure:", sfnErr);
  }
  process.exit(1);
});
