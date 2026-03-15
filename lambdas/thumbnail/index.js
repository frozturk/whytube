const { S3Client, GetObjectCommand, PutObjectCommand } = require("@aws-sdk/client-s3");
const { writeFile, readFile } = require("fs/promises");
const sharp = require("sharp");

const s3 = new S3Client({ region: process.env.REGION });

const SIZES = [
  { label: "lg", width: 640, height: 360 },
  { label: "md", width: 320, height: 180 },
  { label: "sm", width: 160, height: 90 },
];

exports.handler = async (event) => {
  const { jobId, frameKey } = event;

  const obj = await s3.send(
    new GetObjectCommand({ Bucket: process.env.PROCESSED_BUCKET, Key: frameKey })
  );
  const frameData = await obj.Body.transformToByteArray();
  const tmpInput = `/tmp/${jobId}-frame.jpg`;
  await writeFile(tmpInput, frameData);

  const outputs = [];
  for (const { label, width, height } of SIZES) {
    const tmpOutput = `/tmp/${jobId}-thumb-${label}.webp`;
    await sharp(tmpInput).resize(width, height, { fit: "inside" }).webp().toFile(tmpOutput);
    const key = `${jobId}/thumb-${label}.webp`;
    await s3.send(
      new PutObjectCommand({
        Bucket: process.env.PROCESSED_BUCKET,
        Key: key,
        Body: await readFile(tmpOutput),
        ContentType: "image/webp",
      })
    );
    outputs.push(key);
  }

  return { jobId, outputs };
};
