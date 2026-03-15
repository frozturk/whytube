const { S3Client, GetObjectCommand, PutObjectCommand } = require("@aws-sdk/client-s3");
const { DynamoDBClient, UpdateItemCommand } = require("@aws-sdk/client-dynamodb");
const { SNSClient, PublishCommand } = require("@aws-sdk/client-sns");
const { writeFile, readFile } = require("fs/promises");
const sharp = require("sharp");

const s3 = new S3Client({ region: process.env.REGION });
const dynamo = new DynamoDBClient({ region: process.env.REGION });
const sns = new SNSClient({ region: process.env.REGION });

exports.handler = async (event) => {
  let items;
  if (event.Records) {
    items = event.Records.map(r => JSON.parse(r.body));
  } else {
    items = [event];
  }

  for (const message of items) {
    const { jobId, sourceKey, bucket, contentType } = message;

    if (contentType.startsWith("video/")) {
      console.log(`Skipping video ${sourceKey} — future ECS work`);
      continue;
    }

    const tmpInput = `/tmp/${jobId}-input`;
    const tmpOutput = `/tmp/${jobId}-thumbnail.webp`;

    const obj = await s3.send(
      new GetObjectCommand({ Bucket: bucket, Key: sourceKey })
    );
    const body = await obj.Body.transformToByteArray();
    await writeFile(tmpInput, body);

    await sharp(tmpInput).resize(400, 400, { fit: "inside" }).webp().toFile(tmpOutput);

    const thumbnailKey = `${jobId}/thumbnail.webp`;
    const thumbnailData = await readFile(tmpOutput);

    await s3.send(
      new PutObjectCommand({
        Bucket: process.env.PROCESSED_BUCKET,
        Key: thumbnailKey,
        Body: thumbnailData,
        ContentType: "image/webp",
      })
    );

    await dynamo.send(
      new UpdateItemCommand({
        TableName: process.env.JOBS_TABLE,
        Key: { job_id: { S: jobId } },
        UpdateExpression: "SET #s = :s, updated_at = :u",
        ExpressionAttributeNames: { "#s": "status" },
        ExpressionAttributeValues: {
          ":s": { S: "THUMBNAIL_COMPLETE" },
          ":u": { S: new Date().toISOString() },
        },
      })
    );

    await sns.send(
      new PublishCommand({
        TopicArn: process.env.SNS_TOPIC_ARN,
        Message: JSON.stringify({
          jobId,
          sourceKey,
          outputs: ["thumbnail.webp"],
          status: "COMPLETE",
        }),
      })
    );

    console.log(`Thumbnail generated for ${jobId}`);
  }
};
