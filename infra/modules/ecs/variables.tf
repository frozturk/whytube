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

variable "container_image" {
  type = string
}

variable "vpc_id" {
  type = string
}

variable "subnet_ids" {
  type = list(string)
}

variable "security_group_ids" {
  type = list(string)
}

variable "raw_bucket_arn" {
  type = string
}

variable "raw_bucket_name" {
  type = string
}

variable "processed_bucket_arn" {
  type = string
}

variable "processed_bucket_name" {
  type = string
}

variable "jobs_table_arn" {
  type = string
}

variable "jobs_table_name" {
  type = string
}
