resource "aws_cloudwatch_log_group" "sfn" {
  name              = "/states/${var.project_name}-media-workflow-${var.environment}"
  retention_in_days = 14
  tags              = var.tags
}

data "aws_iam_policy_document" "sfn_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["states.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "sfn" {
  name               = "${var.project_name}-sfn-${var.environment}"
  assume_role_policy = data.aws_iam_policy_document.sfn_assume.json
  tags               = var.tags
}

resource "aws_iam_role_policy" "sfn" {
  name = "${var.project_name}-sfn-${var.environment}"
  role = aws_iam_role.sfn.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["lambda:InvokeFunction"]
        Resource = [var.validator_lambda_arn, var.thumbnail_lambda_arn, var.update_status_lambda_arn]
      },
      {
        Effect   = "Allow"
        Action   = ["ecs:RunTask"]
        Resource = var.ecs_task_definition_arn
      },
      {
        Effect   = "Allow"
        Action   = ["iam:PassRole"]
        Resource = [var.ecs_task_execution_role_arn, var.ecs_task_role_arn]
      },
      {
        Effect   = "Allow"
        Action   = ["sns:Publish"]
        Resource = var.sns_topic_arn
      },
      {
        Effect = "Allow"
        Action = [
          "logs:CreateLogDelivery",
          "logs:GetLogDelivery",
          "logs:UpdateLogDelivery",
          "logs:DeleteLogDelivery",
          "logs:ListLogDeliveries",
          "logs:PutResourcePolicy",
          "logs:DescribeResourcePolicies",
          "logs:DescribeLogGroups"
        ]
        Resource = "*"
      }
    ]
  })
}

data "aws_iam_policy_document" "eventbridge_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "eventbridge" {
  name               = "${var.project_name}-eb-sfn-${var.environment}"
  assume_role_policy = data.aws_iam_policy_document.eventbridge_assume.json
  tags               = var.tags
}

resource "aws_iam_role_policy" "eventbridge" {
  name = "${var.project_name}-eb-sfn-${var.environment}"
  role = aws_iam_role.eventbridge.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["states:StartExecution"]
        Resource = aws_sfn_state_machine.media_workflow.arn
      }
    ]
  })
}

resource "aws_cloudwatch_event_rule" "s3_upload" {
  name = "${var.project_name}-s3-upload-${var.environment}"
  tags = var.tags

  event_pattern = jsonencode({
    source      = ["aws.s3"]
    detail-type = ["Object Created"]
    detail = {
      bucket = {
        name = [var.raw_bucket_name]
      }
    }
  })
}

resource "aws_cloudwatch_event_target" "sfn" {
  rule     = aws_cloudwatch_event_rule.s3_upload.name
  arn      = aws_sfn_state_machine.media_workflow.arn
  role_arn = aws_iam_role.eventbridge.arn

  input_transformer {
    input_paths = {
      bucket = "$.detail.bucket.name"
      key    = "$.detail.object.key"
    }
    input_template = <<-EOF
      {"bucket": <bucket>, "sourceKey": <key>}
    EOF
  }
}

