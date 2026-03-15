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
