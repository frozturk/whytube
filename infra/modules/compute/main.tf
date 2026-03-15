data "archive_file" "presign" {
  type        = "zip"
  source_dir  = "${path.module}/../../../lambdas/presign"
  output_path = "${path.module}/../../../lambdas/presign.zip"
}

data "archive_file" "validator" {
  type        = "zip"
  source_dir  = "${path.module}/../../../lambdas/validator"
  output_path = "${path.module}/../../../lambdas/validator.zip"
}

data "archive_file" "thumbnail" {
  type        = "zip"
  source_dir  = "${path.module}/../../../lambdas/thumbnail"
  output_path = "${path.module}/../../../lambdas/thumbnail.zip"
}

data "archive_file" "update_status" {
  type        = "zip"
  source_dir  = "${path.module}/../../../lambdas/update-status"
  output_path = "${path.module}/../../../lambdas/update-status.zip"
}

data "archive_file" "sharp_layer" {
  type        = "zip"
  source_dir  = "${path.module}/../../../lambdas/layers/sharp"
  output_path = "${path.module}/../../../lambdas/layers/sharp.zip"
}

resource "aws_lambda_layer_version" "sharp" {
  filename            = data.archive_file.sharp_layer.output_path
  source_code_hash    = data.archive_file.sharp_layer.output_base64sha256
  layer_name          = "${var.project_name}-sharp-${var.environment}"
  compatible_runtimes = ["nodejs20.x"]
}

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "presign" {
  name               = "${var.project_name}-presign-${var.environment}"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
  tags               = var.tags
}

resource "aws_iam_role" "validator" {
  name               = "${var.project_name}-validator-${var.environment}"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
  tags               = var.tags
}

resource "aws_iam_role" "thumbnail" {
  name               = "${var.project_name}-thumbnail-${var.environment}"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
  tags               = var.tags
}

resource "aws_iam_role" "update_status" {
  name               = "${var.project_name}-update-status-${var.environment}"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
  tags               = var.tags
}

resource "aws_iam_role_policy_attachment" "presign_basic" {
  role       = aws_iam_role.presign.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy_attachment" "validator_basic" {
  role       = aws_iam_role.validator.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy_attachment" "thumbnail_basic" {
  role       = aws_iam_role.thumbnail.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy_attachment" "update_status_basic" {
  role       = aws_iam_role.update_status.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "presign" {
  name = "${var.project_name}-presign-${var.environment}"
  role = aws_iam_role.presign.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:PutObject"]
        Resource = "${var.raw_bucket_arn}/*"
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:PutItem"]
        Resource = var.jobs_table_arn
      }
    ]
  })
}

resource "aws_iam_role_policy" "validator" {
  name = "${var.project_name}-validator-${var.environment}"
  role = aws_iam_role.validator.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:HeadObject", "s3:DeleteObject"]
        Resource = "${var.raw_bucket_arn}/*"
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:UpdateItem"]
        Resource = var.jobs_table_arn
      },
      {
        Effect   = "Allow"
        Action   = ["sqs:SendMessage"]
        Resource = var.processing_queue_arn
      }
    ]
  })
}

resource "aws_iam_role_policy" "thumbnail" {
  name = "${var.project_name}-thumbnail-${var.environment}"
  role = aws_iam_role.thumbnail.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject"]
        Resource = "${var.raw_bucket_arn}/*"
      },
      {
        Effect   = "Allow"
        Action   = ["s3:PutObject"]
        Resource = "${var.processed_bucket_arn}/*"
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:UpdateItem"]
        Resource = var.jobs_table_arn
      },
      {
        Effect   = "Allow"
        Action   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
        Resource = var.processing_queue_arn
      },
      {
        Effect   = "Allow"
        Action   = ["sns:Publish"]
        Resource = var.sns_topic_arn
      }
    ]
  })
}

resource "aws_iam_role_policy" "update_status" {
  name = "${var.project_name}-update-status-${var.environment}"
  role = aws_iam_role.update_status.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["dynamodb:UpdateItem"]
        Resource = var.jobs_table_arn
      }
    ]
  })
}

