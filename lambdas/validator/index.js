const {
  S3Client,
  HeadObjectCommand,
  DeleteObjectCommand,
} = require("@aws-sdk/client-s3");
const { DynamoDBClient, UpdateItemCommand } = require("@aws-sdk/client-dynamodb");
const { SQSClient, SendMessageCommand } = require("@aws-sdk/client-sqs");

const s3 = new S3Client({ region: process.env.REGION });
const dynamo = new DynamoDBClient({ region: process.env.REGION });
const sqs = new SQSClient({ region: process.env.REGION });

const MAX_SIZE = 500 * 1024 * 1024;
const ALLOWED_PREFIXES = ["image/", "video/"];

exports.handler = async (event) => {
  for (const record of event.Records) {
    const bucket = record.s3.bucket.name;
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, " "));
    const jobId = key.split("/")[0];

    await updateStatus(jobId, "VALIDATING");

    const head = await s3.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key })
    );

    const contentType = head.ContentType || "";
    const size = head.ContentLength || 0;
    const isAllowed = ALLOWED_PREFIXES.some((p) => contentType.startsWith(p));

    if (!isAllowed || size > MAX_SIZE) {
      const reason = !isAllowed
        ? `Invalid content type: ${contentType}`
        : `File too large: ${size} bytes`;

      await updateStatus(jobId, "FAILED", reason);
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      console.log(`Rejected ${key}: ${reason}`);
      continue;
    }

    await sqs.send(
      new SendMessageCommand({
        QueueUrl: process.env.PROCESSING_QUEUE_URL,
        MessageBody: JSON.stringify({
          jobId,
          sourceKey: key,
          bucket,
          contentType,
          fileSizeBytes: size,
        }),
      })
    );

    await updateStatus(jobId, "VALIDATED");
    console.log(`Validated ${key}`);
  }
};

async function updateStatus(jobId, status, reason) {
  const params = {
    TableName: process.env.JOBS_TABLE,
    Key: { job_id: { S: jobId } },
    UpdateExpression: "SET #s = :s, updated_at = :u",
    ExpressionAttributeNames: { "#s": "status" },
    ExpressionAttributeValues: {
      ":s": { S: status },
      ":u": { S: new Date().toISOString() },
    },
  };

  if (reason) {
    params.UpdateExpression += ", failure_reason = :r";
    params.ExpressionAttributeValues[":r"] = { S: reason };
  }

  await dynamo.send(new UpdateItemCommand(params));
}
