const { DynamoDBClient, UpdateItemCommand } = require("@aws-sdk/client-dynamodb");

const dynamo = new DynamoDBClient({ region: process.env.REGION });

exports.handler = async (event) => {
  const { status, reason } = event;
  const jobId = event.extractJobId ? event.jobId.split("/")[0] : event.jobId;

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

  if (event.outputs) {
    params.UpdateExpression += ", videos = :v";
    params.ExpressionAttributeValues[":v"] = { L: event.outputs.map(k => ({ S: k })) };
  }

  if (event.frameKey) {
    params.UpdateExpression += ", frame_key = :f";
    params.ExpressionAttributeValues[":f"] = { S: event.frameKey };
  }

  if (event.thumbnails) {
    params.UpdateExpression += ", thumbnails = :t";
    params.ExpressionAttributeValues[":t"] = { L: event.thumbnails.map(k => ({ S: k })) };
  }

  await dynamo.send(new UpdateItemCommand(params));

  return { jobId, status };
};
