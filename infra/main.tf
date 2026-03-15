locals {
  tags = {
    project     = var.project_name
    environment = var.environment
    managed_by  = "terraform"
  }
}

module "networking" {
  source = "./modules/networking"

  project_name = var.project_name
  environment  = var.environment
  tags         = local.tags
}

module "storage" {
  source = "./modules/storage"

  project_name = var.project_name
  environment  = var.environment
  tags         = local.tags
}

module "queuing" {
  source = "./modules/queuing"

  project_name = var.project_name
  environment  = var.environment
  tags         = local.tags
}

module "compute" {
  source = "./modules/compute"

  project_name         = var.project_name
  environment          = var.environment
  tags                 = local.tags
  region               = var.region
  raw_bucket_arn       = module.storage.raw_bucket_arn
  raw_bucket_name      = module.storage.raw_bucket_name
  processed_bucket_arn = module.storage.processed_bucket_arn
  processed_bucket_name = module.storage.processed_bucket_name
  jobs_table_arn       = module.storage.jobs_table_arn
  jobs_table_name      = module.storage.jobs_table_name
  processing_queue_arn = module.queuing.processing_queue_arn
  processing_queue_url = module.queuing.processing_queue_url
  sns_topic_arn        = module.queuing.sns_topic_arn
}

module "ecs" {
  source = "./modules/ecs"

  project_name          = var.project_name
  environment           = var.environment
  tags                  = local.tags
  region                = var.region
  vpc_id                = module.networking.vpc_id
  subnet_ids            = module.networking.public_subnet_ids
  security_group_ids    = module.networking.ecs_security_group_ids
  raw_bucket_arn        = module.storage.raw_bucket_arn
  raw_bucket_name       = module.storage.raw_bucket_name
  processed_bucket_arn  = module.storage.processed_bucket_arn
  processed_bucket_name = module.storage.processed_bucket_name
}

module "cdn" {
  source = "./modules/cdn"

  project_name = var.project_name
  environment  = var.environment
  tags         = local.tags
}

module "orchestration" {
  source = "./modules/orchestration"

  project_name               = var.project_name
  environment                = var.environment
  tags                       = local.tags
  region                     = var.region
  validator_lambda_arn       = module.compute.validator_lambda_arn
  thumbnail_lambda_arn       = module.compute.thumbnail_lambda_arn
  update_status_lambda_arn   = module.compute.update_status_lambda_arn
  raw_bucket_name            = module.storage.raw_bucket_name
  sns_topic_arn              = module.queuing.sns_topic_arn
  ecs_cluster_arn            = module.ecs.cluster_arn
  ecs_task_definition_arn    = module.ecs.task_definition_arn
  ecs_task_role_arn          = module.ecs.task_role_arn
  ecs_task_execution_role_arn = module.ecs.task_execution_role_arn
  subnet_ids                 = module.networking.public_subnet_ids
  security_group_ids         = module.networking.ecs_security_group_ids
}
