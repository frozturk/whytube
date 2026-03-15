output "api_gateway_url" {
  value = aws_apigatewayv2_stage.main.invoke_url
}

output "presign_function_name" {
  value = aws_lambda_function.presign.function_name
}

output "validator_function_name" {
  value = aws_lambda_function.validator.function_name
}

output "thumbnail_function_name" {
  value = aws_lambda_function.thumbnail.function_name
}

output "thumbnail_lambda_arn" {
  value = aws_lambda_function.thumbnail.arn
}

output "update_status_lambda_arn" {
  value = aws_lambda_function.update_status.arn
}

output "validator_lambda_arn" {
  value = aws_lambda_function.validator.arn
}

output "update_status_function_name" {
  value = aws_lambda_function.update_status.function_name
}
