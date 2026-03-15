const {
  S3Client,
  HeadObjectCommand,
  DeleteObjectCommand,
} = require("@aws-sdk/client-s3");

const s3 = new S3Client({ region: process.env.REGION });

const MAX_SIZE = 500 * 1024 * 1024;
const ALLOWED_PREFIXES = ["video/"];

exports.handler = async (event) => {
  const { bucket, sourceKey } = event;
  const jobId = sourceKey.split("/")[0];

  const head = await s3.send(
    new HeadObjectCommand({ Bucket: bucket, Key: sourceKey })
  );

  const contentType = head.ContentType || "";
  const size = head.ContentLength || 0;
  const isAllowed = ALLOWED_PREFIXES.some((p) => contentType.startsWith(p));

  if (!isAllowed || size > MAX_SIZE) {
    const reason = !isAllowed
      ? `Invalid content type: ${contentType}`
      : `File too large: ${size} bytes`;

    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: sourceKey }));
    throw new Error(reason);
  }

  return { jobId, sourceKey, bucket, contentType };
};
