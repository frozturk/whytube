resource "aws_sqs_queue" "dlq" {
  name                      = "${var.project_name}-processing-dlq-${var.environment}"
  message_retention_seconds = 1209600
  tags                      = var.tags
}

resource "aws_sqs_queue" "processing" {
  name                       = "${var.project_name}-processing-${var.environment}"
  visibility_timeout_seconds = 300
  message_retention_seconds  = 86400

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.dlq.arn
    maxReceiveCount     = 3
  })

  tags = var.tags
}

resource "aws_sns_topic" "media_processed" {
  name = "${var.project_name}-media-processed-${var.environment}"
  tags = var.tags
}

