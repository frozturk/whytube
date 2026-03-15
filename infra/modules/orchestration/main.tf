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
        Resource = [var.thumbnail_lambda_arn, var.update_status_lambda_arn]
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

locals {
  ecs_network_config = {
    AwsvpcConfiguration = {
      Subnets        = var.subnet_ids
      SecurityGroups = var.security_group_ids
      AssignPublicIp = "ENABLED"
    }
  }

  ecs_base_overrides = {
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

  state_machine_definition = {
    StartAt = "CheckFileType"
    States = {
      CheckFileType = {
        Type = "Choice"
        Choices = [
          {
            Variable     = "$.contentType"
            StringMatches = "video/*"
            Next         = "GoToTranscode"
          }
        ]
        Default = "GoToResize"
      }

      GoToTranscode = {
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
                  { Name = "OPERATION", Value = "transcode" },
                ]
              }
            ]
          }
        }
        Retry = [
          {
            ErrorEquals    = ["States.TaskFailed"]
            IntervalSeconds = 30
            MaxAttempts    = 2
          }
        ]
        Catch = [
          {
            ErrorEquals = ["States.ALL"]
            Next        = "JobFailed"
            ResultPath  = "$.error"
          }
        ]
        Next = "GenerateThumbnail"
      }

      GoToResize = {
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
                  { Name = "OPERATION", Value = "resize" },
                ]
              }
            ]
          }
        }
        Retry = [
          {
            ErrorEquals    = ["States.TaskFailed"]
            IntervalSeconds = 30
            MaxAttempts    = 2
          }
        ]
        Catch = [
          {
            ErrorEquals = ["States.ALL"]
            Next        = "JobFailed"
            ResultPath  = "$.error"
          }
        ]
        Next = "GenerateThumbnail"
      }

      GenerateThumbnail = {
        Type     = "Task"
        Resource = "arn:aws:states:::lambda:invoke"
        Parameters = {
          FunctionName = var.thumbnail_lambda_arn
          Payload = {
            "jobId.$"       = "$.jobId"
            "sourceKey.$"   = "$.sourceKey"
            "bucket.$"      = "$.bucket"
            "contentType.$" = "$.contentType"
          }
        }
        ResultPath = "$.thumbnailResult"
        Retry = [
          {
            ErrorEquals    = ["States.TaskFailed"]
            IntervalSeconds = 30
            MaxAttempts    = 2
          }
        ]
        Catch = [
          {
            ErrorEquals = ["States.ALL"]
            Next        = "JobFailed"
            ResultPath  = "$.error"
          }
        ]
        Next = "UpdateJobStatus"
      }

      UpdateJobStatus = {
        Type     = "Task"
        Resource = "arn:aws:states:::lambda:invoke"
        Parameters = {
          FunctionName = var.update_status_lambda_arn
          Payload = {
            "jobId.$" = "$.jobId"
            status    = "COMPLETE"
          }
        }
        ResultPath = "$.updateResult"
        Next       = "NotifyComplete"
      }

      NotifyComplete = {
        Type     = "Task"
        Resource = "arn:aws:states:::sns:publish"
        Parameters = {
          TopicArn = var.sns_topic_arn
          Message = {
            "jobId.$"  = "$.jobId"
            status     = "COMPLETE"
          }
        }
        Next = "JobSucceeded"
      }

      JobSucceeded = {
        Type = "Succeed"
      }

      JobFailed = {
        Type     = "Task"
        Resource = "arn:aws:states:::lambda:invoke"
        Parameters = {
          FunctionName = var.update_status_lambda_arn
          Payload = {
            "jobId.$" = "$.jobId"
            status    = "FAILED"
            "reason.$" = "$.error.Cause"
          }
        }
        ResultPath = "$.failResult"
        Next       = "FailState"
      }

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
