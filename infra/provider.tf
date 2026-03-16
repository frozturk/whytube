terraform {
  required_version = ">= 1.5"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.0"
    }
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      awsApplication = "arn:aws:resource-groups:eu-central-1:291334338952:group/VIDEOT/01zdj9jd1zhffdwzae25sp1whz"
    }
  }
}
