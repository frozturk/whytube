const { S3Client } = require("@aws-sdk/client-s3");
const { createPresignedPost } = require("@aws-sdk/s3-presigned-post");
const { DynamoDBClient, PutItemCommand } = require("@aws-sdk/client-dynamodb");
const { randomUUID } = require("crypto");

const s3 = new S3Client({ region: process.env.REGION });
const dynamo = new DynamoDBClient({ region: process.env.REGION });

const MAX_SIZE = 120 * 1024 * 1024;

exports.handler = async (event) => {
  const params = event.queryStringParameters || {};
  const filename = params.filename;
  const contentType = params.content_type;

  if (!filename || !contentType) {
    return {
      statusCode: 400,
      headers: corsHeaders(),
      body: JSON.stringify({ error: "filename and content_type are required" }),
    };
  }

  if (!contentType.startsWith("video/")) {
    return {
      statusCode: 400,
      headers: corsHeaders(),
      body: JSON.stringify({ error: "only video uploads are supported" }),
    };
  }

  const jobId = randomUUID();
  const sourceKey = `${jobId}/${filename}`;
  const now = new Date();
  const expiresAt = Math.floor(now.getTime() / 1000) + 7 * 24 * 60 * 60;

  const { url, fields } = await createPresignedPost(s3, {
    Bucket: process.env.RAW_BUCKET,
    Key: sourceKey,
    Conditions: [
      ["content-length-range", 0, MAX_SIZE],
      ["starts-with", "$Content-Type", "video/"],
    ],
    Fields: { "Content-Type": contentType },
    Expires: 600,
  });

  await dynamo.send(
    new PutItemCommand({
      TableName: process.env.JOBS_TABLE,
      Item: {
        job_id: { S: jobId },
        status: { S: "PENDING" },
        created_at: { S: now.toISOString() },
        source_key: { S: sourceKey },
        expires_at: { N: String(expiresAt) },
      },
    })
  );

  return {
    statusCode: 200,
    headers: corsHeaders(),
    body: JSON.stringify({ url, fields, jobId }),
  };
};

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,OPTIONS",
    "Content-Type": "application/json",
  };
}
