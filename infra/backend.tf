terraform {
  backend "s3" {
    bucket         = "awsvideo-terraform-state"
    key            = "awsvideo/terraform.tfstate"
    region         = "eu-central-1"
    dynamodb_table = "awsvideo-terraform-locks"
  }
}
