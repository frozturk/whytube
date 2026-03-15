variable "project_name" {
  type = string
}

variable "environment" {
  type = string
}

variable "tags" {
  type = map(string)
}

variable "region" {
  type = string
}

variable "validator_lambda_arn" {
  type = string
}

variable "thumbnail_lambda_arn" {
  type = string
}

variable "raw_bucket_name" {
  type = string
}

variable "update_status_lambda_arn" {
  type = string
}

variable "sns_topic_arn" {
  type = string
}

variable "ecs_cluster_arn" {
  type = string
}

variable "ecs_task_definition_arn" {
  type = string
}

variable "ecs_task_role_arn" {
  type = string
}

variable "ecs_task_execution_role_arn" {
  type = string
}

variable "subnet_ids" {
  type = list(string)
}

variable "security_group_ids" {
  type = list(string)
}