locals {
  lambda_env = {
    REGION               = var.region
    JOBS_TABLE           = var.jobs_table_name
    RAW_BUCKET           = var.raw_bucket_name
    PROCESSED_BUCKET     = var.processed_bucket_name
    PROCESSING_QUEUE_URL = var.processing_queue_url
    SNS_TOPIC_ARN        = var.sns_topic_arn
  }
}

resource "aws_lambda_function" "presign" {
  function_name    = "${var.project_name}-presign-${var.environment}"
  filename         = data.archive_file.presign.output_path
  source_code_hash = data.archive_file.presign.output_base64sha256
  handler          = "index.handler"
  runtime          = "nodejs20.x"
  memory_size      = 512
  timeout          = 30
  role             = aws_iam_role.presign.arn
  tags             = var.tags

  environment {
    variables = local.lambda_env
  }
}

resource "aws_lambda_function" "validator" {
  function_name    = "${var.project_name}-validator-${var.environment}"
  filename         = data.archive_file.validator.output_path
  source_code_hash = data.archive_file.validator.output_base64sha256
  handler          = "index.handler"
  runtime          = "nodejs20.x"
  memory_size      = 512
  timeout          = 30
  role             = aws_iam_role.validator.arn
  tags             = var.tags

  environment {
    variables = local.lambda_env
  }
}

resource "aws_lambda_function" "thumbnail" {
  function_name    = "${var.project_name}-thumbnail-${var.environment}"
  filename         = data.archive_file.thumbnail.output_path
  source_code_hash = data.archive_file.thumbnail.output_base64sha256
  handler          = "index.handler"
  runtime          = "nodejs20.x"
  memory_size      = 512
  timeout          = 60
  role             = aws_iam_role.thumbnail.arn
  layers           = [aws_lambda_layer_version.sharp.arn]
  tags             = var.tags

  environment {
    variables = local.lambda_env
  }
}

resource "aws_apigatewayv2_api" "main" {
  name          = "${var.project_name}-api-${var.environment}"
  protocol_type = "HTTP"
  tags          = var.tags
}

resource "aws_apigatewayv2_integration" "presign" {
  api_id                 = aws_apigatewayv2_api.main.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.presign.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "upload_url" {
  api_id    = aws_apigatewayv2_api.main.id
  route_key = "GET /upload-url"
  target    = "integrations/${aws_apigatewayv2_integration.presign.id}"
}

resource "aws_apigatewayv2_stage" "main" {
  api_id      = aws_apigatewayv2_api.main.id
  name        = var.environment
  auto_deploy = true
  tags        = var.tags
}

resource "aws_lambda_permission" "apigw" {
  statement_id  = "AllowAPIGateway"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.presign.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.main.execution_arn}/*/*"
}

resource "aws_lambda_permission" "s3" {
  statement_id  = "AllowS3"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.validator.function_name
  principal     = "s3.amazonaws.com"
  source_arn    = var.raw_bucket_arn
}

resource "aws_s3_bucket_notification" "raw" {
  bucket = var.raw_bucket_name

  lambda_function {
    lambda_function_arn = aws_lambda_function.validator.arn
    events              = ["s3:ObjectCreated:*"]
  }

  depends_on = [aws_lambda_permission.s3]
}

resource "aws_lambda_function" "update_status" {
  function_name    = "${var.project_name}-update-status-${var.environment}"
  filename         = data.archive_file.update_status.output_path
  source_code_hash = data.archive_file.update_status.output_base64sha256
  handler          = "index.handler"
  runtime          = "nodejs20.x"
  memory_size      = 512
  timeout          = 30
  role             = aws_iam_role.update_status.arn
  tags             = var.tags

  environment {
    variables = local.lambda_env
  }
}

resource "aws_lambda_event_source_mapping" "thumbnail" {
  event_source_arn = var.processing_queue_arn
  function_name    = aws_lambda_function.thumbnail.arn
  batch_size       = 1
}
