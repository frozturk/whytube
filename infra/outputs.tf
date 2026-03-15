output "raw_bucket_name" {
  value = module.storage.raw_bucket_name
}

output "processed_bucket_name" {
  value = module.storage.processed_bucket_name
}

output "jobs_table_name" {
  value = module.storage.jobs_table_name
}

output "processing_queue_url" {
  value = module.queuing.processing_queue_url
}

output "sns_topic_arn" {
  value = module.queuing.sns_topic_arn
}

output "api_gateway_url" {
  value = module.compute.api_gateway_url
}

output "state_machine_arn" {
  value = module.orchestration.state_machine_arn
}

output "ecs_cluster_arn" {
  value = module.ecs.cluster_arn
}

output "ecr_repository_url" {
  value = module.ecs.ecr_repository_url
}
