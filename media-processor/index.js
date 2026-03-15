const { execFile } = require("child_process");
const { promisify } = require("util");
const { createWriteStream, createReadStream } = require("fs");
const { readFile, writeFile } = require("fs/promises");
const { pipeline } = require("stream/promises");
const { S3Client, GetObjectCommand, PutObjectCommand } = require("@aws-sdk/client-s3");
const { DynamoDBClient, UpdateItemCommand } = require("@aws-sdk/client-dynamodb");
const { SFNClient, SendTaskSuccessCommand, SendTaskFailureCommand } = require("@aws-sdk/client-sfn");
const sharp = require("sharp");

const execFileAsync = promisify(execFile);

const {
  OPERATION,
  JOB_ID,
  SOURCE_KEY,
  SOURCE_BUCKET,
  OUTPUT_BUCKET,
  JOBS_TABLE,
  AWS_REGION,
  TASK_TOKEN,
} = process.env;

const required = { OPERATION, JOB_ID, SOURCE_KEY, SOURCE_BUCKET, OUTPUT_BUCKET, JOBS_TABLE, AWS_REGION, TASK_TOKEN };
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
  const outputPath = "/tmp/output.mp4";
  await execFileAsync("ffmpeg", [
    "-i", "/tmp/input",
    "-c:v", "libx264",
    "-c:a", "aac",
    "-movflags", "+faststart",
    "-y", outputPath,
  ]);
  const key = `${JOB_ID}/transcoded.mp4`;
  await upload(key, outputPath, "video/mp4");
  return [key];
}

async function resize() {
  const input = await readFile("/tmp/input");
  const sizes = [1920, 1280, 640];
  const outputs = [];
  for (const width of sizes) {
    const outputPath = `/tmp/resized-${width}.webp`;
    await sharp(input).resize({ width, fit: "inside" }).webp().toFile(outputPath);
    const key = `${JOB_ID}/resized-${width}.webp`;
    await upload(key, outputPath, "image/webp");
    outputs.push(key);
  }
  return outputs;
}

async function main() {
  await updateStatus("PROCESSING");
  await downloadSource();

  let outputs;
  if (OPERATION === "transcode") {
    outputs = await transcode();
  } else if (OPERATION === "resize") {
    outputs = await resize();
  } else {
    throw new Error(`Unknown operation: ${OPERATION}`);
  }

  await sfn.send(new SendTaskSuccessCommand({
    taskToken: TASK_TOKEN,
    output: JSON.stringify({ jobId: JOB_ID, operation: OPERATION, outputs }),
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