locals {
  ecs_network_config = {
    AwsvpcConfiguration = {
      Subnets        = var.subnet_ids
      SecurityGroups = var.security_group_ids
      AssignPublicIp = "ENABLED"
    }
  }

  update_status_task = {
    Type     = "Task"
    Resource = "arn:aws:states:::lambda:invoke"
    Parameters = {
      FunctionName = var.update_status_lambda_arn
    }
    ResultPath = null
  }

  state_machine_definition = {
    StartAt = "SetValidating"
    States = {
      SetValidating = merge(local.update_status_task, {
        Parameters = {
          FunctionName = var.update_status_lambda_arn
          Payload = {
            "jobId.$"     = "$.sourceKey"
            status        = "VALIDATING"
            extractJobId  = true
          }
        }
        Next = "Validate"
      })

      Validate = {
        Type     = "Task"
        Resource = "arn:aws:states:::lambda:invoke"
        Parameters = {
          FunctionName = var.validator_lambda_arn
          Payload = {
            "bucket.$"    = "$.bucket"
            "sourceKey.$" = "$.sourceKey"
          }
        }
        ResultSelector = {
          "jobId.$"     = "$.Payload.jobId"
          "sourceKey.$" = "$.Payload.sourceKey"
          "bucket.$"    = "$.Payload.bucket"
        }
        Retry = [
          {
            ErrorEquals     = ["States.TaskFailed"]
            IntervalSeconds = 5
            MaxAttempts     = 1
          }
        ]
        Catch = [
          {
            ErrorEquals = ["States.ALL"]
            Next        = "JobFailed"
            ResultPath  = "$.error"
          }
        ]
        Next = "SetTranscoding"
      }

      SetTranscoding = merge(local.update_status_task, {
        Parameters = {
          FunctionName = var.update_status_lambda_arn
          Payload = {
            "jobId.$" = "$.jobId"
            status    = "TRANSCODING"
          }
        }
        Next = "Transcode"
      })

      Transcode = {
        Type     = "Task"
        Resource = "arn:aws:states:::ecs:runTask.waitForTaskToken"
        Parameters = {
          Cluster        = var.ecs_cluster_arn
          TaskDefinition = var.ecs_task_definition_arn
          LaunchType     = "FARGATE"
          NetworkConfiguration = local.ecs_network_config
          Overrides = {
            ContainerOverrides = [
              {
                Name = "media-processor"
                Environment = [
                  { Name = "TASK_TOKEN", "Value.$" = "$$.Task.Token" },
                  { Name = "JOB_ID", "Value.$" = "$.jobId" },
                  { Name = "SOURCE_KEY", "Value.$" = "$.sourceKey" },
                  { Name = "SOURCE_BUCKET", "Value.$" = "$.bucket" },
                ]
              }
            ]
          }
        }
        Retry = [
          {
            ErrorEquals     = ["States.TaskFailed"]
            IntervalSeconds = 30
            MaxAttempts     = 2
          }
        ]
        Catch = [
          {
            ErrorEquals = ["States.ALL"]
            Next        = "JobFailed"
            ResultPath  = "$.error"
          }
        ]
        ResultSelector = {
          "jobId.$"    = "$.jobId"
          "frameKey.$" = "$.frameKey"
          "outputs.$"  = "$.outputs"
        }
        ResultPath = "$.transcode"
        Next       = "SetGeneratingThumbnails"
      }

      SetGeneratingThumbnails = merge(local.update_status_task, {
        Parameters = {
          FunctionName = var.update_status_lambda_arn
          Payload = {
            "jobId.$" = "$.jobId"
            status    = "GENERATING_THUMBNAILS"
          }
        }
        Next = "GenerateThumbnails"
      })

      GenerateThumbnails = {
        Type     = "Task"
        Resource = "arn:aws:states:::lambda:invoke"
        Parameters = {
          FunctionName = var.thumbnail_lambda_arn
          Payload = {
            "jobId.$"    = "$.transcode.jobId"
            "frameKey.$" = "$.transcode.frameKey"
          }
        }
        ResultPath = "$.thumbnailResult"
        Retry = [
          {
            ErrorEquals     = ["States.TaskFailed"]
            IntervalSeconds = 10
            MaxAttempts     = 2
          }
        ]
        Catch = [
          {
            ErrorEquals = ["States.ALL"]
            Next        = "JobFailed"
            ResultPath  = "$.error"
          }
        ]
        Next = "SetComplete"
      }

      SetComplete = merge(local.update_status_task, {
        Parameters = {
          FunctionName = var.update_status_lambda_arn
          Payload = {
            "jobId.$"      = "$.jobId"
            status         = "COMPLETE"
            "outputs.$"    = "$.transcode.outputs"
            "frameKey.$"   = "$.transcode.frameKey"
            "thumbnails.$" = "$.thumbnailResult.Payload.outputs"
          }
        }
        Next = "NotifyComplete"
      })

      NotifyComplete = {
        Type     = "Task"
        Resource = "arn:aws:states:::sns:publish"
        Parameters = {
          TopicArn = var.sns_topic_arn
          Message = {
            "jobId.$" = "$.jobId"
            status    = "COMPLETE"
          }
        }
        Next = "JobSucceeded"
      }

      JobSucceeded = {
        Type = "Succeed"
      }

      JobFailed = merge(local.update_status_task, {
        Parameters = {
          FunctionName = var.update_status_lambda_arn
          Payload = {
            "jobId.$"  = "$.jobId"
            status     = "FAILED"
            "reason.$" = "$.error.Cause"
          }
        }
        Next = "FailState"
      })

      FailState = {
        Type  = "Fail"
        Cause = "Media processing failed"
      }
    }
  }
}

resource "aws_sfn_state_machine" "media_workflow" {
  name     = "${var.project_name}-media-workflow-${var.environment}"
  role_arn = aws_iam_role.sfn.arn
  type     = "STANDARD"
  tags     = var.tags

  definition = jsonencode(local.state_machine_definition)

  logging_configuration {
    log_destination        = "${aws_cloudwatch_log_group.sfn.arn}:*"
    include_execution_data = true
    level                  = "ALL"
  }
}
