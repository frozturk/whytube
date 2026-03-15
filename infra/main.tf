locals {
  tags = {
    project     = var.project_name
    environment = var.environment
    managed_by  = "terraform"
  }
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
