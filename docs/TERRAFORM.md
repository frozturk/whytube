# Terraform Infrastructure Training Guide — awsvideo

---

# Section 1: Terraform Fundamentals

## What Is Terraform?

Terraform is an open-source tool made by HashiCorp that lets you define infrastructure using code. Instead of clicking through the AWS console to create an S3 bucket, a DynamoDB table, or a Lambda function, you write text files that describe what you want, and Terraform creates it for you.

This idea is called **Infrastructure as Code (IaC)**. Your infrastructure lives in version-controlled files alongside your application code. You can review changes in pull requests, roll back to previous configurations, and reproduce your entire environment from scratch by running a single command.

### Declarative vs. Imperative

There are two fundamentally different approaches to automation:

**Imperative** means you write step-by-step instructions. A bash script is imperative: "Create this bucket. Then enable versioning on it. Then add encryption." If you run the script twice, you might get errors because the bucket already exists. You have to write all the conditional logic yourself: "If the bucket doesn't exist, create it. If versioning isn't enabled, enable it."

**Declarative** means you describe the desired end state. Terraform is declarative: "There should be a bucket with versioning and encryption." Terraform figures out what currently exists, compares it to what you described, and makes only the changes necessary to reach the desired state. Run it once: it creates everything. Run it again with no changes to your files: it does nothing. Change one setting: it updates only that setting.

This distinction matters enormously in practice. Declarative infrastructure is **idempotent** -- you can apply it repeatedly and always get the same result. This makes it safe, predictable, and auditable.

### Why Not Just Use the AWS Console?

The AWS console works fine for experiments. But for production systems, it creates serious problems:

- **No audit trail.** Who changed that security group last week? Why? You have no idea.
- **No reproducibility.** "It works in staging" means nothing if staging was set up by hand and nobody remembers exactly how.
- **No review process.** A misclick can expose an S3 bucket to the internet. With Terraform, that change shows up in a diff that a colleague can review before it goes live.
- **Drift.** Someone makes a "quick fix" in the console. Now your running infrastructure doesn't match what anyone thinks it should be.

Terraform eliminates all of these problems.

---

## HCL Syntax Basics

Terraform configuration files use **HCL** (HashiCorp Configuration Language). HCL files have the `.tf` extension. Every `.tf` file in a directory is loaded together -- Terraform does not care about file names or the order of blocks within files. You could put everything in one giant file or split it across fifty files; the result is identical.

### Blocks

HCL is organized into **blocks**. A block has a type, zero or more labels, and a body enclosed in braces:

```hcl
block_type "label_one" "label_two" {
  argument_name = "argument_value"
}
```

The number and meaning of labels depend on the block type. For example, a `resource` block takes two labels (the resource type and the name you give it), while a `provider` block takes one label (the provider name).

### Arguments

Inside a block, you set **arguments** using `=`:

```hcl
resource "aws_s3_bucket" "terraform_state" {
  bucket        = "${var.project_name}-terraform-state"
  force_destroy = true
}
```

Here, `bucket` and `force_destroy` are arguments. Arguments can be strings, numbers, booleans, lists, or maps.

### Nested Blocks

Some arguments are themselves blocks (without the `=` sign):

```hcl
resource "aws_s3_bucket_versioning" "terraform_state" {
  bucket = aws_s3_bucket.terraform_state.id
  versioning_configuration {
    status = "Enabled"
  }
}
```

`versioning_configuration` is a nested block. It does not use `=` because it is not a simple key-value pair -- it is a structured sub-configuration.

### String Interpolation with `${}`

You can embed expressions inside strings using `${}`:

```hcl
bucket = "${var.project_name}-terraform-state"
```

If `var.project_name` is `"awsvideo"`, the result is `"awsvideo-terraform-state"`. This is called **string interpolation**.

When the entire value is a single reference (no surrounding text), you do not need interpolation:

```hcl
bucket = aws_s3_bucket.terraform_state.id
```

This is cleaner than `"${aws_s3_bucket.terraform_state.id}"` and produces the same result. You only need `${}` when mixing references with literal text.

### Expressions

HCL supports expressions beyond simple values:

- **References:** `var.project_name`, `aws_s3_bucket.raw.id`, `local.tags`
- **Arithmetic:** `count.index + 1`
- **Conditionals:** `var.environment == "prod" ? 3 : 1`
- **Splat expressions:** `aws_subnet.public[*].id` (collects a single attribute from all instances)

---

## Core Concepts

### Providers

A **provider** is a plugin that knows how to talk to a specific cloud or service. The AWS provider knows how to call the AWS API to create S3 buckets, Lambda functions, and everything else. The `archive` provider knows how to create zip files.

You declare which providers you need and what versions:

```hcl
terraform {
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
```

The `source` tells Terraform where to download the provider (from the Terraform Registry). The `version` constrains which versions are acceptable. `~> 5.0` means "any version >= 5.0 and < 6.0" -- this is called a **pessimistic constraint** and protects you from accidentally picking up a breaking major version change.

You then configure the provider:

```hcl
provider "aws" {
  region = var.region
  default_tags {
    tags = {
      awsApplication = "arn:aws:resource-groups:eu-central-1:..."
    }
  }
}
```

This tells the AWS provider which region to operate in and which default tags to apply to every resource that supports tagging. The `default_tags` block is extremely useful -- it means you do not have to repeat common tags on every single resource.

### Resources

A **resource** is the most important block type. It declares a piece of infrastructure that Terraform should manage:

```hcl
resource "aws_s3_bucket" "terraform_state" {
  bucket        = "${var.project_name}-terraform-state"
  force_destroy = true
}
```

The first label (`aws_s3_bucket`) is the **resource type**. It tells Terraform which provider to use (`aws`) and which kind of AWS resource to create (`s3_bucket`). The second label (`terraform_state`) is the **local name** -- a handle you use to reference this resource elsewhere in your code. The combination of type and name must be unique.

After Terraform creates this resource, you can reference its attributes:

- `aws_s3_bucket.terraform_state.id` -- the bucket name
- `aws_s3_bucket.terraform_state.arn` -- the bucket's Amazon Resource Name
- `aws_s3_bucket.terraform_state.bucket_regional_domain_name` -- the DNS name

Each resource type exposes different attributes. The Terraform documentation for each resource lists all available attributes.

### Data Sources

A **data source** reads information from your cloud provider or from the local system without creating anything:

```hcl
data "aws_availability_zones" "available" {
  state = "available"
}
```

This queries AWS for all availability zones in the current region that are in the "available" state. You reference the result as `data.aws_availability_zones.available.names`, which gives you a list like `["eu-central-1a", "eu-central-1b", "eu-central-1c"]`.

Another kind of data source used heavily in the awsvideo codebase is `archive_file`:

```hcl
data "archive_file" "presign" {
  type        = "zip"
  source_dir  = "${path.module}/../../../lambdas/presign"
  output_path = "${path.module}/../../../lambdas/presign.zip"
}
```

This creates a zip file from a directory. The `archive` provider handles this entirely locally -- no AWS API calls. You can then reference `data.archive_file.presign.output_path` (the path to the zip) and `data.archive_file.presign.output_base64sha256` (a hash of the zip contents, used to detect changes).

The key difference between resources and data sources: resources are things Terraform **manages** (creates, updates, deletes). Data sources are things Terraform **reads** (queries but does not own).

### Variables

**Variables** are parameters for your Terraform configuration. They let you reuse the same code with different values:

```hcl
variable "region" {
  type    = string
  default = "eu-central-1"
}

variable "project_name" {
  type    = string
  default = "awsvideo"
}

variable "environment" {
  type    = string
  default = "dev"
}
```

Each variable has a `type` (string, number, bool, list, map, object, etc.) and optionally a `default` value. If there is no default, Terraform will prompt you for a value at plan/apply time.

You reference variables as `var.region`, `var.project_name`, etc.

Variables can be set in multiple ways, in order of precedence (highest to lowest):

1. Command-line flags: `terraform apply -var="environment=prod"`
2. Variable files: `terraform apply -var-file="prod.tfvars"`
3. Environment variables: `export TF_VAR_environment=prod`
4. Default values in the variable block
5. Interactive prompt (if no default exists)

### Outputs

**Outputs** expose values from your Terraform configuration. They serve two purposes:

1. **Display values** after `terraform apply` so you can see important information like API URLs or bucket names.
2. **Pass data between modules** (more on this below).

```hcl
output "state_bucket_name" {
  value = aws_s3_bucket.terraform_state.id
}
```

After applying, Terraform prints: `state_bucket_name = "awsvideo-terraform-state"`.

### Locals

**Locals** are computed values that you define once and reference multiple times. They are like variables, but they are not externally settable -- they are internal to your configuration:

```hcl
locals {
  tags = {
    project     = var.project_name
    environment = var.environment
    managed_by  = "terraform"
  }
}
```

Reference them as `local.tags`. Locals are useful for reducing repetition and building complex values from simpler parts. In the awsvideo codebase, the `compute` module defines a `lambda_env` local that bundles all the environment variables every Lambda function needs:

```hcl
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
```

Every Lambda function then uses `local.lambda_env` instead of repeating those six key-value pairs.

### Modules

A **module** is a directory of `.tf` files that you invoke from another configuration. Modules are the primary mechanism for organizing and reusing Terraform code.

Every Terraform configuration is technically a module -- the one you run `terraform apply` in is called the **root module**. When your root module calls other modules, those are **child modules**.

```hcl
module "storage" {
  source = "./modules/storage"

  project_name = var.project_name
  environment  = var.environment
  tags         = local.tags
}
```

The `source` argument tells Terraform where the module's code lives. `"./modules/storage"` means "the `storage` subdirectory inside the `modules` directory relative to this file."

Arguments passed to a module correspond to `variable` blocks in that module's code. The module's `output` blocks expose values back to the caller:

```hcl
raw_bucket_arn = module.storage.raw_bucket_arn
```

Modules create **boundaries**. The storage module does not know about the compute module. The compute module does not know about the ECS module. They communicate only through explicitly declared variables and outputs. This makes each module independently understandable and testable.

---

## State

### What Is State?

Terraform maintains a **state file** (`terraform.tfstate`) that maps your configuration to real-world resources. When you write `resource "aws_s3_bucket" "raw" { ... }` and apply it, Terraform creates the bucket and records its real AWS ID, ARN, and all other attributes in the state file.

The state file is a JSON document. It contains the full configuration of every resource Terraform manages, including sensitive values. You should never edit it by hand.

### Why State Matters

State serves three critical purposes:

1. **Mapping.** Terraform needs to know that `aws_s3_bucket.raw` in your code corresponds to the real bucket `awsvideo-raw-dev` in AWS. Without state, Terraform would have no way to know which real resources correspond to which configuration blocks.

2. **Change detection.** When you modify your code and run `terraform plan`, Terraform reads the state, queries AWS for the current state of each resource, compares both to your desired configuration, and calculates the minimum set of changes needed. Without state, it could not compute a diff.

3. **Dependency tracking.** State records the dependency graph. If resource A depends on resource B, Terraform knows it must create B before A and delete A before B.

### Local vs. Remote State

By default, Terraform stores state in a local file. This works for personal experiments but fails for teams:

- **Concurrency.** If two engineers run `terraform apply` simultaneously, they corrupt the state.
- **Sharing.** The state file lives on one person's laptop. Nobody else can run Terraform.
- **Loss.** If the laptop dies, the state is gone. Terraform no longer knows what it manages.

**Remote state** solves all three problems by storing the state file in a shared, durable location. The awsvideo codebase uses S3 for storage and DynamoDB for locking:

```hcl
terraform {
  backend "s3" {
    bucket         = "awsvideo-terraform-state"
    key            = "awsvideo/terraform.tfstate"
    region         = "eu-central-1"
    dynamodb_table = "awsvideo-terraform-locks"
  }
}
```

- **S3** stores the state file durably with versioning (you can recover previous versions).
- **DynamoDB** provides **state locking**. When one engineer runs `terraform apply`, Terraform writes a lock record to DynamoDB. If another engineer tries to apply simultaneously, Terraform sees the lock and refuses to proceed, preventing corruption.

### The Bootstrap Problem

There is a chicken-and-egg issue here: the S3 bucket and DynamoDB table that store Terraform state must themselves be created by something. They cannot be created by the Terraform configuration that uses them as a backend, because that configuration cannot initialize without them already existing. This is exactly what the `infra_bootstrap/` directory solves, and it is covered in detail in Section 3.

---

## Lifecycle: init, plan, apply, destroy

Terraform has four primary commands that form its workflow.

### `terraform init`

This is always the first command you run in a new or freshly cloned Terraform directory. It does three things:

1. **Downloads providers.** Terraform reads your `required_providers` block and downloads the specified provider plugins from the Terraform Registry. These are stored in a `.terraform/` directory.
2. **Downloads modules.** If your configuration references remote modules (from the registry, git, etc.), `init` downloads them. Local module references (like `source = "./modules/storage"`) do not require downloading.
3. **Initializes the backend.** Terraform connects to the configured backend (S3, in our case) and either creates or retrieves the state file.

You need to re-run `init` whenever you add a new provider, change the backend configuration, or add a new module source.

### `terraform plan`

Plan reads your configuration, reads the current state, queries AWS for the actual state of each resource, and produces a **diff** showing what Terraform would do if you applied:

```
+ aws_s3_bucket.raw                      (will be created)
~ aws_lambda_function.presign            (will be updated in-place)
- aws_sqs_queue.old_queue                (will be destroyed)
```

`+` means create. `~` means modify. `-` means destroy. Plan is a **dry run** -- it changes nothing. You should always review the plan before applying.

Plan catches many errors before they become real: typos in resource names, invalid argument values, circular dependencies, and more.

### `terraform apply`

Apply executes the plan. By default, it first shows you the plan and asks for confirmation. Once confirmed, Terraform makes API calls to AWS to create, update, or delete resources. After each resource is successfully created or modified, Terraform updates the state file.

Terraform creates resources in parallel where possible, respecting the dependency graph. If resource A depends on resource B, B is created first. If A and C are independent, they may be created simultaneously.

If apply fails partway through (say, AWS throttles you or a resource configuration is invalid), the state reflects what was actually created. You can fix the issue and run apply again -- Terraform picks up where it left off.

### `terraform destroy`

Destroy deletes every resource in the state file. It shows a plan of everything it will delete and asks for confirmation. Destroy respects the dependency graph in reverse: if A depends on B, A is deleted before B.

You almost never run `destroy` in production. It is useful for tearing down development environments.

---

## Dependency Graph

Terraform builds a **directed acyclic graph (DAG)** of all resources and determines the correct order of operations. There are two kinds of dependencies.

### Implicit Dependencies

When one resource references another's attribute, Terraform automatically creates a dependency:

```hcl
resource "aws_s3_bucket" "raw" {
  bucket = "${var.project_name}-raw-${var.environment}"
}

resource "aws_s3_bucket_versioning" "raw" {
  bucket = aws_s3_bucket.raw.id
}
```

Because `aws_s3_bucket_versioning.raw` references `aws_s3_bucket.raw.id`, Terraform knows the bucket must exist before versioning can be configured. This is an implicit dependency -- you did not have to declare it explicitly.

### Explicit Dependencies (depends_on)

Sometimes there is a dependency that Terraform cannot detect from references alone. In those cases, you use `depends_on`:

```hcl
resource "aws_iam_role_policy" "task" {
  role = aws_iam_role.task.id
  ...
}

resource "aws_ecs_task_definition" "media_processor" {
  task_role_arn = aws_iam_role.task.arn
  depends_on    = [aws_iam_role_policy.task]
}
```

Without `depends_on`, Terraform might create the task definition before the policy is attached to the role, causing permission errors at runtime. The task definition references the role ARN (implicit dependency on the role), but it does not reference the policy at all -- hence the need for an explicit dependency.

In the awsvideo codebase, implicit dependencies handle nearly everything. The module system also creates implicit dependencies: when `module.orchestration` receives `module.compute.validator_lambda_arn` as an input, Terraform knows the compute module must complete before the orchestration module can begin.

---

## Meta-Arguments

### count

The `count` meta-argument creates multiple instances of a resource:

```hcl
resource "aws_subnet" "public" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index)
  availability_zone = data.aws_availability_zones.available.names[count.index]
}
```

This creates two subnets. `count.index` is `0` for the first and `1` for the second. You reference specific instances as `aws_subnet.public[0]` and `aws_subnet.public[1]`, or use the splat expression `aws_subnet.public[*].id` to get a list of all IDs.

`count` is simple but has a drawback: if you remove an item from the middle of the list, all subsequent items shift down and Terraform destroys and recreates them. For resources identified by a stable key rather than an index, `for_each` is better.

### for_each

The `for_each` meta-argument creates one instance per item in a map or set:

```hcl
resource "aws_iam_role_policy_attachment" "policies" {
  for_each   = toset(["arn:aws:iam::aws:policy/ReadOnlyAccess", "arn:aws:iam::aws:policy/CloudWatchLogsFullAccess"])
  role       = aws_iam_role.example.name
  policy_arn = each.value
}
```

With `for_each`, each instance is identified by its key (the string value), not an index. Removing one item from the set destroys only that specific instance without affecting others.

The awsvideo codebase primarily uses `count` (for the two public subnets and their route table associations), but `for_each` is the more robust choice for most situations.

---

## Functions

Terraform provides built-in functions for data transformation. You cannot define your own functions. Here are the ones used throughout the awsvideo codebase:

### `jsonencode()`

Converts an HCL value (map, list, string, etc.) into a JSON string. This is used extensively for IAM policies and the Step Functions state machine definition:

```hcl
policy = jsonencode({
  Version = "2012-10-17"
  Statement = [
    {
      Effect   = "Allow"
      Action   = ["s3:PutObject"]
      Resource = "${var.raw_bucket_arn}/*"
    }
  ]
})
```

Without `jsonencode`, you would have to write the JSON as a raw string, losing all the benefits of HCL syntax (variable interpolation, multi-line readability, etc.).

> **HCL Syntax: jsonencode()**
> `jsonencode()` takes a native HCL data structure and produces a JSON string. This is essential because many AWS APIs (IAM policies, Step Functions definitions, ECS container definitions, SQS redrive policies) expect JSON strings. Writing these as HCL maps and converting them with `jsonencode()` lets you use Terraform variables and references inside what would otherwise be static JSON.

### `merge()`

Combines two or more maps. Later maps override earlier ones for duplicate keys:

```hcl
tags = merge(var.tags, { Name = "${var.project_name}-${var.environment}" })
```

This takes the base tags map and adds a `Name` key. In the networking module, `merge` is used to add resource-specific `Name` tags on top of the project-wide tags.

### `cidrsubnet()`

Calculates a subnet CIDR block from a larger CIDR block:

```hcl
cidr_block = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index)
```

If the VPC CIDR is `10.0.0.0/16`, then:
- `cidrsubnet("10.0.0.0/16", 8, 0)` = `10.0.0.0/24`
- `cidrsubnet("10.0.0.0/16", 8, 1)` = `10.0.1.0/24`

The second argument (`8`) is the number of additional bits to add to the prefix length (16 + 8 = 24). The third argument is the subnet number. This is far more reliable than hardcoding CIDR blocks.

### `toset()`

Converts a list to a set, which is required when using `for_each` with a list of strings.

---

## The `path.module` Reference

`path.module` evaluates to the filesystem path of the module where it is used. This is critical when a module needs to reference files relative to itself:

```hcl
data "archive_file" "presign" {
  type        = "zip"
  source_dir  = "${path.module}/../../../lambdas/presign"
  output_path = "${path.module}/../../../lambdas/presign.zip"
}
```

The compute module lives at `infra/modules/compute/`. The Lambda source code lives at `lambdas/presign/`. The path `${path.module}/../../../lambdas/presign` navigates from `infra/modules/compute/` up three directories to the repository root, then into `lambdas/presign/`.

Without `path.module`, Terraform would resolve paths relative to the root module (where you run `terraform apply`), which would break if you ever move the module or call it from a different location.

> **Terraform Concept: path.module**
> `path.module` is one of several path references Terraform provides. `path.root` refers to the root module's directory. `path.cwd` refers to the current working directory (where you ran the command). `path.module` is almost always what you want when referencing files within a module, because it stays correct regardless of where the module is called from.

---

## String Interpolation and Template Syntax

### Basic Interpolation

Embed any expression inside a string with `${}`:

```hcl
name = "${var.project_name}-presign-${var.environment}"
```

If `project_name = "awsvideo"` and `environment = "dev"`, the result is `"awsvideo-presign-dev"`. This naming convention is used consistently throughout the awsvideo codebase to make every resource identifiable by project and environment.

### Attribute References in Interpolation

You can reference resource attributes inside interpolation:

```hcl
Resource = "${var.raw_bucket_arn}/*"
```

This appends `/*` to the bucket ARN, creating a wildcard that grants permission to all objects within the bucket.

### Heredoc Syntax

For multi-line strings, Terraform supports heredocs:

```hcl
input_template = <<-EOF
  {"bucket": <bucket>, "sourceKey": <key>}
EOF
```

`<<-EOF` starts a heredoc that strips leading whitespace (the `-` enables stripping). Everything between `<<-EOF` and the closing `EOF` is the string content. This is used in the orchestration module for the EventBridge input transformer template.

### When Not to Use Interpolation

If the entire value is a single expression, do not wrap it in `${}`:

```hcl
bucket = aws_s3_bucket.terraform_state.id
```

Not:

```hcl
bucket = "${aws_s3_bucket.terraform_state.id}"
```

Both work, but the bare reference is cleaner. Terraform's linter (`terraform fmt`) will not fix this for you, but it is a widely followed convention.

---

---

# Section 2: Architecture Overview

## System Diagram

```
                          awsvideo Architecture
 ============================================================================

  [Browser / Frontend]
         |
         | HTTPS (GET /upload-url)
         v
  +------------------+
  | CloudFront CDN   |-----> [S3: frontend bucket] (static React app)
  +------------------+
         |
         v
  +------------------+
  | API Gateway HTTP |
  +------------------+
    |              |
    | /upload-url  | /jobs, /job/{id}, /job/{id}/outputs, DELETE /job/{id}
    v              v
  +----------+  +----------+
  | Lambda:  |  | Lambda:  |
  | presign  |  | ui       |
  +----------+  +----------+
    |  |            |
    |  |            v
    |  |      +----------------+
    |  +----->| DynamoDB: jobs |<---+
    |         +----------------+    |
    v                               |
  +-------------------+             |
  | S3: raw bucket    |             |
  +-------------------+             |
         |                          |
         | S3 Event (Object Created)|
         v                          |
  +-------------------+             |
  | EventBridge Rule  |             |
  +-------------------+             |
         |                          |
         v                          |
  +-----------------------------------+
  | Step Functions: media-workflow     |
  |                                    |
  |  1. SetValidating -----> Lambda: update-status ----+
  |  2. Validate ----------> Lambda: validator         |
  |  3. SetTranscoding ----> Lambda: update-status     |
  |  4. Transcode ---------> ECS Fargate Task          |
  |     (media-processor container from ECR)           |
  |  5. SetGeneratingThumbnails -> Lambda: update-status|
  |  6. GenerateThumbnails -> Lambda: thumbnail        |
  |     (uses Sharp layer)                             |
  |  7. SetComplete -------> Lambda: update-status ----+
  |  8. NotifyComplete ----> SNS Topic                 |
  |  9. JobSucceeded                                   |
  |                                                    |
  |  On failure:                                       |
  |  - JobFailed ----------> Lambda: update-status     |
  |  - FailState                                       |
  +-----------------------------------+
         |                      |
         v                      v
  +-------------------+  +------------------+
  | S3: processed     |  | SNS: media-      |
  | bucket            |  | processed topic  |
  +-------------------+  +------------------+

  Supporting Infrastructure:
  +-------------------+  +-------------------+  +-------------------+
  | VPC + 2 public    |  | SQS: processing   |  | SQS: processing   |
  | subnets + IGW     |  | queue             |  | DLQ               |
  +-------------------+  +-------------------+  +-------------------+
  | Security Group:   |  | ECR Repository    |  | CloudWatch Logs   |
  | HTTPS egress only |  | (container images)|  | (ECS + SFN logs)  |
  +-------------------+  +-------------------+  +-------------------+
```

## Data Flow

Here is the complete path a video takes from upload to completion:

### Step 1: Upload Request

A user visits the frontend application, which is a React single-page app hosted in an S3 bucket and served through CloudFront. The user selects a video file. The frontend sends an HTTP GET request to `/upload-url` via API Gateway.

### Step 2: Presigned URL Generation

API Gateway routes the request to the **presign Lambda**. This function generates a presigned S3 PUT URL for the raw bucket, creates a record in the DynamoDB jobs table with an initial status, and returns the presigned URL and job ID to the frontend.

### Step 3: Direct Upload to S3

The frontend uses the presigned URL to upload the video file directly to the **raw S3 bucket**. The upload goes straight from the browser to S3 -- it does not pass through the Lambda or API Gateway, which keeps costs low and eliminates the 10MB API Gateway payload limit.

### Step 4: EventBridge Trigger

The raw bucket has EventBridge notifications enabled (`eventbridge = true` on the `aws_s3_bucket_notification` resource). When the upload completes, S3 emits an "Object Created" event to EventBridge. An EventBridge rule matches this event and starts the Step Functions state machine, passing the bucket name and object key as input.

### Step 5: Validation

The state machine first calls the **update-status Lambda** to set the job status to "VALIDATING" in DynamoDB. Then it invokes the **validator Lambda**, which checks the uploaded file (correct format, acceptable size, valid video headers). If validation fails, the state machine catches the error and transitions to the failure path.

### Step 6: Transcoding

The status is updated to "TRANSCODING". The state machine launches an **ECS Fargate task** running the media-processor container (pulled from ECR). This task uses the `.waitForTaskToken` integration pattern: Step Functions passes a task token to the container via environment variables. The container reads the source video from the raw bucket, transcodes it into multiple formats/resolutions, writes the outputs to the processed bucket, and calls `SendTaskSuccess` with the results (output keys and a frame key for thumbnailing). This step has retry logic (2 retries with 30-second intervals) for transient failures.

### Step 7: Thumbnail Generation

The status is updated to "GENERATING_THUMBNAILS". The **thumbnail Lambda** receives the frame key (a specific video frame extracted during transcoding) and generates thumbnail images at various sizes using the Sharp image processing library (loaded as a Lambda layer). Thumbnails are written to the processed bucket.

### Step 8: Completion

The status is updated to "COMPLETE" along with the output file keys and thumbnail keys. The state machine publishes a notification to the **SNS topic** with the job ID and completion status, then reaches the "Succeed" terminal state.

### Step 9: Failure Path

If any step fails and is not recovered by retries, the state machine transitions to `JobFailed`, which updates the DynamoDB status to "FAILED" with the error reason, then reaches the "Fail" terminal state.

### Step 10: User Retrieves Results

The user (or frontend) polls the API (`GET /job/{id}`) via the **ui Lambda**, which reads the job record from DynamoDB. Once the status is "COMPLETE", the frontend can request `GET /job/{id}/outputs` to get presigned URLs for the transcoded videos and thumbnails.

---

## Module Dependency Graph

```
                    Root Module (infra/main.tf)
                    |
    +---------------+---------------+------------------+
    |               |               |                  |
    v               v               v                  v
 networking      storage         queuing              cdn
    |               |               |                  |
    |               +-------+-------+                  |
    |                       |                          |
    v                       v                          |
   ecs                   compute                       |
    |                       |                          |
    +------------+----------+                          |
                 |                                     |
                 v                                     |
            orchestration                              |
                                                       |
  (cdn is independent -- no dependencies on other modules)
```

The dependency relationships, determined by which module outputs feed into which module inputs:

- **networking** has no dependencies on other modules. It creates the VPC, subnets, internet gateway, route tables, and security group.

- **storage** has no dependencies on other modules. It creates the raw bucket, processed bucket, and DynamoDB jobs table.

- **queuing** has no dependencies on other modules. It creates the SQS processing queue, dead-letter queue, and SNS topic.

- **cdn** has no dependencies on other modules. It creates the frontend S3 bucket, CloudFront distribution, and bucket policy.

- **compute** depends on **storage** (for bucket ARNs/names and DynamoDB table ARN/name) and **queuing** (for SQS queue ARN/URL and SNS topic ARN). It creates all Lambda functions, IAM roles, API Gateway, and the S3 event notification.

- **ecs** depends on **networking** (for VPC ID, subnet IDs, and security group IDs) and **storage** (for bucket ARNs/names). It creates the ECS cluster, task definition, ECR repository, and IAM roles for ECS.

- **orchestration** depends on **compute** (for Lambda ARNs), **storage** (for the raw bucket name), **queuing** (for the SNS topic ARN), **ecs** (for cluster ARN, task definition ARN, and IAM role ARNs), and **networking** (for subnet IDs and security group IDs). It creates the Step Functions state machine, EventBridge rule, and all associated IAM roles.

Orchestration is the most heavily connected module because it is the glue that wires Lambda functions, ECS tasks, and notifications together into a coherent workflow.

## How the Root main.tf Wires Modules Together

The root `infra/main.tf` is the orchestrator of the entire infrastructure. It does three things:

1. **Defines shared locals.** The `local.tags` map contains project name, environment, and a `managed_by = "terraform"` marker. Every module receives this map, ensuring consistent tagging across all resources.

2. **Instantiates modules.** Each `module` block specifies a `source` (the local path to the module's directory) and passes input variables. Modules that need no cross-module data (networking, storage, queuing, cdn) receive only the common variables (project_name, environment, tags). Modules that need cross-module data receive additional inputs.

3. **Threads outputs between modules.** This is where the architecture comes to life. The root module reads outputs from one module and passes them as inputs to another. For example:

   - `module.storage.raw_bucket_arn` is read from the storage module's output and passed as `raw_bucket_arn` to the compute module's input variable.
   - `module.compute.validator_lambda_arn` is read from the compute module's output and passed to the orchestration module.
   - `module.networking.public_subnet_ids` is passed to both the ecs and orchestration modules.

This pattern means modules never reference each other directly. The storage module does not know the compute module exists. The root module is the only place where the full system topology is visible. If you want to understand how the pieces connect, `infra/main.tf` is the single file to read.

The root `infra/outputs.tf` then re-exports selected values from the child modules, making them available to external tooling (CI/CD scripts, the frontend deployment pipeline, etc.).

---

---

# Section 3: Bootstrap Infrastructure (infra_bootstrap/)

> **Terraform Concept Spotlight: Remote State and the Bootstrap Chicken-and-Egg Problem**
>
> Terraform state must be stored somewhere durable and shared for team-based workflows. The standard approach on AWS is to store state in an S3 bucket with DynamoDB-based locking. But here is the paradox: those resources (the S3 bucket and DynamoDB table) are themselves infrastructure. If you want to manage all infrastructure with Terraform, who creates the state backend?
>
> You cannot put the backend configuration in the same Terraform project that uses it. The `terraform init` command needs to connect to the backend before it can do anything, so the backend must already exist.
>
> The solution is a **bootstrap project**: a small, separate Terraform configuration that creates only the state backend resources and uses **local state**. You run it once, it creates the S3 bucket and DynamoDB table, and then your main project can configure `backend "s3"` pointing to those resources.
>
> The bootstrap project's own state file is local (stored on disk). This is acceptable because: (1) the bootstrap is run very rarely (typically once, ever), (2) it manages only two resources, and (3) losing the state is recoverable by importing the existing resources.
>
> This two-stage pattern is universal in Terraform-on-AWS projects. You will see it everywhere.

The bootstrap infrastructure lives in `infra_bootstrap/` and consists of four files: `provider.tf`, `variables.tf`, `main.tf`, and `outputs.tf`. Below is a detailed breakdown of every object in these files.

---

## provider.tf

### `terraform` settings block

**File:** infra_bootstrap/provider.tf

#### What Is This?

The `terraform` block is a special configuration block that controls Terraform's own behavior rather than any cloud resource. It specifies which version of Terraform itself is required and which provider plugins the configuration needs.

This block is not a resource -- it does not create anything in AWS. It is a set of constraints that Terraform checks before doing any work.

#### Options Used

- `required_version = ">= 1.5"` -- Terraform will refuse to run if its own version is below 1.5. This prevents someone with an old Terraform binary from accidentally applying a configuration that uses features only available in newer versions. Version 1.5 introduced the `import` block and several HCL improvements.

- `source = "hashicorp/aws"` -- Specifies that the AWS provider should be downloaded from HashiCorp's namespace on the Terraform Registry. The full address is `registry.terraform.io/hashicorp/aws`. You could also use third-party providers by specifying a different namespace.

- `version = "~> 5.0"` -- The pessimistic version constraint. `~> 5.0` means "at least 5.0 but less than 6.0." This allows automatic patch and minor updates (5.1, 5.37, etc.) while preventing a major version bump that might include breaking changes.

#### Options Not Used (and What They Do)

- `required_version = "= 1.5.0"` (exact pin) -- Would lock to a specific Terraform version. Useful in CI/CD pipelines where you want absolute reproducibility, but it means every developer must use exactly that version.

- `version = ">= 5.0, < 5.50"` (bounded range) -- Would allow finer control over the upper bound. Useful if a specific minor version introduced a breaking change in a provider.

- `cloud` block -- Would configure Terraform Cloud as the backend and execution environment. An alternative to self-managed S3 state that provides a UI, policy enforcement, and remote execution.

- `experiments` -- Would enable experimental Terraform language features. Not recommended for production.

#### What If This Object Is Missing?

If the `terraform` block is omitted entirely, Terraform runs with no version constraints. Any Terraform version and any provider version would be accepted. This is dangerous because a newer provider version might change resource behavior, or an older Terraform version might not support syntax you are using.

---

### `provider "aws"`

**File:** infra_bootstrap/provider.tf

#### What Is This?

The provider block configures the AWS provider -- the plugin that translates Terraform resource declarations into AWS API calls. It tells the provider which AWS region to target and sets default behaviors that apply to all resources.

The provider does not create any AWS resources itself. It is the connection layer between Terraform and AWS.

> **AWS Concept: Regions**
> AWS operates data centers in geographically distinct **regions** (e.g., eu-central-1 is Frankfurt, us-east-1 is Northern Virginia). Every resource you create lives in a specific region. The provider's `region` setting determines where resources are created. If you need resources in multiple regions, you configure multiple providers with aliases.

#### Options Used

- `region = var.region` -- Sets the AWS region for all API calls. Defaults to `"eu-central-1"` (Frankfurt) based on the variable definition. This means every resource created by this configuration -- the S3 bucket, the DynamoDB table -- lives in Frankfurt.

- `default_tags` -- Applies the specified tags to every resource that supports tagging. The `awsApplication` tag associates all resources with an AWS Resource Groups application, which allows viewing and managing all project resources together in the AWS console. By setting this at the provider level, you guarantee it is applied consistently without repeating it on every resource block.

#### Options Not Used (and What They Do)

- `profile` -- Would specify a named AWS CLI profile (from `~/.aws/credentials`). Without it, the provider uses the default credential chain: environment variables, shared credentials file, EC2 instance profile, or ECS task role.

- `access_key` / `secret_key` -- Would hardcode credentials directly in the configuration. This is almost always a bad idea because credentials end up in version control. Use environment variables or IAM roles instead.

- `assume_role` -- Would have the provider assume a different IAM role before making API calls. Useful in cross-account setups where your Terraform runner has a base role in account A but needs to manage resources in account B.

- `allowed_account_ids` -- Would restrict the provider to specific AWS account IDs, preventing accidental deployment to the wrong account. A safety net worth considering for production configurations.

- `endpoints` -- Would override the URLs for specific AWS services. Used when targeting LocalStack or other AWS-compatible services for testing.

#### Why Doesn't AWS Do This Automatically?

AWS has no concept of a "default region" at the API level. Every API call must target a specific regional endpoint. The Terraform provider needs to know which endpoint to use. Similarly, AWS does not automatically tag resources -- tagging is opt-in, and without tooling like `default_tags`, it requires discipline to apply consistently.

#### What If This Object Is Missing?

Terraform will not be able to communicate with AWS. Every resource in the configuration will fail with a "provider not configured" error. Even if the `required_providers` block lists `aws`, you must still configure the provider with at minimum a region.

#### Alternative Approaches

- **Environment variables.** Instead of `region = var.region`, you could omit the region and set `AWS_DEFAULT_REGION=eu-central-1` in your environment. The provider reads it automatically. This is common in CI/CD pipelines but makes the configuration less self-documenting.

- **Multiple providers with aliases.** If you needed resources in multiple regions, you could define `provider "aws" { alias = "us_east_1"; region = "us-east-1" }` and reference it on specific resources with `provider = aws.us_east_1`.

---

## variables.tf

### `variable "region"`

**File:** infra_bootstrap/variables.tf

#### What Is This?

A Terraform input variable that controls which AWS region the bootstrap infrastructure is created in. Variables are the primary mechanism for parameterizing Terraform configurations -- they let you write code once and apply it with different settings.

This specific variable defaults to `"eu-central-1"` (Frankfurt), which is where the awsvideo project runs.

> **Terraform Concept: Variables**
> Variables in Terraform are not like variables in a programming language. They are **input parameters** -- think of them as function arguments. They are declared in the configuration, assigned values from the outside (command line, files, environment), and referenced inside the configuration as `var.name`. They are read-only within the configuration -- you cannot reassign them.

#### Options Used

- `type = string` -- Restricts the variable to string values. Terraform will reject a number or boolean. Type constraints catch errors early: if someone passes `region = 123`, Terraform fails with a clear error message instead of sending `"123"` to AWS and getting a confusing API error.

- `default = "eu-central-1"` -- Provides a default value. If no one explicitly sets this variable, it silently uses Frankfurt. This makes the configuration usable without any external input, which is convenient for a bootstrap that is typically run once.

#### Options Not Used (and What They Do)

- `description` -- A human-readable description of what the variable is for. Shows up in `terraform plan` output and in generated documentation. Omitting it is fine for small projects but becomes problematic as the team grows.

- `validation` -- A block containing custom validation rules. For example, you could validate that the region matches the pattern `[a-z]{2}-[a-z]+-[0-9]` to catch typos early.

- `sensitive = true` -- Would suppress the variable's value in plan output and logs. Useful for passwords and API keys, not relevant for a region name.

- `nullable = false` -- Would prevent the variable from being set to `null`. By default, variables with defaults are nullable, meaning someone could explicitly pass `region = null` and override the default with nothing.

#### What If This Object Is Missing?

The `provider "aws"` block references `var.region`. If the variable does not exist, Terraform fails with "variable not declared." You could hardcode the region directly in the provider block, but that reduces flexibility and is considered poor practice.

#### Alternative Approaches

Using an environment variable (`AWS_DEFAULT_REGION`) instead of a Terraform variable would eliminate this declaration entirely, but the region choice would be invisible in the Terraform code.

---

### `variable "project_name"`

**File:** infra_bootstrap/variables.tf

#### What Is This?

A Terraform input variable that defines the project's name prefix. It is used in string interpolation to name every resource the bootstrap creates. This ensures resource names are globally unique and clearly identifiable.

S3 bucket names are globally unique across all AWS accounts worldwide. By prefixing with the project name, you reduce the chance of name collisions and make it immediately obvious which project a bucket belongs to when browsing the AWS console.

#### Options Used

- `type = string` -- The project name must be a string.

- `default = "awsvideo"` -- The default project name. This value appears in every resource name the bootstrap creates: `awsvideo-terraform-state`, `awsvideo-terraform-locks`.

#### Options Not Used (and What They Do)

- `validation` -- Could enforce naming rules (e.g., lowercase only, no spaces, maximum length). S3 bucket names have strict rules: 3-63 characters, lowercase letters, numbers, hyphens, and periods only. A validation block could catch violations before Terraform even talks to AWS.

- `description` -- Would document the variable's purpose.

#### What If This Object Is Missing?

Every resource that uses `var.project_name` in its name (the S3 bucket, the DynamoDB table) would fail with "variable not declared." Without a project name prefix, you would need to invent unique names some other way.

#### Alternative Approaches

Some teams use a `locals` block to compute the prefix from multiple variables (e.g., `"${var.org}-${var.project}-${var.environment}"`). The awsvideo bootstrap keeps it simple with a single project name, which is sufficient when you have one environment for the state backend.

---

## main.tf

### `resource "aws_s3_bucket" "terraform_state"`

**File:** infra_bootstrap/main.tf

#### What Is This?

An Amazon S3 bucket that stores Terraform's state file. S3 (Simple Storage Service) is AWS's object storage service -- it stores files (called "objects") in containers (called "buckets"). Each bucket has a globally unique name.

In the context of Terraform, this bucket holds the `terraform.tfstate` file for the main awsvideo infrastructure project. Every time someone runs `terraform apply` on the main project, Terraform reads the state from this bucket, calculates changes, applies them, and writes the updated state back to this bucket.

This is one of the two resources that solve the remote state problem. The S3 bucket provides **durable, shared storage** for the state file.

> **Terraform Concept: State**
> Terraform keeps a record of every resource it manages in a JSON file called the state file. This file maps your Terraform code to real AWS resources. Without it, Terraform has no idea what it previously created and would try to create everything from scratch (and fail, because the resources already exist). The state file is Terraform's memory. Losing it means losing Terraform's ability to manage your infrastructure.

#### Options Used

- `bucket = "${var.project_name}-terraform-state"` -- Sets the bucket name to `"awsvideo-terraform-state"`. S3 bucket names must be globally unique across all AWS accounts. The string interpolation `${var.project_name}` inserts the variable value, producing a predictable, project-specific name. This exact name is referenced in the main project's `backend "s3"` block.

- `force_destroy = true` -- Allows Terraform to delete this bucket even if it contains objects. By default, S3 buckets cannot be deleted unless they are empty. With `force_destroy = true`, `terraform destroy` will empty and delete the bucket in one step. This is appropriate for a development project where you might want to tear everything down. In a production environment, you would set this to `false` to prevent accidental state loss.

#### Options Not Used (and What They Do)

- `object_lock_configuration` -- Would enable S3 Object Lock, which prevents objects from being deleted or overwritten for a specified retention period. This is useful for compliance (e.g., financial regulations requiring immutable records). For a state bucket, it could prevent accidental state deletion, but it also makes it harder to manage state (e.g., you cannot manually delete a corrupted state file).

- `logging` -- Would enable access logging, recording every request made to the bucket. Useful for auditing who accessed the state file and when. In a security-sensitive environment, you would enable this.

- `lifecycle { prevent_destroy = true }` -- A Terraform meta-argument (not an S3feature) that prevents `terraform destroy` from deleting this resource. Adding this would make it impossible to accidentally destroy the state bucket via Terraform. You could still delete it through the AWS console, but you could not do it through `terraform destroy`. This is a strong safety net for production.

- `tags` -- The bootstrap does not apply custom tags to this bucket (beyond the provider's `default_tags`). The main infrastructure project applies detailed tags, but the bootstrap is kept minimal.

#### Why Doesn't AWS Do This Automatically?

S3 is a general-purpose storage service. AWS has no idea you intend to use this bucket for Terraform state. It does not apply versioning, encryption, or access restrictions by default because different use cases have different requirements. A bucket for hosting a public website needs very different settings than a bucket for storing Terraform state. AWS provides the primitives; you configure them for your use case.

#### What If This Object Is Missing?

Without this bucket, the main Terraform project cannot initialize. When you run `terraform init` on the main project, it tries to connect to the `awsvideo-terraform-state` bucket. If the bucket does not exist, init fails with: "Error configuring S3 Backend: S3 bucket does not exist." You are completely blocked -- you cannot plan, apply, or do anything until the state backend exists.

#### Alternative Approaches

- **Terraform Cloud / HCP Terraform.** HashiCorp's managed service handles state storage, locking, and access control out of the box. No S3 bucket needed. Trade-off: vendor lock-in and cost.

- **Other backends.** Terraform supports many backends: Azure Blob Storage, Google Cloud Storage, PostgreSQL, Consul, HTTP. S3 + DynamoDB is the standard choice on AWS.

- **Local state.** For small personal projects, you can skip remote state entirely and keep the state file on disk. This does not work for teams.

---

### `resource "aws_s3_bucket_versioning" "terraform_state"`

**File:** infra_bootstrap/main.tf

#### What Is This?

This resource enables **versioning** on the Terraform state bucket. S3 versioning keeps every previous version of every object in the bucket. When Terraform writes an updated state file, S3 does not overwrite the previous version -- it keeps both. You can list and restore any historical version.

For a Terraform state bucket, versioning is a critical safety net. If a `terraform apply` goes wrong and corrupts the state, you can restore the previous version from S3's version history and recover. Without versioning, a corrupted state write permanently overwrites the good state.

> **AWS Concept: S3 Versioning**
> When versioning is enabled on an S3 bucket, every `PUT` operation creates a new version of the object rather than replacing it. Each version has a unique **version ID**. `DELETE` operations do not actually remove the object -- they add a "delete marker" that hides it. The actual data remains and can be recovered by removing the delete marker or requesting a specific version ID. Versioning cannot be disabled once enabled -- it can only be suspended (new objects are unversioned, but existing versions are retained).

#### Options Used

- `bucket = aws_s3_bucket.terraform_state.id` -- Links this versioning configuration to the state bucket. This is an **implicit dependency**: Terraform knows the bucket must exist before versioning can be configured.

- `versioning_configuration { status = "Enabled" }` -- Turns on versioning. The nested block structure is required by the AWS provider -- you cannot set this as a simple argument.

#### Options Not Used (and What They Do)

- `status = "Suspended"` -- Would suspend versioning. New objects would not be versioned, but existing versioned objects would be retained. Useful if you enable versioning temporarily and want to stop accruing storage costs from old versions.

- `mfa_delete` -- Would require MFA authentication to delete object versions or change the versioning state. This is the strongest protection against accidental or malicious state deletion. Trade-off: operational complexity (someone needs to provide MFA credentials for certain operations).

#### Why Doesn't AWS Do This Automatically?

Versioning increases storage costs because every version of every object is retained. AWS does not enable it by default because many use cases (temporary file storage, log buckets with lifecycle policies) do not benefit from versioning and would incur unnecessary costs.

#### What If This Object Is Missing?

The state bucket would still work, but you lose the safety net. If Terraform writes a corrupted state file, the previous good state is gone forever. Your options at that point are: manually reconstruct the state by importing every resource (tedious and error-prone), or delete all resources and start over.

#### Alternative Approaches

- **S3 Object Lock** provides even stronger immutability guarantees (versions cannot be deleted even by the bucket owner for a retention period), but it is more complex to manage.
- **Cross-region replication** would copy state versions to another region, protecting against region-level failures.

---

### `resource "aws_s3_bucket_server_side_encryption_configuration" "terraform_state"`

**File:** infra_bootstrap/main.tf

#### What Is This?

This resource configures **server-side encryption** (SSE) on the state bucket. Every object written to this bucket is automatically encrypted at rest using AES-256 encryption. This means the data on AWS's physical disks is encrypted and cannot be read without the decryption key.

Terraform state files contain sensitive information: resource ARNs, IP addresses, database connection strings, and sometimes passwords or API keys (if you are not careful). Encrypting the state file at rest ensures that even if someone gains physical access to the storage hardware, they cannot read the data.

> **AWS Concept: Server-Side Encryption**
> S3 supports three types of server-side encryption:
> - **SSE-S3 (AES256):** AWS manages the encryption keys entirely. Zero configuration, zero cost. The simplest option.
> - **SSE-KMS:** Uses AWS Key Management Service. You can use the AWS-managed key (aws/s3) or a customer-managed key (CMK). CMKs give you control over key rotation, access policies, and audit trails via CloudTrail. Cost: $1/month per key plus per-request charges.
> - **SSE-C:** You provide the encryption key with every request. AWS does not store your key. Maximum control, maximum operational burden.

#### Options Used

- `bucket = aws_s3_bucket.terraform_state.id` -- Links this configuration to the state bucket.

- `rule { apply_server_side_encryption_by_default { sse_algorithm = "AES256" } }` -- Enables SSE-S3, the simplest encryption option. Every new object is encrypted with AES-256 using AWS-managed keys. You do not need to do anything special when reading or writing -- encryption and decryption happen transparently.

#### Options Not Used (and What They Do)

- `sse_algorithm = "aws:kms"` -- Would use SSE-KMS instead of SSE-S3. Advantages: audit trail in CloudTrail for every key use, ability to revoke access by disabling the key, cross-account key sharing. For a Terraform state bucket, KMS might be appropriate in regulated environments.

- `kms_master_key_id` -- Would specify a specific KMS key ARN. Without it, SSE-KMS uses the default `aws/s3` managed key. A custom key gives you more granular control over who can decrypt the state.

- `bucket_key_enabled = true` -- Reduces KMS API costs by using a bucket-level key instead of a per-object key. Only relevant when using SSE-KMS.

#### Why Doesn't AWS Do This Automatically?

As of January 2023, AWS actually does enable SSE-S3 by default on all new S3 buckets. However, Terraform's AWS provider still allows and tracks this setting explicitly. Declaring it in Terraform ensures the encryption is managed as code and cannot be accidentally disabled. It also makes the intent explicit to anyone reading the configuration.

#### What If This Object Is Missing?

On new buckets (created after January 2023), objects are still encrypted by default with SSE-S3 thanks to AWS's default behavior. However, without the explicit Terraform resource, this default could theoretically be changed (by someone modifying bucket settings in the console), and Terraform would not detect or correct the drift. Explicit configuration makes Terraform the authoritative source of truth.

#### Alternative Approaches

- **SSE-KMS with a customer-managed key** provides stronger security controls and audit capabilities at higher operational complexity and cost.
- **Client-side encryption** (encrypting the state file before it reaches S3) would provide encryption even in transit and at rest, but Terraform does not natively support this for its state file.

---

### `resource "aws_s3_bucket_public_access_block" "terraform_state"`

**File:** infra_bootstrap/main.tf

#### What Is This?

This resource blocks all forms of public access to the state bucket. S3 buckets can be made public through several mechanisms: Access Control Lists (ACLs), bucket policies, and access point policies. This resource disables all of them, creating a comprehensive shield against accidental public exposure.

Terraform state files are extremely sensitive. They contain your entire infrastructure layout, resource IDs, and potentially secrets. Public access to the state file would be a severe security incident. This resource ensures the bucket cannot be made public through any mechanism, even if someone later adds an overly permissive bucket policy.

> **AWS Concept: S3 Public Access**
> S3 has a long history of data breaches caused by misconfigured buckets. AWS introduced the Public Access Block feature specifically to prevent these incidents. It operates at the bucket level (and optionally at the account level) as a hard override: even if a bucket policy says "allow public access," the public access block rejects it. Think of it as a circuit breaker that overrides fine-grained access controls.

#### Options Used

- `bucket = aws_s3_bucket.terraform_state.id` -- Links this block to the state bucket.

- `block_public_acls = true` -- Rejects any PUT request that includes a public ACL. If someone tries to upload an object with a `public-read` ACL, the request is denied.

- `block_public_policy = true` -- Rejects any bucket policy that grants public access. If someone tries to attach a policy with `"Principal": "*"`, the policy update is denied.

- `ignore_public_acls = true` -- Even if public ACLs already exist on objects (from before this block was enabled), S3 ignores them. Objects with `public-read` ACLs are treated as private.

- `restrict_public_buckets = true` -- Restricts access to the bucket to only AWS services and authorized users. Even if a policy grants public access, only requests from AWS service principals and authorized IAM principals are allowed.

All four settings together form a complete lockdown. Each one covers a different vector of public access, and together they are defense-in-depth.

#### Options Not Used (and What They Do)

There are no additional options for this resource. The four boolean settings are the complete set. However, you could also set a **public access block at the AWS account level** (using `aws_s3_account_public_access_block`), which would apply to all buckets in the account. The account-level block is a stronger default but might conflict with buckets that legitimately need public access (like static website hosting).

#### Why Doesn't AWS Do This Automatically?

As of April 2023, AWS enables the public access block by default on all new buckets. However, like encryption, explicitly declaring it in Terraform ensures it is tracked as code and cannot be silently disabled. If someone disables the public access block in the console, `terraform plan` will detect the drift and propose re-enabling it.

#### What If This Object Is Missing?

The state bucket could potentially be made public. While new buckets have public access blocked by default (as of 2023), without Terraform tracking this setting, there is no guardrail against someone changing it. A single misconfigured bucket policy could expose your entire infrastructure's state file to the internet.

#### Alternative Approaches

- **Account-level public access block** (`aws_s3_account_public_access_block`) applies to all buckets and is harder to accidentally disable on a per-bucket basis.
- **AWS Organizations SCP** (Service Control Policy) can deny `s3:PutBucketPolicy` and `s3:PutBucketAcl` actions that would grant public access, providing an even higher-level guardrail.

---

### `resource "aws_dynamodb_table" "terraform_locks"`

**File:** infra_bootstrap/main.tf

#### What Is This?

A DynamoDB table that provides **state locking** for Terraform. DynamoDB is AWS's fully managed NoSQL database service. This table has a single purpose: it stores lock records that prevent concurrent Terraform operations.

When someone runs `terraform apply`, Terraform writes a record to this table with information about who is running and when. If someone else tries to run `terraform apply` simultaneously, Terraform sees the existing lock record and refuses to proceed, displaying: "Error acquiring the state lock." This prevents two people from modifying state at the same time, which could corrupt it.

When the first `terraform apply` completes, the lock record is deleted, allowing the next person to proceed.

> **AWS Concept: DynamoDB**
> DynamoDB is a serverless key-value and document database. You do not provision servers, manage patches, or worry about scaling -- AWS handles all of that. You define a table with a primary key, and DynamoDB handles everything else. It provides single-digit-millisecond response times at any scale. For Terraform locking, DynamoDB is ideal because lock operations need to be fast, reliable, and strongly consistent.

> **Terraform Concept: State Locking**
> State locking prevents concurrent modifications. Imagine two engineers both run `terraform apply` at the same time. Engineer A reads the state, calculates changes, and starts creating resources. Engineer B reads the same state (before A has written updates), calculates its own changes (based on now-stale state), and starts creating resources. The result is a corrupted state file where some resources exist twice and others are missing. State locking makes this scenario impossible: the second engineer's apply fails immediately with a lock error.

#### Options Used

- `name = "${var.project_name}-terraform-locks"` -- Names the table `"awsvideo-terraform-locks"`. This exact name is referenced in the main project's `backend "s3"` configuration.

- `billing_mode = "PAY_PER_REQUEST"` -- DynamoDB supports two billing modes. **PAY_PER_REQUEST** (on-demand) charges per read/write operation with no upfront capacity planning. **PROVISIONED** requires you to specify read/write capacity units in advance and charges for that capacity whether you use it or not. On-demand is perfect for the lock table because Terraform operations are infrequent and unpredictable -- you might go days without a single write, then do five applies in an hour. On-demand costs essentially nothing at this scale (the free tier covers 25 read/write capacity units).

- `hash_key = "LockID"` -- The primary key of the table. Terraform's S3 backend requires a table with a partition key named `LockID` of type `String`. This is a hard requirement -- using a different key name or type will cause lock operations to fail.

- `attribute { name = "LockID"; type = "S" }` -- Defines the `LockID` attribute as a String (`"S"`). DynamoDB requires you to declare the type of any attribute used as a key. `"S"` = String, `"N"` = Number, `"B"` = Binary.

#### Options Not Used (and What They Do)

- `ttl` -- Would enable Time-To-Live, automatically deleting items after a specified timestamp. Not useful for lock records because Terraform creates and deletes them as needed. If a lock is stuck (e.g., the operator's machine crashed), you manually remove it with `terraform force-unlock`, not TTL.

- `range_key` (sort key) -- Would add a second component to the primary key, enabling richer query patterns. The lock table only needs to look up locks by ID, so a single partition key is sufficient.

- `point_in_time_recovery` -- Would enable continuous backups of the table, allowing you to restore to any point in the last 35 days. Overkill for a lock table that typically has zero or one records.

- `server_side_encryption { enabled = true; kms_key_arn = "..." }` -- Would encrypt the table with a customer-managed KMS key. DynamoDB encrypts all data at rest by default using an AWS-owned key. CMK encryption provides audit capabilities but adds cost and complexity.

- `global_secondary_index` / `local_secondary_index` -- Would create additional query indexes. Not needed for a single-key lookup pattern.

- `deletion_protection_enabled = true` -- Would prevent the table from being deleted via API calls (including Terraform). A strong safety net for production state lock tables.

- `replica` -- Would create a global table with replicas in other regions for disaster recovery. Significant overkill for a lock table.

#### Why Doesn't AWS Do This Automatically?

DynamoDB is a general-purpose database service. AWS has no idea you are using this table for Terraform state locking. The table's schema (the `LockID` key) is a convention established by Terraform's S3 backend, not by AWS.

Additionally, the relationship between the S3 state bucket and the DynamoDB lock table exists entirely in Terraform's configuration -- AWS does not know they are connected.

#### What If This Object Is Missing?

The main Terraform project can still store state in S3, but it cannot lock state. If `dynamodb_table` is specified in the backend configuration and the table does not exist, `terraform init` fails with an error about the table not being found. If you remove `dynamodb_table` from the backend configuration to work around the missing table, you lose locking entirely and risk state corruption from concurrent operations.

#### Alternative Approaches

- **Terraform Cloud / HCP Terraform** handles locking internally without a separate DynamoDB table.
- **S3 native locking.** As of 2024, the S3 backend supports a `use_lockfile` option that uses S3 conditional writes for locking instead of DynamoDB. This eliminates the need for the DynamoDB table entirely but requires a newer Terraform version.
- **Consul backend** uses Consul's key-value store for both state storage and locking.

---

## outputs.tf

### `output "state_bucket_name"`

**File:** infra_bootstrap/outputs.tf

#### What Is This?

A Terraform output that exposes the state bucket's name after `terraform apply` completes. Outputs serve as the "return values" of a Terraform configuration.

When you run the bootstrap, Terraform creates the S3 bucket and then prints:

```
state_bucket_name = "awsvideo-terraform-state"
```

This value is what you put in the main project's `backend "s3" { bucket = "awsvideo-terraform-state" }` configuration. The output makes it easy to copy the exact value without guessing or looking it up in the AWS console.

> **Terraform Concept: Outputs**
> Outputs are declared with the `output` block and expose values from a Terraform configuration. They appear in the terminal after `terraform apply`, can be queried with `terraform output`, and are accessible to parent modules when the configuration is used as a child module. In the bootstrap context, outputs are purely informational -- they tell the operator what was created so they can configure the main project.

#### Options Used

- `value = aws_s3_bucket.terraform_state.id` -- The `.id` attribute of an `aws_s3_bucket` resource returns the bucket name (not an ARN or internal ID). This is the value needed for the backend configuration.

#### Options Not Used (and What They Do)

- `description` -- Would provide a human-readable explanation of the output. Helpful in large configurations or published modules.

- `sensitive = true` -- Would suppress the value in `terraform apply` output. The bucket name is not sensitive (it must be known to configure the backend), so this is not needed.

- `precondition` -- Would validate that the output meets certain criteria before Terraform considers the apply successful. For example, you could assert that the bucket name matches an expected pattern.

#### What If This Object Is Missing?

Nothing breaks. The S3 bucket is still created. You just would not see the bucket name in the terminal output after applying. You would need to check the AWS console or run `terraform state show aws_s3_bucket.terraform_state` to find the name.

#### Alternative Approaches

You could skip outputs entirely and hardcode the bucket name in the main project's backend configuration (since it is derived from a predictable formula: `${project_name}-terraform-state`). Outputs make the workflow more explicit and less error-prone.

---

### `output "lock_table_name"`

**File:** infra_bootstrap/outputs.tf

#### What Is This?

A Terraform output that exposes the DynamoDB lock table's name after `terraform apply` completes. Like the bucket name output, this value is needed to configure the main project's backend:

```
lock_table_name = "awsvideo-terraform-locks"
```

This becomes the `dynamodb_table` value in `backend "s3" { dynamodb_table = "awsvideo-terraform-locks" }`.

#### Options Used

- `value = aws_dynamodb_table.terraform_locks.name` -- The `.name` attribute of a DynamoDB table resource returns the table name.

#### Options Not Used (and What They Do)

- `description` -- Would provide a human-readable explanation.

- `sensitive = true` -- Not needed; the table name is not sensitive.

#### What If This Object Is Missing?

Same as the bucket name output: nothing breaks, but the operator has to look up the table name manually. Given that the bootstrap produces only two resources and two outputs, omitting the outputs would be a minor inconvenience.

#### Alternative Approaches

Same as above -- the name is predictable from the project_name variable, so you could hardcode it. But outputs are the standard practice and cost nothing.
---


---

# Section 4: Root Configuration (`infra/`)

The root configuration is where everything comes together. It is the entry point that Terraform reads when you run `terraform plan` or `terraform apply`. Rather than defining AWS resources directly, this root configuration declares **what versions of Terraform and providers are required**, **where state is stored**, **what variables the deployment accepts**, and **which modules to compose**. Think of it as the table of contents for your entire infrastructure.

The root `infra/` directory contains five files, each with a distinct responsibility:

| File | Purpose |
|------|---------|
| `provider.tf` | Declares Terraform version constraints, required providers, and provider configuration |
| `backend.tf` | Tells Terraform where to store its state file |
| `variables.tf` | Defines input variables that parameterize the entire deployment |
| `main.tf` | Composes all modules together and wires their inputs/outputs |
| `outputs.tf` | Exposes key values from the deployed infrastructure |

> **Terraform Concept: File Organization**
> Terraform does not care what you name your `.tf` files. When you run `terraform plan`, Terraform reads every `.tf` file in the current directory and merges them into a single configuration. The convention of splitting into `provider.tf`, `variables.tf`, `main.tf`, and `outputs.tf` is purely for human readability. You could put everything in one file called `pizza.tf` and Terraform would behave identically. The community convention exists because it makes it trivially easy for any engineer to navigate an unfamiliar Terraform project: "Where are the variables? `variables.tf`. Where is the state backend? `backend.tf`."

> **Terraform Concept: The Root Module**
> Every Terraform configuration has exactly one root module. The root module is the set of `.tf` files in the directory where you run `terraform apply`. Child modules (referenced via `module` blocks) are called from the root module. The root module is special: it is the only place where you configure backends, and it is the only module whose variables can be set via `-var` flags, `.tfvars` files, or environment variables. Child modules receive their variable values exclusively through the `module` block arguments in the calling module.

---

## `provider.tf` — Provider and Version Configuration

This file contains two blocks: a `terraform` block for version constraints and a `provider` block for AWS configuration.

---

### `terraform` (required_version and required_providers)
**File:** infra/provider.tf

#### What Is This?

The `terraform` block is a special configuration block that controls Terraform's own behavior rather than creating any infrastructure. It contains two key settings: `required_version` pins the minimum Terraform CLI version, and `required_providers` declares which provider plugins are needed along with their version constraints.

In the awsvideo project, this block ensures that anyone running this configuration uses Terraform 1.5 or newer and pulls the AWS provider from HashiCorp's registry at a version compatible with the 5.x line, plus the archive provider at a version compatible with 2.x.

This block demonstrates two Terraform concepts: **version constraint syntax** and **provider source addresses**.

#### Options Used

- **required_version = ">= 1.5"** — Enforces that the Terraform CLI binary must be version 1.5.0 or higher. The `>=` operator means "this version or any higher version." This was chosen because Terraform 1.5 introduced the `import` block and `check` block, and the project wants to ensure engineers have access to modern features. If someone with Terraform 1.3 tries to run `terraform plan`, they will see an immediate error before anything else happens.

- **source = "hashicorp/aws"** — This is the provider's source address in the Terraform Registry. The format is `namespace/type`. `hashicorp/aws` means the AWS provider published by HashiCorp in the public Terraform Registry at `registry.terraform.io`. Before Terraform 0.13, providers did not have source addresses and were resolved by name alone. The explicit source address prevents ambiguity if multiple registries or namespaces publish providers with the same short name.

- **version = "~> 5.0"** — The `~>` operator is called the **pessimistic constraint operator** (also called the "tilde-arrow" or "squiggly arrow"). `~> 5.0` means "any version >= 5.0 and < 6.0." It allows patch and minor version updates (5.1, 5.22, 5.80) but blocks major version updates (6.0). This is critical because major provider versions can contain breaking changes to resource schemas, argument names, or default behaviors. By pinning to the 5.x line, the project gets bug fixes and new resource support without risking breaking changes.

- **source = "hashicorp/archive"** — The archive provider is used to create zip files from source code, typically for Lambda deployment packages. It does not interact with AWS at all; it runs entirely locally.

- **version = "~> 2.0"** — Same pessimistic constraint for the archive provider. Any 2.x version is acceptable.

#### Options Not Used (and What They Do)

- **required_version with `= 1.5.0`** (exact pinning) — Would require the exact version 1.5.0. This is rarely used because it prevents engineers from using newer patch releases that contain bug fixes. You would want exact pinning only in extremely regulated environments where every tool version must be audited.

- **required_version with `~> 1.5`** — Would allow 1.5.x through 1.x.x but block 2.0. The project uses `>=` instead, which is more permissive and allows even major version jumps. This is a pragmatic choice: Terraform major versions have historically been backward-compatible, so blocking them is usually unnecessary.

- **cloud block** — Terraform can use Terraform Cloud or Terraform Enterprise as a backend and execution environment. The `cloud` block inside `terraform {}` configures this. The awsvideo project uses an S3 backend instead (see `backend.tf`), so no `cloud` block is needed.

- **experiments** — Terraform occasionally ships experimental features behind feature flags. The `experiments` list inside the `terraform` block enables them. Since no experimental features are used, this is omitted.

#### Why Doesn't AWS Do This Automatically?

This block has nothing to do with AWS. It is entirely a Terraform concern. Terraform is a third-party tool that manages AWS resources via the AWS API, and it needs to know which version of its own CLI and which provider plugins to use. AWS has no awareness of Terraform, its providers, or version constraints. The Terraform CLI binary and provider plugins are separate software artifacts that must be version-managed independently of any cloud provider.

#### What If This Object Is Missing?

If the `terraform` block is entirely missing, Terraform will still work, but with no guardrails. Any version of the CLI could be used, and providers would be resolved using legacy behavior (pre-0.13 implicit providers). In practice, omitting `required_providers` in a modern Terraform project means `terraform init` might fail or pull an unexpected provider version. Omitting `required_version` means an engineer running Terraform 0.12 (which has drastically different syntax) could attempt to apply the configuration and get confusing, misleading errors.

#### Alternative Approaches

- **`.terraform-version` file** — Tools like `tfenv` and `tenv` read a `.terraform-version` file to auto-switch CLI versions. This is complementary to `required_version`, not a replacement; the file controls which version is installed, while `required_version` provides a hard constraint at plan time.
- **Lock file (`terraform.lock.hcl`)** — Generated by `terraform init`, this file records the exact provider versions and hashes that were used. The lock file provides reproducibility, while `required_providers` provides acceptable ranges. Both work together.

---

### `provider "aws"`
**File:** infra/provider.tf

#### What Is This?

A `provider` block configures a specific provider plugin. The AWS provider is the bridge between Terraform's declarative HCL and the AWS API. Every `resource "aws_*"` block in the entire configuration ultimately uses this provider to make API calls to AWS.

In the awsvideo project, this provider block does two things: it sets the AWS region and applies default tags to every resource created through this provider.

> **AWS Concept: Regions**
> AWS operates data centers grouped into regions around the world. Each region (like `eu-central-1`, which is Frankfurt, Germany) is a completely independent deployment of AWS services. When you create an S3 bucket in `eu-central-1`, it does not exist in `us-east-1`. The region in the provider block determines where all resources will be created unless a resource explicitly overrides it. Choosing a region close to your users reduces latency. The awsvideo project uses `eu-central-1`, indicating the primary user base is in Europe.

#### Options Used

- **region = var.region** — Sets the AWS region for all API calls. Instead of hardcoding a region string, it references a variable, which means the region could theoretically be changed via a `.tfvars` file or `-var` flag without modifying any code. The default value of `var.region` is `eu-central-1` (defined in `variables.tf`), so in normal operation, all resources are created in Frankfurt.

- **default_tags** — This block applies a set of tags to every taggable AWS resource created by this provider. Tags are key-value metadata pairs attached to AWS resources. The `default_tags` feature (introduced in AWS provider v3.38) eliminates the need to add the same tags to every individual resource block. Any tags specified in a resource's own `tags` argument are merged with these default tags, with resource-level tags taking precedence.

- **awsApplication = "arn:aws:resource-groups:..."** — This tag links every resource to an AWS Resource Groups application. AWS Resource Groups allows you to view and manage resources that belong to the same application in the AWS console. The ARN value is a reference to a specific application group in the awsvideo AWS account. By tagging every resource with this ARN, you can navigate to the AWS console's "myApplications" view and see all awsvideo resources in one place, regardless of which AWS service they belong to.

#### Options Not Used (and What They Do)

- **profile** — Specifies a named profile from `~/.aws/credentials`. Useful when engineers have multiple AWS accounts. The awsvideo project omits this, relying on the default credential chain (environment variables, default profile, IAM role, or SSO token). This is the correct approach for CI/CD pipelines where credentials come from environment variables or instance roles.

- **assume_role** — Allows Terraform to assume an IAM role in another AWS account before making API calls. This is essential for cross-account deployments (e.g., deploying to production from a CI account). Not needed here because all resources are in a single account.

- **allowed_account_ids** — A safety net that causes Terraform to abort if the authenticated AWS account ID does not match the specified list. Prevents accidentally deploying infrastructure to the wrong AWS account. This is an excellent practice for production configurations and its omission here suggests the project is still in a development phase.

- **endpoints** — Overrides the default API endpoints for each AWS service. Used primarily for testing with LocalStack or other AWS API mocks, or in AWS GovCloud/China regions that have different endpoint URLs.

- **max_retries** — Controls how many times the provider retries failed API calls. The default is 25. You would lower this in testing to fail fast, or raise it in environments with aggressive API rate limiting.

- **ignore_tags** — Tells the provider to ignore certain tags that might be applied by external systems (like AWS Config auto-remediation or organizational tag policies). Without this, Terraform might try to remove tags it did not create, leading to perpetual diffs in `terraform plan`.

#### Why Doesn't AWS Do This Automatically?

AWS requires you to explicitly choose a region because there is no global default. Resources in different regions are isolated for data sovereignty, latency, and disaster recovery reasons. AWS does not auto-tag resources because tags are a customer-defined organizational scheme; AWS has no way to know what application or environment a resource belongs to. The shared responsibility model places resource organization and tagging squarely on the customer.

#### What If This Object Is Missing?

Without a `provider "aws"` block, Terraform will use the AWS provider with all defaults. The region would need to come from the `AWS_DEFAULT_REGION` environment variable or the `~/.aws/config` file. The `default_tags` would not be applied, so every resource would need its own tags, and the AWS Resource Groups integration would be lost. Operations would likely still succeed, but resources would be untagged and potentially created in an unexpected region.

#### Alternative Approaches

- **Multiple provider blocks with aliases** — For multi-region deployments, you can define `provider "aws" { alias = "us_east" region = "us-east-1" }` and then reference `provider = aws.us_east` in specific resources. The awsvideo project is single-region, so no aliases are needed.
- **Environment variables instead of provider block** — You can configure the AWS provider entirely through environment variables (`AWS_REGION`, `AWS_ACCESS_KEY_ID`, etc.) without any `provider` block. This is common in CI/CD but makes the configuration less self-documenting.

---

## `backend.tf` — State Storage

### `terraform` (backend "s3")
**File:** infra/backend.tf

#### What Is This?

The `backend` block tells Terraform where to store its **state file**. The state file is a JSON document that maps every resource in your Terraform configuration to a real resource in AWS (including resource IDs, ARNs, and all attributes). Without state, Terraform has no way to know what it has already created.

> **Terraform Concept: State**
> Terraform state is the single most important concept to understand. When you run `terraform apply` and Terraform creates an S3 bucket, it records the bucket's name, ARN, region, and every other attribute in the state file. On the next `terraform plan`, Terraform reads the state file to know what already exists, reads the configuration to know what should exist, and computes the difference. Without state, Terraform would attempt to create every resource from scratch on every run, failing because the resources already exist. State is not optional; it is fundamental to how Terraform works.

> **Terraform Concept: Remote Backends**
> By default, Terraform stores state in a local file called `terraform.tfstate` in the current directory. This is fine for solo experimentation but breaks down immediately in a team. If two engineers both have local state files, they have divergent views of reality. Engineer A creates a bucket, Engineer B does not see it in their state, and Engineer B's next apply either errors or creates a duplicate. A remote backend solves this by storing state in a shared location (S3, GCS, Terraform Cloud, etc.) that all team members and CI/CD pipelines access.

In the awsvideo project, the S3 backend stores the state file in an S3 bucket and uses a DynamoDB table for state locking.

#### Options Used

- **bucket = "awsvideo-terraform-state"** — The name of the S3 bucket where the state file is stored. This bucket must already exist before you run `terraform init`. It is not managed by this Terraform configuration (a classic chicken-and-egg problem: you cannot use Terraform to create the bucket that Terraform needs to store its state). This bucket is typically created manually or by a separate bootstrap script.

- **key = "awsvideo/terraform.tfstate"** — The object path within the S3 bucket where the state file is written. The `awsvideo/` prefix acts as a namespace, allowing multiple Terraform projects to share the same state bucket. Each project would use a different `key`, like `other-project/terraform.tfstate`. The file is stored as a single JSON object at this path.

- **region = "eu-central-1"** — The AWS region where the state bucket is located. This is hardcoded (not referencing a variable) because backend configuration does not support variable interpolation. This is a Terraform limitation: the backend must be fully resolvable before Terraform loads variables, because Terraform needs to read state before it can evaluate variables. The region is the same as the deployment region, keeping state geographically close to the resources it describes.

- **dynamodb_table = "awsvideo-terraform-locks"** — The name of a DynamoDB table used for **state locking**. When an engineer runs `terraform apply`, Terraform writes a lock entry to this DynamoDB table. If another engineer tries to run `terraform apply` concurrently, they see a "state locked" error and must wait. This prevents two concurrent applies from corrupting state. The DynamoDB table must already exist and must have a partition key named `LockID` of type String.

> **Terraform Concept: State Locking**
> State locking prevents concurrent modifications. Imagine two engineers both run `terraform apply` at the same time. Both read the current state, both compute their changes, and both try to write back a new state. The second write overwrites the first, and Terraform loses track of resources created by the first apply. This is called a "lost update" and it corrupts state. The DynamoDB lock table prevents this by ensuring only one operation can hold the lock at a time. The lock is automatically acquired at the start of `terraform plan` or `terraform apply` and released when the operation completes.

#### Options Not Used (and What They Do)

- **encrypt = true** — Enables server-side encryption of the state file at rest in S3. This is critically important because the state file contains sensitive data (resource IDs, sometimes passwords or connection strings). The awsvideo project omits this, which means encryption depends on the bucket's default encryption settings. Best practice is to always set `encrypt = true` explicitly.

- **kms_key_id** — Specifies a custom KMS key for state encryption instead of the default S3 encryption key. Useful when you need to control who can decrypt the state file independently of who can read the S3 object.

- **workspace_key_prefix** — When using Terraform workspaces, this prefix is prepended to the key. The default is `env:`, so workspace "staging" would store state at `env:/staging/awsvideo/terraform.tfstate`. The awsvideo project does not use workspaces.

- **skip_metadata_api_check** — Disables the provider's check for EC2 instance metadata. Useful when running Terraform outside of AWS (like a developer laptop) and you do not want the provider to spend time probing for an instance role.

- **use_lockfile** — A newer alternative to DynamoDB-based locking that uses S3's native conditional writes (available since 2024). This eliminates the need for a DynamoDB table entirely but requires S3 bucket versioning and a recent Terraform version.

#### Why Doesn't AWS Do This Automatically?

AWS has no concept of Terraform or its state. S3 is a generic object storage service; it does not know that the JSON file stored at the specified key is Terraform state. DynamoDB is a generic key-value database; it does not know it is being used for locking. Terraform is the orchestration layer that imposes these semantics on top of generic AWS services. AWS provides the storage and locking primitives, but Terraform provides the meaning.

#### What If This Object Is Missing?

Without a backend block, Terraform defaults to the **local backend**, storing state in a `terraform.tfstate` file on disk in the current directory. This means state is not shared, not locked, and easily lost (if the file is deleted, Terraform loses all knowledge of deployed resources). For a solo developer on a hobby project, local state works. For a team project like awsvideo, missing the backend block would lead to state conflicts, duplicated resources, and eventual infrastructure chaos.

#### Alternative Approaches

- **Terraform Cloud backend** — HashiCorp's hosted service that stores state, manages locks, and can also execute Terraform runs. Eliminates the need for S3 and DynamoDB entirely. Used when teams want a managed solution.
- **GCS backend** — Google Cloud Storage equivalent of the S3 backend. Used when infrastructure is on GCP.
- **Consul backend** — HashiCorp's own distributed key-value store. Historically popular, now largely replaced by Terraform Cloud.
- **pg backend** — Stores state in a PostgreSQL database. Niche, but useful for teams that already have a managed PostgreSQL instance.

---

## `variables.tf` — Input Variables

> **Terraform Concept: Variables**
> Variables are the inputs to a Terraform configuration. They make configurations reusable and parameterizable. Variables can be set via command-line flags (`-var "region=us-east-1"`), variable definition files (`terraform.tfvars` or `*.auto.tfvars`), environment variables (`TF_VAR_region=us-east-1`), or interactively (Terraform prompts for any variable without a default). Variables declared in the root module are the "public API" of the deployment; variables declared inside child modules are the "function parameters" of that module.

### `variable "region"`
**File:** infra/variables.tf

#### What Is This?

This variable defines which AWS region the infrastructure will be deployed to. It serves as the single source of truth for the deployment region, referenced by the provider block and passed to modules that need region-aware configuration (like the compute module, which might need the region for API calls or resource ARNs).

#### Options Used

- **type = string** — Declares that the variable must be a string value. Terraform will reject non-string values at plan time. The `string` type is the simplest type constraint; Terraform also supports `number`, `bool`, `list(type)`, `set(type)`, `map(type)`, `object({...})`, and `tuple([...])`.

- **default = "eu-central-1"** — Provides a fallback value. If no value is supplied through any of the variable-setting mechanisms, this default is used. The presence of a default makes the variable **optional**; without a default, Terraform would prompt for the value or fail if running non-interactively. The default of `eu-central-1` (Frankfurt) indicates the project is Europe-focused.

#### Options Not Used (and What They Do)

- **description** — A human-readable explanation of the variable's purpose. Displayed in `terraform plan` output and documentation generators. Omitting descriptions is fine for small teams but makes the configuration less self-documenting for newcomers.

- **validation** — A block containing custom validation rules. For a region variable, you could add `validation { condition = can(regex("^eu-", var.region)) error_message = "Region must be in Europe." }` to prevent accidental deployments to non-EU regions.

- **sensitive = true** — Marks the variable as sensitive, causing Terraform to redact its value from plan output and logs. Not applicable for a region name, but essential for passwords, API keys, and other secrets.

- **nullable = false** — Prevents the variable from being explicitly set to `null`. By default, variables are nullable, and setting a variable to `null` causes Terraform to use the default value. Setting `nullable = false` would cause Terraform to error if `null` is passed.

#### Why Doesn't AWS Do This Automatically?

AWS does not have a concept of a "default region for a project." Each API call must specify a region (or inherit it from the caller's SDK configuration). Terraform centralizes this decision into a single variable so that every resource in the configuration is deployed to the same region by default.

#### What If This Object Is Missing?

If the variable is removed, every reference to `var.region` would fail with an "undeclared variable" error. The provider block would not know which region to use, and modules that receive `region` as an input would have no value to pass.

#### Alternative Approaches

- **Hardcoding the region** — You could write `region = "eu-central-1"` directly in the provider block and every module call. This works but means changing regions requires editing multiple files.
- **Environment variable** — The AWS provider reads `AWS_DEFAULT_REGION` as a fallback. But relying on this makes the configuration environment-dependent and harder to reproduce.

---

### `variable "project_name"`
**File:** infra/variables.tf

#### What Is This?

This variable holds the name of the project. It is used as a prefix in resource names throughout the entire infrastructure, ensuring that all resources are identifiable and namespaced. In AWS, many resources (like S3 buckets) must have globally unique names, so a consistent prefix helps avoid collisions.

#### Options Used

- **type = string** — The project name is a simple string.

- **default = "awsvideo"** — The default project name. This value appears in S3 bucket names (`awsvideo-raw-dev`), DynamoDB table names (`awsvideo-jobs-dev`), security group names, VPC tags, and virtually every resource in the infrastructure.

#### Options Not Used (and What They Do)

- **description** — A description of what the variable represents. Would improve discoverability.

- **validation** — You could validate that the project name is lowercase, contains no special characters, and is under a certain length. This would prevent issues with AWS services that have naming restrictions (S3 bucket names must be 3-63 characters, lowercase alphanumeric and hyphens only).

#### Why Doesn't AWS Do This Automatically?

AWS resources do not automatically group themselves by project. The concept of a "project" is organizational, not technical. AWS provides tags, resource groups, and Organizations for resource management, but the actual naming and grouping is the customer's responsibility.

#### What If This Object Is Missing?

Every reference to `var.project_name` would fail. Since this variable is used in resource names throughout all modules, the entire configuration would be unbuildable.

#### Alternative Approaches

- **Using a `locals` block instead** — If the project name should never change, you could define it as a local value (`locals { project_name = "awsvideo" }`) instead of a variable. The difference is that locals cannot be overridden externally; they are computed values internal to the configuration. Using a variable allows the same code to be reused for a different project by changing a single value.

---

### `variable "environment"`
**File:** infra/variables.tf

#### What Is This?

This variable represents the deployment environment (dev, staging, production, etc.). It is appended to resource names alongside the project name, ensuring that resources from different environments do not collide and are visually distinguishable.

#### Options Used

- **type = string** — The environment is a simple string.

- **default = "dev"** — Defaults to `dev`, indicating this is a development configuration. To deploy a production environment, you would run `terraform apply -var "environment=prod"` or set it in a `terraform.tfvars` file.

#### Options Not Used (and What They Do)

- **validation** — A common pattern is `validation { condition = contains(["dev", "staging", "prod"], var.environment) error_message = "Environment must be dev, staging, or prod." }`. This prevents typos like "production" or "prd" that would create orphaned resources with unexpected names.

- **description** — Would clarify valid values and the variable's purpose.

#### Why Doesn't AWS Do This Automatically?

AWS has no concept of environments. The environment pattern (dev/staging/prod) is an organizational convention that teams impose on their infrastructure. AWS provides the same API surface regardless of whether you consider a resource to be "dev" or "prod."

#### What If This Object Is Missing?

All references to `var.environment` would break. Resource names would be incomplete, and modules would fail to initialize.

#### Alternative Approaches

- **Terraform Workspaces** — Terraform has a built-in workspace feature (`terraform workspace new staging`) that provides an isolated state file per workspace. You could use `terraform.workspace` instead of a variable. However, workspaces have limited community adoption and can be confusing because they only isolate state, not configuration. Many teams prefer explicit environment variables for clarity.

---

## `main.tf` — Module Composition

> **Terraform Concept: Modules**
> A module is a container for multiple resources that are used together. Every Terraform configuration is at least one module (the root module). Child modules are referenced using `module` blocks, and they encapsulate related resources behind a clean interface of input variables and output values. Modules serve the same purpose as functions in programming: they reduce repetition, enforce encapsulation, and make complex systems manageable. In the awsvideo project, the root module calls seven child modules, each responsible for a distinct infrastructure domain.

> **Terraform Concept: Module Communication**
> Modules are isolated by default. A resource in the `storage` module cannot directly reference a resource in the `compute` module. Instead, modules expose values through `output` blocks, and the calling module (root) wires those outputs to other modules' inputs. This explicit wiring is visible in `main.tf`: the compute module receives `raw_bucket_arn = module.storage.raw_bucket_arn`, meaning the storage module outputs the bucket ARN, and the root module passes it to the compute module as an input variable. This pattern makes dependencies between modules explicit and prevents hidden coupling.

### `locals`
**File:** infra/main.tf

#### What Is This?

A `locals` block defines computed values that are reused throughout the configuration. Unlike variables, locals cannot be set externally. They are internal to the configuration and can reference variables, resource attributes, data sources, or other locals.

In the awsvideo project, the `locals` block creates a `tags` map that combines the project name, environment, and a `managed_by` marker. This map is passed to every module so that all resources receive consistent tags.

> **Terraform Concept: Locals vs. Variables**
> Use a **variable** when the value should be configurable by the person running Terraform. Use a **local** when the value is derived from other values and should not be externally overridden. In this case, the tags are deterministically computed from `var.project_name` and `var.environment`, so a local is the right choice. Making tags a variable would allow someone to accidentally omit the `managed_by` tag or misspell the project name.

#### Options Used

- **tags** — A map with three keys: `project` (the project name), `environment` (the deployment environment), and `managed_by` (always "terraform"). The `managed_by = "terraform"` tag is a common convention that tells anyone looking at a resource in the AWS console "do not modify this manually; it is managed by Terraform." Manual changes to Terraform-managed resources create state drift, where the actual resource differs from the state file, leading to unexpected behavior on the next `terraform apply`.

#### What If This Object Is Missing?

If the locals block were removed, every module would need its `tags` input removed or supplied differently. Tags would need to be constructed independently in each module, leading to inconsistency and duplication.

---

### `module "networking"`
**File:** infra/main.tf

#### What Is This?

This module block instantiates the networking module, which creates the VPC, subnets, internet gateway, route tables, and security groups for the awsvideo project. Networking is the foundational layer: nearly every other AWS resource depends on having a VPC and subnets.

#### Options Used

- **source = "./modules/networking"** — A relative path to the module's source directory. Terraform supports multiple source types: local paths (`./`), Terraform Registry (`hashicorp/consul/aws`), Git repositories (`git::https://...`), S3 buckets, and others. A local path is simplest for modules that live in the same repository as the root configuration.

- **project_name = var.project_name** — Passes the project name to the module so resources can be named consistently.

- **environment = var.environment** — Passes the environment so resources include the environment in their names and tags.

- **tags = local.tags** — Passes the standard tag map so all networking resources are tagged identically to resources in other modules.

#### Options Not Used (and What They Do)

- **version** — Used with registry modules to pin the module version. Not applicable for local modules (they are always the local copy).

- **providers** — Allows passing specific provider configurations to the module. Used in multi-provider or multi-region setups. Not needed here because the default AWS provider is sufficient.

- **count or for_each** — Allows creating multiple instances of a module. You could use `for_each = toset(["dev", "staging", "prod"])` to create three complete networking stacks. The awsvideo project uses a single environment per deployment.

- **depends_on** — Explicit dependency declaration. Normally, Terraform infers dependencies from references (if module B uses an output from module A, Terraform knows to create A first). `depends_on` is for rare cases where there is a dependency that Terraform cannot infer.

#### What If This Object Is Missing?

Without the networking module, there would be no VPC, subnets, or security groups. The ECS module and orchestration module both require `vpc_id`, `subnet_ids`, and `security_group_ids` as inputs. Those references would fail, and the compute resources would have no network to run in.

---

### `module "storage"`
**File:** infra/main.tf

#### What Is This?

This module creates the data storage layer: two S3 buckets (raw uploads and processed videos) and a DynamoDB table for tracking processing jobs. It receives only the standard inputs (project name, environment, tags) because storage resources do not depend on other modules.

#### Options Used

- **source = "./modules/storage"** — Local path to the storage module.
- **project_name, environment, tags** — Standard inputs for naming and tagging.

#### What If This Object Is Missing?

Multiple downstream modules would fail. The compute module needs `raw_bucket_arn`, `raw_bucket_name`, `processed_bucket_arn`, `processed_bucket_name`, `jobs_table_arn`, and `jobs_table_name`. The ECS module needs the bucket ARNs and names. The orchestration module needs `raw_bucket_name`. All of these come from `module.storage` outputs.

---

### `module "queuing"`
**File:** infra/main.tf

#### What Is This?

This module creates the messaging layer: an SQS queue for video processing tasks and an SNS topic for notifications. Like the storage module, it depends only on the standard inputs.

#### Options Used

- **source = "./modules/queuing"** — Local path to the queuing module.
- **project_name, environment, tags** — Standard inputs for naming and tagging.

#### What If This Object Is Missing?

The compute module needs `processing_queue_arn`, `processing_queue_url`, and `sns_topic_arn` from this module. The orchestration module needs `sns_topic_arn`. All would fail with "reference to undeclared module" errors.

---

### `module "compute"`
**File:** infra/main.tf

#### What Is This?

This module creates the serverless compute layer: Lambda functions, API Gateway, and their associated IAM roles. It is the most heavily wired module, receiving inputs from storage, queuing, and the root variables. This wiring reflects the reality that Lambda functions need to read/write S3, query DynamoDB, and interact with SQS.

#### Options Used

- **source = "./modules/compute"** — Local path to the compute module.
- **project_name, environment, tags, region** — Standard inputs plus the region (Lambda functions may need the region for constructing ARNs or making API calls).
- **raw_bucket_arn = module.storage.raw_bucket_arn** — The ARN of the raw S3 bucket. Lambda IAM policies need ARNs to grant permissions.
- **raw_bucket_name = module.storage.raw_bucket_name** — The name of the raw bucket. Lambda environment variables often need the name to know which bucket to interact with.
- **processed_bucket_arn, processed_bucket_name** — Same pattern for the processed bucket.
- **jobs_table_arn, jobs_table_name** — Same pattern for the DynamoDB table.
- **processing_queue_arn, processing_queue_url** — The SQS queue ARN (for IAM policies) and URL (for making API calls; SQS uses URLs, not ARNs, for `SendMessage` and `ReceiveMessage` calls).
- **sns_topic_arn** — The SNS topic ARN for publishing notifications.

> **Terraform Concept: ARN vs. Name vs. ID**
> AWS resources are identified in different ways depending on the context. **ARN** (Amazon Resource Name) is the globally unique identifier used in IAM policies and cross-service references. **Name** is the human-friendly identifier used in SDK/API calls. **ID** is often the same as the name for some services (S3 buckets) or a unique identifier for others (EC2 instances use `i-0abcdef1234567890`). Terraform outputs the right identifier for the right purpose: ARNs for IAM policies, names/URLs for application code.

#### What If This Object Is Missing?

The API Gateway, Lambda functions, and their IAM roles would not be created. The `api_gateway_url` output in `outputs.tf` would fail. The orchestration module depends on Lambda ARNs from this module (`validator_lambda_arn`, `thumbnail_lambda_arn`, `update_status_lambda_arn`), so it would also fail.

---

### `module "ecs"`
**File:** infra/main.tf

#### What Is This?

This module creates the container compute layer: an ECS (Elastic Container Service) cluster, task definitions, ECR (Elastic Container Registry) repository, and associated IAM roles. ECS is used for heavier video processing tasks that exceed Lambda's execution time or memory limits.

#### Options Used

- **source = "./modules/ecs"** — Local path to the ECS module.
- **project_name, environment, tags, region** — Standard inputs.
- **vpc_id = module.networking.vpc_id** — ECS tasks run inside a VPC. The VPC ID is needed for security group configuration.
- **subnet_ids = module.networking.public_subnet_ids** — The subnets where ECS tasks will be placed. Using public subnets with auto-assigned public IPs allows tasks to pull images from ECR and access other AWS services without a NAT gateway.
- **security_group_ids = module.networking.ecs_security_group_ids** — Controls network traffic for ECS tasks. The security group defined in the networking module allows outbound HTTPS (port 443) traffic.
- **raw_bucket_arn, raw_bucket_name, processed_bucket_arn, processed_bucket_name** — ECS tasks need S3 access for reading raw videos and writing processed output.

#### What If This Object Is Missing?

The orchestration module depends on `module.ecs.cluster_arn`, `module.ecs.task_definition_arn`, `module.ecs.task_role_arn`, and `module.ecs.task_execution_role_arn`. Without the ECS module, the Step Functions state machine could not launch container tasks. The `ecs_cluster_arn` and `ecr_repository_url` outputs would also fail.

---

### `module "cdn"`
**File:** infra/main.tf

#### What Is This?

This module creates the content delivery layer: a CloudFront distribution and an S3 bucket for hosting the frontend application. It is notably the simplest module call, requiring only the three standard inputs.

#### Options Used

- **source = "./modules/cdn"** — Local path to the CDN module.
- **project_name, environment, tags** — Standard inputs.

The CDN module does not depend on any other module's outputs, which makes sense: the frontend hosting is independent of the backend processing pipeline.

#### What If This Object Is Missing?

The frontend would have no hosting infrastructure. The `frontend_bucket_name`, `cloudfront_distribution_id`, and `cloudfront_url` outputs would fail. However, the backend processing pipeline (upload, validate, transcode, etc.) would continue to function.

---

### `module "orchestration"`
**File:** infra/main.tf

#### What Is This?

This module creates the workflow orchestration layer: an AWS Step Functions state machine that coordinates the entire video processing pipeline. It is the most heavily connected module, receiving outputs from compute, storage, queuing, ECS, and networking modules.

This module call demonstrates the "fan-in" pattern where one module depends on many others. The Step Functions state machine needs to invoke Lambda functions (from compute), read from S3 (from storage), publish to SNS (from queuing), launch ECS tasks (from ECS), and place those tasks in the correct network (from networking).

#### Options Used

- **source = "./modules/orchestration"** — Local path to the orchestration module.
- **project_name, environment, tags, region** — Standard inputs.
- **validator_lambda_arn, thumbnail_lambda_arn, update_status_lambda_arn** — ARNs of Lambda functions that the state machine invokes at different steps.
- **raw_bucket_name** — The bucket name for the state machine to pass to processing tasks.
- **sns_topic_arn** — For publishing notifications when processing completes or fails.
- **ecs_cluster_arn** — The ECS cluster where container tasks will run.
- **ecs_task_definition_arn** — The task definition describing the container to launch.
- **ecs_task_role_arn, ecs_task_execution_role_arn** — IAM roles for the ECS tasks.
- **subnet_ids, security_group_ids** — Network configuration for ECS tasks launched by the state machine.

> **Terraform Concept: Implicit Dependencies**
> Terraform builds a dependency graph automatically from references. Because `module "orchestration"` references `module.compute.validator_lambda_arn`, Terraform knows that the compute module must be fully applied before the orchestration module can begin. You never need to tell Terraform "apply compute before orchestration" — it figures this out from the data flow. This dependency graph is also why `terraform plan` can show you exactly which resources will be created, modified, or destroyed in which order.

#### What If This Object Is Missing?

The video processing pipeline would have no orchestrator. Individual Lambda functions and ECS tasks would exist but have nothing to coordinate them. The `state_machine_arn` output would fail.

---

## `outputs.tf` — Output Values

> **Terraform Concept: Outputs**
> Output values are the "return values" of a Terraform module. In the root module, outputs serve two purposes: they are printed to the terminal after `terraform apply` (so you can see the API URL, bucket names, etc.), and they are stored in the state file (so other Terraform configurations can read them via `terraform_remote_state` data sources or the `terraform output` command). In child modules, outputs are the mechanism for passing values back to the calling module.

### `output "raw_bucket_name"`
**File:** infra/outputs.tf

#### What Is This?
Exposes the name of the raw upload S3 bucket. Application code and CI/CD scripts need this value to upload files to the correct bucket. After `terraform apply`, you can retrieve it with `terraform output raw_bucket_name`.

### `output "processed_bucket_name"`
**File:** infra/outputs.tf

#### What Is This?
Exposes the name of the processed video S3 bucket. Download URLs and CDN origin configuration reference this bucket.

### `output "jobs_table_name"`
**File:** infra/outputs.tf

#### What Is This?
Exposes the DynamoDB table name for the jobs tracker. Application code uses this to read/write job status records.

### `output "processing_queue_url"`
**File:** infra/outputs.tf

#### What Is This?
Exposes the SQS queue URL. SQS operations (`SendMessage`, `ReceiveMessage`) use the queue URL, not the ARN.

### `output "sns_topic_arn"`
**File:** infra/outputs.tf

#### What Is This?
Exposes the SNS topic ARN. Used to subscribe to processing notifications or publish events from external systems.

### `output "api_gateway_url"`
**File:** infra/outputs.tf

#### What Is This?
Exposes the API Gateway endpoint URL. This is the base URL for all HTTP API calls (upload initiation, status checks, etc.). Frontend applications use this to know where to send requests.

### `output "state_machine_arn"`
**File:** infra/outputs.tf

#### What Is This?
Exposes the Step Functions state machine ARN. Used to start executions from Lambda functions or the AWS CLI.

### `output "ecs_cluster_arn"`
**File:** infra/outputs.tf

#### What Is This?
Exposes the ECS cluster ARN. Useful for monitoring, deploying new task definitions, or running ad-hoc tasks.

### `output "ecr_repository_url"`
**File:** infra/outputs.tf

#### What Is This?
Exposes the ECR repository URL. CI/CD pipelines use this to push Docker images that ECS tasks will run. The URL has the format `{account_id}.dkr.ecr.{region}.amazonaws.com/{repo_name}`.

### `output "frontend_bucket_name"`
**File:** infra/outputs.tf

#### What Is This?
Exposes the S3 bucket name hosting the frontend application. CI/CD pipelines use this to sync built frontend assets.

### `output "cloudfront_distribution_id"`
**File:** infra/outputs.tf

#### What Is This?
Exposes the CloudFront distribution ID. After deploying new frontend assets to S3, you need to create a CloudFront invalidation (`aws cloudfront create-invalidation --distribution-id <ID> --paths "/*"`) to purge cached content.

### `output "cloudfront_url"`
**File:** infra/outputs.tf

#### What Is This?
Exposes the full CloudFront URL with the `https://` prefix. This is the URL end users visit to access the frontend application. The value is constructed using string interpolation: `"https://${module.cdn.cloudfront_domain_name}"`. This demonstrates Terraform's string interpolation syntax: `${}` inside double-quoted strings evaluates expressions.

#### Why Are Outputs Important?

The outputs in this file form the deployment interface. After running `terraform apply`, the terminal displays these values, and they can be consumed by scripts:

```bash
API_URL=$(terraform output -raw api_gateway_url)
curl "$API_URL/upload"
```

Without outputs, you would need to manually look up resource IDs and URLs in the AWS console after every deployment.

---

# Section 5: Networking Module (`infra/modules/networking/`)

> **Terraform Concept Spotlight: `count` and `cidrsubnet`**
>
> Two Terraform features appear prominently in this module and are essential to understand before reading the code.
>
> **`count`** is a meta-argument that creates multiple instances of a resource from a single resource block. When you write `count = 2` on a resource, Terraform creates two copies of that resource: `resource_type.name[0]` and `resource_type.name[1]`. Inside the resource block, `count.index` is the current iteration number (0, 1, 2, ...). After creation, you reference specific instances with bracket notation (`aws_subnet.public[0].id`) or all instances with the splat expression (`aws_subnet.public[*].id`, which returns a list of all IDs). The `count` meta-argument is the oldest iteration mechanism in Terraform; `for_each` was added later and is often preferred because it creates instances keyed by string rather than by integer index, making additions and removals more predictable.
>
> **`cidrsubnet`** is a built-in Terraform function that computes subnet CIDR blocks from a parent CIDR block. The syntax is `cidrsubnet(prefix, newbits, netnum)`:
> - `prefix` is the parent CIDR block (e.g., `10.0.0.0/16`)
> - `newbits` is how many additional bits to add to the prefix length (e.g., 8 means go from /16 to /24)
> - `netnum` is which subnet to select (e.g., 0 for the first, 1 for the second)
>
> For example, `cidrsubnet("10.0.0.0/16", 8, 0)` returns `10.0.0.0/24` (the first /24 in the /16 space), and `cidrsubnet("10.0.0.0/16", 8, 1)` returns `10.0.1.0/24` (the second /24). This eliminates manual CIDR math and ensures subnets never overlap.

> **AWS Concept: VPC (Virtual Private Cloud)**
> A VPC is an isolated virtual network within AWS. Every EC2 instance, Lambda function in a VPC, ECS task, and RDS database runs inside a VPC. A VPC has a CIDR block that defines its IP address range. Within a VPC, you create subnets, which are subdivisions of the VPC's IP space. Subnets are placed in specific Availability Zones (physical data center groups). Public subnets have a route to an Internet Gateway (allowing inbound/outbound internet traffic), while private subnets do not. The awsvideo project uses public subnets because the ECS tasks need outbound internet access to pull Docker images and communicate with AWS services, and using public subnets with auto-assigned public IPs is simpler than setting up a NAT gateway.

This module creates the network foundation that the ECS module and orchestration module depend on.

---

### `variable "project_name"`
**File:** infra/modules/networking/variables.tf

#### What Is This?
An input variable that receives the project name from the root module. Used to construct resource names like VPC tags and security group names. Every module in the awsvideo project accepts this variable for consistent naming.

### `variable "environment"`
**File:** infra/modules/networking/variables.tf

#### What Is This?
An input variable that receives the environment name from the root module. Appended to resource names alongside the project name to ensure resources from different environments are distinguishable.

### `variable "tags"`
**File:** infra/modules/networking/variables.tf

#### What Is This?
An input variable that receives the standard tag map from the root module. The type `map(string)` means it is a dictionary of string keys to string values. Every resource in this module applies these tags (often merged with additional resource-specific tags using `merge()`).

---

### `data "aws_availability_zones" "available"`
**File:** infra/modules/networking/main.tf

#### What Is This?

A **data source** that queries AWS for the list of available Availability Zones in the current region. Data sources read information from the provider without creating or modifying any resources. They are the Terraform equivalent of a read-only API call.

> **Terraform Concept: Data Sources**
> Data sources let you fetch information that exists outside your Terraform configuration. While `resource` blocks create, update, and delete infrastructure, `data` blocks only read. Data sources are declared with `data "provider_type" "name"` and referenced with `data.provider_type.name.attribute`. Common uses include looking up AMI IDs, querying existing VPCs, reading IAM policies, and (as in this case) discovering Availability Zones.

> **AWS Concept: Availability Zones**
> Each AWS region contains multiple Availability Zones (AZs), which are physically separate data center groups connected by low-latency networking. For example, `eu-central-1` has `eu-central-1a`, `eu-central-1b`, and `eu-central-1c`. Distributing resources across multiple AZs provides high availability: if one data center group experiences a power outage or network issue, resources in other AZs continue operating. The awsvideo project distributes subnets across two AZs.

#### Options Used

- **state = "available"** — Filters the results to include only AZs that are currently in the "available" state. AWS occasionally retires or restricts access to AZs. Without this filter, the list might include AZs that cannot accept new resources, causing errors when creating subnets.

#### Options Not Used (and What They Do)

- **filter** — Additional filters to narrow results (e.g., exclude Local Zones or Wavelength Zones that have limited service support). Useful in regions where opt-in zones exist.

- **exclude_names** — Explicitly exclude specific AZs by name. Useful if a particular AZ has known capacity issues.

- **exclude_zone_ids** — Exclude by zone ID (like `euc1-az1`) rather than name. Zone IDs are consistent across accounts, while zone names are not (your `eu-central-1a` might map to a different physical data center than another account's `eu-central-1a`).

#### Why Doesn't AWS Do This Automatically?

AWS does not auto-select AZs because the number and choice of AZs involve trade-offs. More AZs means higher availability but also higher cost (resources in each AZ cost money). Some services are not available in all AZs. Terraform delegates this decision to you.

#### What If This Object Is Missing?

The `aws_subnet.public` resource references `data.aws_availability_zones.available.names[count.index]` for the AZ placement. Without this data source, you would need to hardcode AZ names (e.g., `"eu-central-1a"`), making the configuration region-specific and brittle.

#### Alternative Approaches

- **Hardcoded AZ names** — Write `availability_zone = "eu-central-1a"` directly. Simpler but breaks if you change regions.
- **Variable list of AZs** — Accept AZ names as an input variable. More flexible but adds another variable to manage.

---

### `resource "aws_vpc" "main"`
**File:** infra/modules/networking/main.tf

#### What Is This?

This resource creates an AWS Virtual Private Cloud (VPC). A VPC is the network container for all other networking resources. Every subnet, route table, internet gateway, and security group exists within a VPC. The VPC defines the overall IP address space available to the project.

#### Options Used

- **cidr_block = "10.0.0.0/16"** — The IP address range for the VPC. The `/16` prefix means the first 16 bits are the network portion, leaving 16 bits for host addresses. This provides 65,536 IP addresses (10.0.0.0 through 10.0.255.255). The `10.0.0.0/8` range is reserved for private networks (RFC 1918), so these IPs are not routable on the public internet. A `/16` is a common choice for VPCs: large enough to accommodate many subnets and resources, but not so large that it exhausts the private address space (important if you ever need VPC peering between multiple VPCs, which requires non-overlapping CIDR blocks).

- **enable_dns_hostnames = true** — When enabled, EC2 instances and other resources in the VPC receive public DNS hostnames (like `ec2-10-0-1-5.eu-central-1.compute.amazonaws.com`). This is required for certain AWS service integrations and is a prerequisite for private DNS resolution with VPC endpoints. Default is `false`.

- **enable_dns_support = true** — Enables the Amazon-provided DNS server for the VPC. This DNS server resolves public DNS names and private hosted zone records. This is enabled by default, but the explicit setting is good practice for documentation purposes. Without DNS support, resources in the VPC cannot resolve domain names, breaking virtually all internet communication.

- **tags = merge(var.tags, { Name = "${var.project_name}-${var.environment}" })** — Applies the standard tags plus a `Name` tag. The `merge()` function combines two maps; if both maps have the same key, the second map's value wins. The `Name` tag is special in AWS: the console displays it as the resource's display name.

#### Options Not Used (and What They Do)

- **instance_tenancy** — Controls whether EC2 instances in the VPC run on shared hardware (`default`) or dedicated hardware (`dedicated`). Dedicated tenancy is required by some compliance frameworks but costs significantly more. The default (`default`) uses shared hardware.

- **ipv4_ipam_pool_id** — Uses an IPAM (IP Address Manager) pool to automatically assign the CIDR block. Useful in large organizations that centrally manage IP address allocation across many VPCs.

- **enable_network_address_usage_metrics** — Enables tracking of IP address usage within the VPC. Useful for capacity planning in very large VPCs.

- **assign_generated_ipv6_cidr_block** — Requests an IPv6 CIDR block from AWS. The awsvideo project is IPv4-only.

#### Why Doesn't AWS Do This Automatically?

AWS does provide a default VPC in each region with pre-configured subnets, internet gateway, and routing. However, the default VPC uses `172.31.0.0/16` and has settings that may not match your requirements. Creating a custom VPC gives you full control over the CIDR range, subnet layout, routing, and DNS configuration. The default VPC is intended for quick experimentation; production workloads should use custom VPCs.

#### What If This Object Is Missing?

Without a VPC, no networking resources can be created. Subnets, route tables, internet gateways, and security groups all require a `vpc_id`. The ECS tasks would have no network to run in. This is the foundational resource of the entire networking module.

#### Alternative Approaches

- **Using the default VPC** — You could reference the existing default VPC with `data "aws_vpc" "default" { default = true }` instead of creating a new one. This is simpler but gives you no control over CIDR allocation, subnet placement, or DNS configuration. It is considered a bad practice for production infrastructure.
- **AWS VPC module from the registry** — The `terraform-aws-modules/vpc/aws` module from the Terraform Registry is a popular, battle-tested module that handles VPC creation with many options (NAT gateways, VPN gateways, VPC flow logs, etc.). The awsvideo project builds its own for simplicity and educational purposes.

---

### `resource "aws_internet_gateway" "main"`
**File:** infra/modules/networking/main.tf

#### What Is This?

An Internet Gateway (IGW) is a horizontally scaled, redundant, and highly available VPC component that allows communication between instances in your VPC and the internet. It serves two purposes: it provides a target in route tables for internet-routable traffic, and it performs network address translation (NAT) for instances that have public IP addresses.

In the awsvideo project, the IGW enables ECS tasks in public subnets to communicate with the internet (to pull Docker images from ECR, access AWS service endpoints, etc.).

#### Options Used

- **vpc_id = aws_vpc.main.id** — Attaches the internet gateway to the VPC. An IGW can be attached to exactly one VPC at a time. The reference `aws_vpc.main.id` creates an implicit dependency: Terraform will create the VPC before the IGW.

- **tags = merge(var.tags, { Name = "..." })** — Standard tags plus a display name.

#### Options Not Used (and What They Do)

There are no other configuration options for an Internet Gateway. It is one of the simplest AWS resources: you create it, attach it to a VPC, and reference it in route tables. All complexity is handled by AWS internally (scaling, redundancy, bandwidth).

#### Why Doesn't AWS Do This Automatically?

The default VPC comes with an IGW, but custom VPCs do not. AWS requires explicit creation because not all VPCs need internet access. A VPC designed for a private database cluster, for example, should not have an IGW. The explicit creation follows the principle of least privilege for network access.

#### What If This Object Is Missing?

Without an IGW, the route table cannot have a route to the internet. Subnets would technically still exist, but no traffic could reach the internet or return from it. ECS tasks would fail to pull Docker images, fail to reach AWS service endpoints (unless VPC endpoints are configured), and effectively be isolated. You would see timeout errors in ECS task logs.

#### Alternative Approaches

- **NAT Gateway** — For private subnets, a NAT Gateway provides outbound-only internet access (instances can initiate connections to the internet but cannot be reached from the internet). NAT Gateways cost money per hour and per GB processed. The awsvideo project avoids this cost by using public subnets with an IGW.
- **VPC Endpoints** — For AWS-service-only traffic (S3, ECR, DynamoDB), you can create VPC endpoints that allow private communication without traversing the internet. This is more secure and can reduce data transfer costs but requires configuring an endpoint for each service.

---

### `resource "aws_subnet" "public"`
**File:** infra/modules/networking/main.tf

#### What Is This?

This resource creates two public subnets in the VPC, each in a different Availability Zone. Subnets are subdivisions of the VPC's IP address range. Each subnet exists in exactly one Availability Zone and has its own CIDR block. A subnet is "public" when it has a route table with a route to an Internet Gateway.

The awsvideo project creates two subnets for high availability: ECS tasks can be placed in either AZ, and if one AZ has issues, the other continues serving.

#### Options Used

- **count = 2** — Creates two subnet instances: `aws_subnet.public[0]` and `aws_subnet.public[1]`. The number 2 was chosen to distribute across two Availability Zones, which is the minimum for high availability and is also required by some AWS services (like Application Load Balancers, which require subnets in at least two AZs).

- **vpc_id = aws_vpc.main.id** — Places the subnet inside the VPC.

- **cidr_block = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index)** — Computes the CIDR block for each subnet. For the VPC CIDR `10.0.0.0/16` with 8 additional bits:
  - `count.index = 0`: `cidrsubnet("10.0.0.0/16", 8, 0)` = `10.0.0.0/24` (256 IPs)
  - `count.index = 1`: `cidrsubnet("10.0.0.0/16", 8, 1)` = `10.0.1.0/24` (256 IPs)

  The `/24` subnets are generously sized for the awsvideo workload. Each subnet can hold up to 251 usable IP addresses (256 minus 5 reserved by AWS for network address, router, DNS, future use, and broadcast).

- **availability_zone = data.aws_availability_zones.available.names[count.index]** — Places each subnet in a different AZ. Subnet 0 goes into the first available AZ (e.g., `eu-central-1a`), subnet 1 into the second (e.g., `eu-central-1b`). This ensures subnets span AZs for fault tolerance.

- **map_public_ip_on_launch = true** — Automatically assigns a public IPv4 address to any resource launched in this subnet. Without this, ECS tasks would not have public IPs and could not communicate with the internet through the IGW (unless a NAT Gateway is used). This setting makes the subnet "public" in a practical sense.

- **tags = merge(var.tags, { Name = "${var.project_name}-public-${count.index}-${var.environment}" })** — Tags each subnet with a unique name that includes the index number, making it easy to identify in the AWS console (e.g., `awsvideo-public-0-dev`, `awsvideo-public-1-dev`).

#### Options Not Used (and What They Do)

- **enable_resource_name_dns_a_record_on_launch** — Automatically creates DNS A records for resources launched in the subnet. Useful for service discovery without external DNS.

- **private_dns_hostname_type_on_launch** — Controls the type of DNS hostname assigned to instances. Can be `ip-name` (hostname based on IP) or `resource-name` (hostname based on instance ID).

- **ipv6_cidr_block** — Assigns an IPv6 CIDR block to the subnet. Required for dual-stack networking.

- **customer_owned_ipv4_pool** — Uses a customer-owned IP pool (for AWS Outposts). Not applicable for standard AWS regions.

#### Why Doesn't AWS Do This Automatically?

AWS does not auto-create subnets in custom VPCs because subnet design involves trade-offs: how many AZs to use, how to size CIDR blocks, whether subnets should be public or private, how to isolate workloads. The default VPC has one public subnet per AZ, but custom VPCs start empty to give you full control.

#### What If This Object Is Missing?

Without subnets, there is nowhere to place ECS tasks. The `public_subnet_ids` output (used by the ECS and orchestration modules) would be empty. ECS service creation would fail because tasks require at least one subnet.

#### Alternative Approaches

- **Private subnets with NAT Gateway** — For production workloads, best practice is to use private subnets (no public IPs) with a NAT Gateway for outbound traffic. This prevents resources from being directly addressable from the internet. The trade-off is cost: NAT Gateways start at ~$32/month per AZ plus data processing charges.
- **`for_each` instead of `count`** — Using `for_each = toset(data.aws_availability_zones.available.names)` would create one subnet per available AZ, keyed by AZ name. This is more resilient to changes: if you later add a third AZ, `count` would recreate subnet[1] and subnet[2] (shifting indices), while `for_each` would only add the new subnet.

---

### `resource "aws_route_table" "public"`
**File:** infra/modules/networking/main.tf

#### What Is This?

A route table contains rules (routes) that determine where network traffic from subnets is directed. Each subnet must be associated with exactly one route table (it gets the VPC's main route table by default). This route table has a single rule: send all internet-bound traffic (`0.0.0.0/0`) to the Internet Gateway.

> **AWS Concept: Route Tables**
> Every VPC has a main route table that is automatically associated with subnets that do not have an explicit association. The main route table contains a single local route: traffic destined for the VPC's CIDR block stays within the VPC. Creating a custom route table and explicitly associating it with subnets is preferred because it is explicit, auditable, and does not affect other subnets. The local route (VPC internal traffic) is automatically included in every route table and does not need to be declared.

#### Options Used

- **vpc_id = aws_vpc.main.id** — Creates the route table in the VPC.

- **tags = merge(var.tags, { Name = "..." })** — Standard tags.

- **route { cidr_block = "0.0.0.0/0" gateway_id = aws_internet_gateway.main.id }** — The default route. `0.0.0.0/0` is a wildcard CIDR that matches all IP addresses. Any traffic not destined for the VPC's own CIDR (which is handled by the implicit local route) will match this rule and be sent to the Internet Gateway. This is what makes the associated subnets "public."

#### Options Not Used (and What They Do)

- **route with nat_gateway_id** — For private subnets, you would route `0.0.0.0/0` to a NAT Gateway instead of an IGW. This allows outbound internet access without inbound access.

- **route with vpc_peering_connection_id** — Routes traffic to a peered VPC. Used when resources in one VPC need to communicate with resources in another VPC.

- **route with transit_gateway_id** — Routes traffic to a Transit Gateway, which is a hub-and-spoke network architecture for connecting multiple VPCs and on-premises networks.

- **propagating_vgws** — Allows routes from a Virtual Private Gateway (VPN connection) to be automatically propagated into this route table.

#### Why Doesn't AWS Do This Automatically?

AWS creates a main route table with only a local route. Internet access must be explicitly configured because not all subnets should be internet-accessible. This follows the security principle of "deny by default."

#### What If This Object Is Missing?

Without the route table (or more specifically, without the `0.0.0.0/0` route to the IGW), subnets would have no internet access. Internal VPC traffic would still work, but ECS tasks could not reach ECR, S3, or any AWS service endpoint. Tasks would time out.

#### Alternative Approaches

- **Inline route vs. separate `aws_route` resource** — The route is defined inline within the route table resource. Alternatively, you can create a separate `aws_route` resource. The separate resource is preferred when routes are managed dynamically or when you want to add/remove routes without touching the route table resource itself.

---

### `resource "aws_route_table_association" "public"`
**File:** infra/modules/networking/main.tf

#### What Is This?

This resource links the public route table to each public subnet. Without this association, the subnets would use the VPC's main route table (which has no internet route), and traffic would not reach the Internet Gateway.

#### Options Used

- **count = 2** — Creates two associations, one per subnet. The count matches the number of subnets.

- **subnet_id = aws_subnet.public[count.index].id** — Associates each subnet by index. Association 0 links subnet 0, association 1 links subnet 1.

- **route_table_id = aws_route_table.public.id** — Both subnets share the same route table. Since both subnets have the same routing requirements (internet access via IGW), a single route table is sufficient.

#### Options Not Used (and What They Do)

- **gateway_id** — Instead of associating a subnet, you can associate an internet gateway or virtual private gateway with a route table. This is used for edge routing scenarios (e.g., when you want to inspect traffic at the gateway level).

#### Why Doesn't AWS Do This Automatically?

AWS uses the main route table as the default association. Explicit associations allow different subnets to have different routing behaviors (public vs. private), which is a core networking pattern.

#### What If This Object Is Missing?

Subnets would fall back to the VPC's main route table. Since the main route table only has a local route, internet traffic would be black-holed. The subnets would effectively be private despite having `map_public_ip_on_launch = true`.

---

### `resource "aws_security_group" "ecs"`
**File:** infra/modules/networking/main.tf

#### What Is This?

A security group is a virtual firewall that controls inbound and outbound traffic for resources associated with it. Security groups are stateful: if you allow outbound traffic on a port, the response traffic is automatically allowed inbound (and vice versa). This security group is attached to ECS tasks and allows only outbound HTTPS traffic.

> **AWS Concept: Security Groups**
> Security groups operate at the network interface level. Every ENI (Elastic Network Interface) attached to an EC2 instance, Lambda function (in VPC mode), or ECS task has one or more associated security groups. Traffic must be allowed by all associated security groups. The default behavior is: all inbound traffic is denied, all outbound traffic is allowed. When you create a custom security group, it starts with no inbound rules and an "allow all outbound" rule. This security group customizes the outbound rules to restrict traffic to port 443 only.

#### Options Used

- **name = "${var.project_name}-ecs-${var.environment}"** — The security group name. Must be unique within the VPC.

- **vpc_id = aws_vpc.main.id** — Creates the security group in the VPC.

- **tags = var.tags** — Standard tags (no additional `Name` tag here because the `name` argument already serves as the display name).

- **egress { from_port = 443 to_port = 443 protocol = "tcp" cidr_blocks = ["0.0.0.0/0"] }** — A single outbound rule allowing TCP port 443 (HTTPS) to any destination. This is the minimum required for ECS tasks to communicate with AWS service endpoints (ECR, S3, DynamoDB, CloudWatch Logs all use HTTPS). The `from_port` and `to_port` define the port range; setting both to 443 means only port 443 is allowed. The `cidr_blocks = ["0.0.0.0/0"]` means any destination IP address.

#### Options Not Used (and What They Do)

- **ingress** — No inbound rules are defined. This means no inbound traffic from external sources can reach the ECS tasks. Since the ECS tasks are workers that initiate outbound connections (pull tasks from a queue, fetch from S3, write results), they do not need inbound access.

- **description (on the security group)** — A description of the security group's purpose. Displayed in the AWS console.

- **description (on the egress rule)** — A description for the specific rule. Useful for auditing.

- **egress with self = true** — Allows traffic between resources in the same security group. Useful for clusters where nodes need to communicate with each other.

- **egress with security_groups** — Allows traffic only to resources in specific security groups. More restrictive than CIDR-based rules.

- **prefix_list_ids** — Allows traffic to AWS-managed prefix lists (like the S3 prefix list, which contains all S3 IP ranges). More restrictive than `0.0.0.0/0` and does not require a VPC endpoint.

- **revoke_rules_on_delete** — Controls whether rules are revoked before deleting the security group. Helps avoid dependency issues during deletion.

#### Why Doesn't AWS Do This Automatically?

AWS creates a default security group for each VPC that allows all outbound and all inbound traffic from within the same security group. Custom security groups are created to enforce the principle of least privilege: only allow the traffic that is actually needed. The awsvideo ECS tasks only need HTTPS outbound, so that is all that is allowed.

#### What If This Object Is Missing?

The ECS module and orchestration module both receive security group IDs. Without this security group, ECS tasks would need to use the default security group (which allows all outbound traffic, violating least privilege) or would fail to launch if no security group is specified.

#### Alternative Approaches

- **Multiple egress rules** — If ECS tasks needed additional outbound access (e.g., port 80 for HTTP, or a specific port for a database), you would add more egress blocks. The current single rule is deliberately minimal.
- **VPC Endpoints + no internet egress** — For maximum security, you could create VPC endpoints for each AWS service and remove all internet egress. This is more complex but eliminates any risk of data exfiltration through the internet.
- **aws_vpc_security_group_egress_rule** — A newer standalone resource for managing individual rules. Allows adding/removing rules without modifying the security group resource itself.

---

### `output "vpc_id"`
**File:** infra/modules/networking/outputs.tf

#### What Is This?
Exposes the VPC ID so other modules can create resources inside this VPC. The ECS module needs it for security group references.

### `output "public_subnet_ids"`
**File:** infra/modules/networking/outputs.tf

#### What Is This?
Exposes a list of public subnet IDs using the splat expression `aws_subnet.public[*].id`. The `[*]` syntax iterates over all instances created by `count` and collects the `id` attribute into a list. The result is `["subnet-abc123", "subnet-def456"]`. The ECS module and orchestration module need these IDs to place tasks in the correct subnets.

### `output "ecs_security_group_ids"`
**File:** infra/modules/networking/outputs.tf

#### What Is This?
Exposes the ECS security group ID as a list: `[aws_security_group.ecs.id]`. Wrapping a single value in square brackets creates a one-element list. This is done because AWS APIs and Terraform resources that accept security groups typically expect a list (since you can assign multiple security groups to a resource). Returning a list from the module means the consuming module can pass it directly without wrapping.

---

# Section 6: Storage Module (`infra/modules/storage/`)

> **Terraform Concept Spotlight: S3 Bucket Sub-Resources**
>
> If you are coming from the AWS console, you might expect to configure everything about an S3 bucket in one place: versioning, encryption, CORS, lifecycle rules, and public access settings. In the AWS console, these are all tabs on the same bucket page. In Terraform, however, each of these settings is a **separate resource**.
>
> This is not arbitrary. It reflects a fundamental architectural decision by the AWS Terraform provider team. Historically (AWS provider v3 and earlier), all S3 settings were arguments on the `aws_s3_bucket` resource. This caused serious problems:
>
> 1. **Monolithic resources create large blast radii.** If you change a lifecycle rule, Terraform might also detect drift in CORS configuration and try to "fix" it, leading to unintended changes.
>
> 2. **Team collaboration suffers.** If one engineer manages encryption and another manages lifecycle rules, both are modifying the same resource block, creating merge conflicts and state locking contention.
>
> 3. **Conditional configuration is awkward.** If you want encryption on all buckets but lifecycle rules on only some, you would need conditional logic inside the resource block.
>
> Starting with AWS provider v4, each S3 configuration aspect was split into its own resource:
> - `aws_s3_bucket` — Creates the bucket itself
> - `aws_s3_bucket_versioning` — Configures versioning
> - `aws_s3_bucket_server_side_encryption_configuration` — Configures encryption
> - `aws_s3_bucket_cors_configuration` — Configures CORS rules
> - `aws_s3_bucket_public_access_block` — Configures public access blocking
> - `aws_s3_bucket_lifecycle_configuration` — Configures lifecycle rules
>
> Each sub-resource references the parent bucket via `bucket = aws_s3_bucket.name.id`. This makes each aspect independently manageable, testable, and optional. It also mirrors how the AWS API works: each of these settings uses a different API call (`PutBucketVersioning`, `PutBucketEncryption`, etc.).
>
> When reading the storage module, think of each `aws_s3_bucket_*` resource as a configuration page in the console, not as a separate piece of infrastructure.

This module creates the data persistence layer for the awsvideo project: two S3 buckets (raw uploads and processed videos) and a DynamoDB table for tracking job state.

---

### `variable "project_name"`
**File:** infra/modules/storage/variables.tf

#### What Is This?
An input variable that receives the project name from the root module. Used as a prefix in bucket names and table names, ensuring globally unique names.

### `variable "environment"`
**File:** infra/modules/storage/variables.tf

#### What Is This?
An input variable that receives the environment name. Appended to resource names as a suffix (e.g., `awsvideo-raw-dev`).

### `variable "tags"`
**File:** infra/modules/storage/variables.tf

#### What Is This?
An input variable that receives the standard tag map. Applied to all resources in this module for consistent tagging.

---

### `resource "aws_s3_bucket" "raw"`
**File:** infra/modules/storage/main.tf

#### What Is This?

This resource creates the S3 bucket where users upload raw video files. S3 (Simple Storage Service) is AWS's object storage service, offering virtually unlimited storage with 99.999999999% (eleven nines) durability. "Objects" in S3 are files stored in "buckets." Each object is identified by a key (file path) within a bucket.

In the awsvideo architecture, this is the entry point for the processing pipeline: a user uploads a video to this bucket, which triggers the processing workflow.

> **AWS Concept: S3 Buckets**
> S3 bucket names are globally unique across all AWS accounts worldwide. If someone in another AWS account has a bucket called `my-bucket`, you cannot create a bucket with that name. This is why the naming convention `${project_name}-raw-${environment}` is important: it creates names like `awsvideo-raw-dev` that are unlikely to collide with other accounts. Bucket names must be 3-63 characters, lowercase alphanumeric and hyphens, and must not look like IP addresses.

#### Options Used

- **bucket = "${var.project_name}-raw-${var.environment}"** — The globally unique bucket name. In the default configuration, this resolves to `awsvideo-raw-dev`. The explicit naming (rather than letting AWS auto-generate a name) makes the bucket identifiable and predictable, which is important for scripts and application configuration that reference the bucket by name.

- **force_destroy = true** — When set to `true`, Terraform can delete the bucket even if it contains objects. By default (`false`), Terraform refuses to delete a non-empty bucket, and `terraform destroy` fails. Setting this to `true` is appropriate for development environments where you want clean teardown. For production, you would set this to `false` to prevent accidental data loss.

- **tags = var.tags** — Applies the standard tags.

#### Options Not Used (and What They Do)

- **object_lock_enabled** — Enables S3 Object Lock, which provides WORM (Write Once Read Many) protection. Once enabled, objects can be locked for a retention period during which they cannot be deleted or overwritten. Used for regulatory compliance (financial records, healthcare data). Cannot be disabled once enabled.

- **bucket_prefix** — Instead of specifying an exact name, you provide a prefix and Terraform appends a random suffix. Useful when you do not care about the exact name and want to avoid global name collisions. The trade-off is that the bucket name becomes unpredictable.

#### Why Doesn't AWS Do This Automatically?

AWS creates S3 buckets as bare containers. Configuration like versioning, encryption, CORS, and lifecycle rules are all opt-in because each has cost, performance, and behavioral implications. AWS follows the principle of not imposing defaults that might not suit every use case.

#### What If This Object Is Missing?

Without the raw bucket, there is nowhere to upload videos. The compute module (which receives `raw_bucket_arn` and `raw_bucket_name`) would have no bucket to grant Lambda permissions for. The presigned URL generation for uploads would fail. The entire processing pipeline would be non-functional.

#### Alternative Approaches

- **S3 Express One Zone** — A newer S3 storage class with single-digit millisecond latency, suitable for frequently accessed data. Uses a different bucket type (`aws_s3_directory_bucket`). Not needed for video uploads where latency is not critical.
- **EFS (Elastic File System)** — A POSIX file system that can be mounted by multiple EC2 instances or ECS tasks simultaneously. S3 is preferred here because it integrates natively with Lambda, has event notifications, and does not require network configuration.

---

### `resource "aws_s3_bucket_versioning" "raw"`
**File:** infra/modules/storage/main.tf

#### What Is This?

This resource enables versioning on the raw bucket. When versioning is enabled, S3 keeps every version of every object. If a file is uploaded with the same key twice, both versions are retained. If a file is deleted, S3 adds a "delete marker" instead of actually removing the object, and previous versions remain accessible.

#### Options Used

- **bucket = aws_s3_bucket.raw.id** — References the raw bucket. This is the "sub-resource" pattern: the versioning configuration is a separate resource that attaches to the bucket.

- **versioning_configuration { status = "Enabled" }** — Turns on versioning. Valid values are `Enabled`, `Suspended`, and `Disabled`. Once versioning is enabled, it can only be suspended (not fully disabled). Suspended versioning stops creating new versions but retains existing ones.

#### Options Not Used (and What They Do)

- **mfa_delete** — Requires MFA authentication to permanently delete object versions or change the versioning state. This is the strongest protection against accidental or malicious deletion. Requires the root account to configure.

#### Why Doesn't AWS Do This Automatically?

Versioning has cost implications: every version of every object is stored and billed. A bucket receiving frequent overwrites with versioning enabled could accumulate significant storage costs. AWS lets you choose based on your durability requirements and budget.

#### What If This Object Is Missing?

Without versioning, overwritten or deleted files are gone permanently. There is no undo. For the raw bucket, this is especially important: if a processing pipeline overwrites a video that later needs reprocessing, the original would be lost. Versioning also provides a safety net against accidental deletion by operators.

#### Alternative Approaches

- **S3 Replication** — Instead of versioning, you could replicate objects to another bucket (even in another region) for backup. This provides geographic redundancy but is more complex and expensive than versioning alone.

---

### `resource "aws_s3_bucket_server_side_encryption_configuration" "raw"`
**File:** infra/modules/storage/main.tf

#### What Is This?

This resource configures server-side encryption for all objects stored in the raw bucket. Server-side encryption means AWS encrypts objects when writing them to disk and decrypts them when reading. The data is encrypted at rest.

#### Options Used

- **bucket = aws_s3_bucket.raw.id** — Attaches to the raw bucket.

- **rule { apply_server_side_encryption_by_default { sse_algorithm = "AES256" } }** — Enables AES-256 encryption using S3-managed keys (SSE-S3). This is the simplest encryption option: AWS manages the encryption keys entirely. Every object uploaded to the bucket is automatically encrypted, regardless of whether the uploader specifies encryption.

#### Options Not Used (and What They Do)

- **sse_algorithm = "aws:kms"** — Uses AWS KMS (Key Management Service) to manage encryption keys instead of S3's built-in key management. KMS provides audit trails (CloudTrail logs every key usage), key rotation policies, and granular access control. The trade-off is cost ($1/month per KMS key plus $0.03 per 10,000 API calls) and additional IAM policy requirements.

- **kms_master_key_id** — Specifies a custom KMS key. Without this, KMS encryption uses the default `aws/s3` KMS key. Custom keys allow you to control who can decrypt data independently of S3 bucket policies.

- **bucket_key_enabled** — Reduces KMS API calls (and cost) by using a bucket-level key that S3 caches locally. Can reduce KMS costs by up to 99% for high-volume buckets.

#### Why Doesn't AWS Do This Automatically?

As of January 2023, AWS actually does enable SSE-S3 encryption by default on all new buckets. However, the Terraform AWS provider still treats this as an explicit configuration to manage. Having the Terraform resource ensures that the encryption configuration is codified, auditable, and will not change if AWS changes defaults. It also makes the security posture explicit to anyone reading the code.

#### What If This Object Is Missing?

Since AWS now encrypts by default with SSE-S3, removing this resource would not technically leave data unencrypted. However, it would mean Terraform is not managing the encryption configuration, and someone could disable it through the console without Terraform knowing. Having it in Terraform ensures encryption is enforced and drift is detected.

#### Alternative Approaches

- **SSE-KMS with customer-managed key** — Maximum control over encryption. Required for certain compliance frameworks (HIPAA, PCI-DSS with specific key management requirements).
- **Client-side encryption** — Encrypt objects before uploading. AWS never sees the plaintext. Maximum security but more complex application code.

---

### `resource "aws_s3_bucket_cors_configuration" "raw"`
**File:** infra/modules/storage/main.tf

#### What Is This?

This resource configures Cross-Origin Resource Sharing (CORS) for the raw bucket. CORS is a browser security mechanism: when JavaScript running on one domain (e.g., `https://awsvideo.example.com`) makes a request to a different domain (e.g., `https://awsvideo-raw-dev.s3.amazonaws.com`), the browser blocks the request unless the target server explicitly allows it via CORS headers.

In the awsvideo architecture, the frontend application generates presigned URLs for direct browser-to-S3 uploads. Without CORS, the browser would block these uploads.

> **AWS Concept: CORS**
> CORS is not an S3-specific concept; it is a web standard (W3C). S3 supports CORS so that browsers can directly interact with buckets via JavaScript. The CORS configuration tells S3 which response headers to include (`Access-Control-Allow-Origin`, `Access-Control-Allow-Methods`, etc.) so that browsers allow the request. CORS does not provide security against non-browser clients (curl, SDKs, etc.); it is purely a browser-side mechanism.

#### Options Used

- **bucket = aws_s3_bucket.raw.id** — Attaches to the raw bucket.

- **cors_rule** — Defines a CORS rule:
  - **allowed_headers = ["*"]** — Permits any request header. This is permissive but necessary because presigned upload requests include various headers (Content-Type, x-amz-* headers, etc.).
  - **allowed_methods = ["POST"]** — Only allows POST requests. Video uploads via presigned POST use the POST method. GET, PUT, DELETE, and HEAD are not allowed from browsers. This is deliberate: the raw bucket is write-only from the browser's perspective.
  - **allowed_origins = ["*"]** — Allows requests from any origin. In production, this should be restricted to the specific frontend domain (e.g., `["https://awsvideo.example.com"]`). The wildcard is used here for development flexibility.
  - **max_age_seconds = 3600** — Tells browsers to cache the CORS preflight response for 1 hour (3600 seconds). Before the actual upload, the browser sends a preflight OPTIONS request to check CORS policy. Caching this response for an hour reduces the number of preflight requests.

#### Options Not Used (and What They Do)

- **allowed_origins with specific domains** — Restricting to specific origins (`["https://yourdomain.com"]`) prevents other websites from uploading to your bucket through browser requests. The current wildcard is a development convenience.

- **expose_headers** — Lists response headers that the browser JavaScript can access. By default, browsers only expose a few "safe" headers. If your frontend code needs to read custom headers from S3 responses (like `x-amz-request-id` for debugging), you would list them here.

- **Multiple cors_rules** — You can define multiple CORS rules for different origin/method combinations. For example, one rule for uploads from the frontend (POST) and another for downloads from a CDN (GET).

#### Why Doesn't AWS Do This Automatically?

CORS is disabled by default because enabling it broadens access. A bucket without CORS rules is inaccessible from browser JavaScript, which is the safest default. Enabling CORS is an explicit decision that the bucket owner makes when they want browser-based access.

#### What If This Object Is Missing?

Browser-based uploads would fail. The frontend JavaScript would make an upload request, the browser would send a CORS preflight OPTIONS request, S3 would respond without CORS headers, and the browser would block the upload with a CORS error in the developer console. Backend uploads (from Lambda, ECS, CLI) would be unaffected because CORS is browser-only.

#### Alternative Approaches

- **Upload through API Gateway** — Instead of direct browser-to-S3 uploads, the frontend could send the file to an API Gateway endpoint, which forwards it to S3 via Lambda. This eliminates the need for CORS on the bucket but introduces a bottleneck (API Gateway has a 10MB payload limit, and Lambda has its own limits). Direct S3 upload is standard for large files like videos.

---

### `resource "aws_s3_bucket_public_access_block" "raw"`
**File:** infra/modules/storage/main.tf

#### What Is This?

This resource blocks all public access to the raw bucket. Public access in S3 means making objects readable by anyone on the internet without authentication. The public access block is a comprehensive set of four settings that prevent public access from being enabled through any mechanism.

This is a security-critical resource. Video uploads contain user content that should not be publicly accessible.

#### Options Used

- **bucket = aws_s3_bucket.raw.id** — Attaches to the raw bucket.

- **block_public_acls = true** — Rejects any PUT request that includes a public ACL. ACLs (Access Control Lists) are a legacy S3 access control mechanism. A public ACL would make objects readable by everyone. This setting prevents anyone from accidentally attaching a public ACL to an object.

- **block_public_policy = true** — Rejects any bucket policy that would grant public access. Even if someone crafts a bucket policy with `"Principal": "*"`, S3 will reject it.

- **ignore_public_acls = true** — Even if a public ACL already exists (perhaps from before this setting was enabled), S3 will ignore it and treat the objects as private.

- **restrict_public_buckets = true** — Restricts access to the bucket and its objects so that only AWS service principals and authorized users can access them, even if a bucket policy grants public access.

#### Options Not Used (and What They Do)

All four settings are used, and all are set to `true`. There is no stronger configuration possible for the public access block. This is the maximum security posture.

#### Why Doesn't AWS Do This Automatically?

As of April 2023, AWS does enable the S3 Block Public Access setting by default on new buckets. However, like encryption, having this explicitly in Terraform ensures it is codified, auditable, and prevents drift. If someone manually changes the setting in the console, `terraform plan` will detect the drift and propose reverting it.

#### What If This Object Is Missing?

The bucket would not have explicit public access blocking. While AWS now enables it by default, removing the Terraform resource means Terraform is not managing this setting. Someone could disable it through the console, and Terraform would not know. For a bucket containing user-uploaded videos, this would be a significant security risk.

#### Alternative Approaches

- **Account-level S3 Block Public Access** — AWS also supports blocking public access at the entire AWS account level. This is a broader safety net that prevents any bucket in the account from being made public. The bucket-level setting is redundant if account-level blocking is enabled, but defense in depth is good practice.

---

### `resource "aws_s3_bucket_lifecycle_configuration" "raw"`
**File:** infra/modules/storage/main.tf

#### What Is This?

This resource configures an automatic lifecycle rule that deletes objects from the raw bucket after 7 days. Lifecycle rules automate object management based on age or other criteria.

In the awsvideo architecture, raw videos are temporary: once processed, the output is stored in the processed bucket. Keeping raw videos indefinitely would waste storage costs. The 7-day retention provides a buffer for reprocessing if needed.

#### Options Used

- **bucket = aws_s3_bucket.raw.id** — Attaches to the raw bucket.

- **rule** — Defines a lifecycle rule:
  - **id = "expire-after-7-days"** — A human-readable identifier for the rule. Displayed in the AWS console and useful for debugging.
  - **status = "Enabled"** — The rule is active. Setting to `"Disabled"` would define the rule but not enforce it.
  - **filter {}** — An empty filter means the rule applies to all objects in the bucket. You can filter by prefix (e.g., `prefix = "videos/"`) or tag to apply rules selectively.
  - **expiration { days = 7 }** — Objects are deleted 7 days after creation. S3 evaluates lifecycle rules once per day (at midnight UTC) and deletes qualifying objects. Due to this daily evaluation, actual deletion may occur up to 24 hours after the 7-day mark.

#### Options Not Used (and What They Do)

- **transition** — Moves objects to a cheaper storage class instead of deleting them. For example, `transition { days = 1 storage_class = "GLACIER" }` would move raw videos to Glacier after 1 day, reducing costs to ~$0.004/GB/month (compared to ~$0.023/GB/month for standard). The trade-off is that Glacier retrieval takes minutes to hours. For raw videos that are rarely re-accessed, this could save significant money.

- **noncurrent_version_expiration** — With versioning enabled, deleting an object creates a delete marker but keeps previous versions. This setting controls when non-current versions are permanently deleted. Without this, old versions accumulate indefinitely even after the lifecycle rule deletes the current version.

- **abort_incomplete_multipart_upload** — Large file uploads to S3 use multipart upload, which splits the file into parts. If an upload is abandoned midway, the uploaded parts remain and incur storage costs. This setting automatically cleans up incomplete uploads after a specified number of days. This is a commonly missed setting that can lead to unexpected S3 costs.

- **filter with prefix or tags** — Allows targeting specific objects instead of the entire bucket. For example, `filter { prefix = "temp/" }` would only expire objects under the `temp/` key prefix.

#### Why Doesn't AWS Do This Automatically?

AWS does not auto-delete objects because S3 is designed as durable storage. Automatic deletion would be dangerous if applied without consent. The lifecycle rule is an explicit instruction from the bucket owner that these objects are temporary.

#### What If This Object Is Missing?

Raw videos would accumulate indefinitely. Since versioning is enabled, even deleted objects would have non-current versions retained. Storage costs would grow linearly with upload volume. For a video processing platform, this could become expensive quickly: a single 1GB video uploaded daily would cost ~$8.50/month in standard S3 after one year. With lifecycle rules, costs are capped at ~$0.16/month (7 days of storage for any given video).

#### Alternative Approaches

- **Application-level deletion** — The processing pipeline could delete raw videos after successful processing. This is faster but less reliable (what if the delete step fails?). Lifecycle rules are a safety net that works regardless of application behavior.
- **S3 Intelligent-Tiering** — Automatically moves objects between access tiers based on access patterns. No retrieval charges, but a small monitoring fee. Useful when object access patterns are unpredictable.

---

### `resource "aws_s3_bucket" "processed"`
**File:** infra/modules/storage/main.tf

#### What Is This?

This resource creates the S3 bucket for storing processed video files (transcoded videos, different resolutions, etc.). This is the final destination for the video processing pipeline output.

#### Options Used

- **bucket = "${var.project_name}-processed-${var.environment}"** — Resolves to `awsvideo-processed-dev`. Follows the same naming convention as the raw bucket.

- **force_destroy = true** — Allows Terraform to delete the bucket even when it contains objects. Same development convenience as the raw bucket.

- **tags = var.tags** — Standard tags.

#### Options Not Used (and What They Do)

Same as the raw bucket. Notably, the processed bucket does not have CORS configuration or lifecycle rules, which reflects its different role: processed videos are long-term assets that need to persist (no lifecycle rules), and they are served through CloudFront rather than accessed directly from the browser (no CORS needed).

#### What If This Object Is Missing?

The processing pipeline would have no destination for output. ECS tasks and Lambda functions that write processed videos would fail. CloudFront would have no origin to serve processed content from.

---

### `resource "aws_s3_bucket_versioning" "processed"`
**File:** infra/modules/storage/main.tf

#### What Is This?

Enables versioning on the processed bucket. This protects processed videos from accidental overwrite or deletion. If a video is reprocessed, both the old and new versions are retained.

#### Options Used

- **bucket = aws_s3_bucket.processed.id** — Attaches to the processed bucket.
- **versioning_configuration { status = "Enabled" }** — Enables versioning.

Same considerations as the raw bucket versioning resource.

---

### `resource "aws_s3_bucket_server_side_encryption_configuration" "processed"`
**File:** infra/modules/storage/main.tf

#### What Is This?

Enables AES-256 server-side encryption on the processed bucket. Same configuration as the raw bucket.

#### Options Used

- **bucket = aws_s3_bucket.processed.id** — Attaches to the processed bucket.
- **rule { apply_server_side_encryption_by_default { sse_algorithm = "AES256" } }** — SSE-S3 encryption.

Same considerations as the raw bucket encryption resource.

---

### `resource "aws_s3_bucket_public_access_block" "processed"`
**File:** infra/modules/storage/main.tf

#### What Is This?

Blocks all public access to the processed bucket. Processed videos are served through CloudFront (which uses an Origin Access Identity or Origin Access Control to read from S3), not directly from S3. There is no reason for the bucket to be publicly accessible.

#### Options Used

All four public access block settings are set to `true`, identical to the raw bucket.

#### Why Is This Important?

Even though processed videos are intended to be viewed by users, they should be accessed through CloudFront, not directly from S3. CloudFront provides caching, HTTPS, geographic distribution, and access logging. If the bucket were public, anyone could bypass CloudFront and access objects directly, potentially incurring unexpected S3 data transfer charges (CloudFront data transfer is cheaper than direct S3 data transfer for large volumes).

---

### `resource "aws_dynamodb_table" "jobs"`
**File:** infra/modules/storage/main.tf

#### What Is This?

This resource creates a DynamoDB table for tracking video processing jobs. DynamoDB is AWS's serverless NoSQL database service. It provides single-digit millisecond performance at any scale, with automatic scaling, built-in backup, and multi-AZ replication.

In the awsvideo architecture, this table stores metadata about each video processing job: its status (queued, processing, complete, failed), the input and output file locations, processing parameters, and timestamps.

> **AWS Concept: DynamoDB**
> DynamoDB is a key-value and document database. Unlike relational databases (PostgreSQL, MySQL), DynamoDB does not support SQL, joins, or complex transactions across tables. It excels at high-throughput, low-latency reads and writes by key. Each item (row) must have a primary key. A simple primary key is a single attribute (partition key, also called hash key). A composite primary key is two attributes (partition key + sort key, also called range key). DynamoDB distributes data across partitions based on the partition key hash, which is why it scales so well: reads and writes for different partition keys are inherently parallelizable.

#### Options Used

- **name = "${var.project_name}-jobs-${var.environment}"** — The table name. Resolves to `awsvideo-jobs-dev`. DynamoDB table names must be unique within an AWS account and region.

- **billing_mode = "PAY_PER_REQUEST"** — Uses on-demand billing: you pay per read/write operation with no upfront capacity commitment. DynamoDB offers two billing modes:
  - **PAY_PER_REQUEST** — No capacity planning needed. Costs approximately $1.25 per million write requests and $0.25 per million read requests. Scales automatically to handle any traffic level. Ideal for unpredictable workloads.
  - **PROVISIONED** — You specify read/write capacity units (RCUs/WCUs) and pay a flat hourly rate. Cheaper for steady, predictable workloads but requires capacity planning and can throttle requests that exceed the provisioned capacity.

  For a video processing platform with variable upload patterns, `PAY_PER_REQUEST` is the right choice.

- **hash_key = "job_id"** — Designates `job_id` as the partition key. Every item in the table must have a `job_id` attribute, and it must be unique. Queries by `job_id` are O(1) lookups. The video processing pipeline likely generates a UUID for each upload and uses it as the `job_id`.

- **attribute { name = "job_id" type = "S" }** — Defines the schema for the `job_id` attribute. `type = "S"` means string. DynamoDB supports three attribute types in key definitions: `S` (string), `N` (number), and `B` (binary). Note that only key attributes need to be declared in the `attribute` block; non-key attributes are schemaless and can vary between items.

- **ttl { attribute_name = "expires_at" enabled = true }** — Enables Time-to-Live (TTL) on the table. DynamoDB will automatically delete items whose `expires_at` attribute contains a Unix timestamp in the past. TTL deletion is eventually consistent (items may persist for up to 48 hours past their TTL). This provides automatic cleanup of old job records without needing application logic or cron jobs.

- **tags = var.tags** — Standard tags.

#### Options Not Used (and What They Do)

- **range_key** — A sort key that, combined with the partition key, forms a composite primary key. Useful when you need to query multiple items under the same partition key. For example, if you wanted to store multiple status updates per job, you could use `job_id` as the hash key and `timestamp` as the range key. The awsvideo project stores one item per job, so a simple partition key suffices.

- **global_secondary_index** — A GSI is a full copy of the table with a different key schema, allowing queries on non-key attributes. For example, a GSI with `hash_key = "status"` would allow querying all jobs with status "processing". Without a GSI, you would need to scan the entire table (expensive and slow) to find jobs by status.

- **local_secondary_index** — An LSI uses the same partition key but a different sort key. Must be defined at table creation time and cannot be added later.

- **point_in_time_recovery** — Enables continuous backups with the ability to restore the table to any point in the last 35 days. Costs $0.20 per GB per month. Important for production but omitted here for the development environment.

- **stream_enabled / stream_view_type** — DynamoDB Streams captures a time-ordered sequence of item modifications. Lambda functions can be triggered by stream events, enabling event-driven architectures. For example, a Lambda could be triggered when a job's status changes to "complete" and send a notification. The awsvideo project uses SNS/SQS for notifications instead.

- **replica** — Creates a read replica of the table in another AWS region (global tables). Provides multi-region reads with single-digit millisecond latency. Costs double the storage and write capacity. Used for globally distributed applications.

- **server_side_encryption** — DynamoDB encrypts all tables at rest by default using AWS-owned keys. This option allows using a customer-managed KMS key instead, providing audit trails and independent access control for the encryption key.

- **deletion_protection_enabled** — Prevents the table from being deleted through the API or console. A safety net for production tables. Terraform would need to first disable deletion protection before destroying the table.

#### Why Doesn't AWS Do This Automatically?

DynamoDB requires you to design the key schema because it fundamentally affects data distribution, query patterns, and performance characteristics. The partition key determines how data is distributed across DynamoDB's internal partitions. A poorly chosen partition key (e.g., a boolean `status` field that has only 3-4 distinct values) leads to "hot partitions" where all reads and writes hit the same underlying storage, causing throttling. AWS cannot make this decision for you because it depends entirely on your access patterns.

#### What If This Object Is Missing?

The compute module receives `jobs_table_arn` and `jobs_table_name`. Without the table, Lambda functions would have no persistent state to track job status. The API endpoint for checking job status would fail. The entire concept of job tracking would be absent.

#### Alternative Approaches

- **Amazon RDS (PostgreSQL/MySQL)** — A relational database would support SQL queries, joins, and complex transactions. However, RDS requires instance management (choosing instance size, managing connections, handling failover), and the cost for a simple key-value use case is much higher than DynamoDB on-demand. DynamoDB is the right tool for this workload.
- **Amazon ElastiCache (Redis)** — For extremely fast state lookups (sub-millisecond). However, Redis data is in-memory and volatile by default (though persistence options exist). DynamoDB provides durable storage with very low latency and does not require capacity management.
- **S3 as a state store** — You could store job state as JSON files in S3. This is simpler but does not support atomic updates, conditional writes, or efficient queries by key. DynamoDB is purpose-built for this pattern.

---

### `output "raw_bucket_name"`
**File:** infra/modules/storage/outputs.tf

#### What Is This?
Exposes the raw bucket name (using `.id`, which for S3 buckets is the same as the bucket name). Consumed by the root module and passed to the compute and ECS modules for Lambda environment variables and IAM policies.

### `output "raw_bucket_arn"`
**File:** infra/modules/storage/outputs.tf

#### What Is This?
Exposes the raw bucket ARN (e.g., `arn:aws:s3:::awsvideo-raw-dev`). ARNs are needed in IAM policy documents to grant permissions. The compute and ECS modules use this ARN in their IAM policies to allow Lambda functions and ECS tasks to read from and write to the bucket.

### `output "processed_bucket_name"`
**File:** infra/modules/storage/outputs.tf

#### What Is This?
Exposes the processed bucket name. Used by the compute and ECS modules.

### `output "processed_bucket_arn"`
**File:** infra/modules/storage/outputs.tf

#### What Is This?
Exposes the processed bucket ARN. Used in IAM policies in the compute and ECS modules.

### `output "jobs_table_name"`
**File:** infra/modules/storage/outputs.tf

#### What Is This?
Exposes the DynamoDB table name. Lambda functions use this in API calls to `GetItem`, `PutItem`, and `UpdateItem`.

### `output "jobs_table_arn"`
**File:** infra/modules/storage/outputs.tf

#### What Is This?
Exposes the DynamoDB table ARN. Used in IAM policies to grant Lambda functions permission to read/write the table. Note that DynamoDB IAM policies can be granular: you can allow `dynamodb:GetItem` but deny `dynamodb:DeleteTable`, and the ARN identifies which specific table the permissions apply to.
---

# Section 7: Queuing Module (`infra/modules/queuing/`)

> **Terraform Concept Spotlight: Implicit Dependencies and Resource References**
>
> Terraform builds a directed acyclic graph (DAG) of every resource in your configuration. When one resource references another using the syntax `resource_type.name.attribute`, Terraform automatically understands that the referenced resource must be created first. This is called an **implicit dependency**. You never need to tell Terraform "create the dead-letter queue before the processing queue" — it figures that out because the processing queue's `redrive_policy` contains `aws_sqs_queue.dlq.arn`. Terraform reads that reference, adds an edge to the dependency graph, and guarantees the correct creation order.
>
> This is one of Terraform's most powerful features. In imperative scripts (bash, Python), you would need to manually order your API calls, handle waiting for resources to become available, and manage retry logic. Terraform's declarative model eliminates all of that. You describe what you want, reference resources by their logical names, and Terraform figures out the order.
>
> There is also an `depends_on` meta-argument for **explicit dependencies** — cases where Terraform cannot infer the relationship from attribute references alone. You will encounter this in later modules. But as a rule of thumb: if you can express the dependency through a reference, always prefer implicit dependencies over `depends_on`, because implicit dependencies are self-documenting and less error-prone.

The queuing module provisions the message-passing infrastructure that decouples the awsvideo pipeline. Instead of one Lambda directly invoking another (tight coupling), components communicate through SQS queues and SNS topics. A failed video processing job lands in the dead-letter queue rather than disappearing silently. An SNS topic broadcasts completion events to any number of subscribers without the publisher needing to know who they are.

This module is intentionally small — three resources and five outputs. That is exactly what a well-designed module looks like. It does one thing (messaging infrastructure), does it completely, and exposes clean interfaces for other modules to consume.

---

### `variable "project_name"`
**File:** `infra/modules/queuing/variables.tf`

#### What Is This?
A string variable that receives the project's name from the root module. Every resource in this module uses it as a prefix in its name, producing identifiers like `awsvideo-processing-dev`. This naming convention ensures that if you deploy multiple projects into the same AWS account, their resources never collide.

#### Why a Variable Instead of a Local?
You might wonder why this is not hardcoded or computed inside the module. The answer is module reusability. By accepting the project name as input, this queuing module could be reused in a completely different project without modification. The root module owns the decision of what the project is called; the child module just uses it.

---

### `variable "environment"`
**File:** `infra/modules/queuing/variables.tf`

#### What Is This?
A string variable representing the deployment environment — typically `dev`, `staging`, or `prod`. Combined with `project_name`, it forms the full resource name suffix, enabling multiple environments to coexist in the same AWS account.

#### Why Not Use Terraform Workspaces Instead?
Terraform workspaces are another mechanism for managing multiple environments. However, workspaces share the same configuration and only vary state. Using an explicit `environment` variable gives you more control: you can pass different values for different environments (like different retention periods in prod vs. dev) without conditional logic based on workspace names. Many teams find explicit variables clearer than implicit workspace context.

---

### `variable "tags"`
**File:** `infra/modules/queuing/variables.tf`

#### What Is This?
A map of string key-value pairs that gets applied to every taggable resource. Tags are metadata attached to AWS resources for cost tracking, ownership identification, automation, and compliance. By passing them as a variable, the root module defines the tagging strategy once, and every child module applies it consistently.

> **AWS Concept: Resource Tags**
>
> AWS tags are arbitrary key-value pairs you attach to resources. They cost nothing and have enormous operational value. Common uses include:
> - **Cost allocation**: Tag resources with `team=video` and AWS Cost Explorer can show you exactly what the video team spends.
> - **Automation**: AWS Config rules can flag resources missing required tags. Lambda functions can find resources by tag to perform maintenance.
> - **Access control**: IAM policies can restrict actions to resources with specific tags, enabling attribute-based access control (ABAC).
>
> AWS allows up to 50 tags per resource. Tag keys are case-sensitive. A well-run AWS account has a mandatory tagging policy enforced through Service Control Policies or AWS Config.

---

### `resource "aws_sqs_queue" "dlq"`
**File:** `infra/modules/queuing/main.tf`

#### What Is This?
An Amazon SQS (Simple Queue Service) queue configured as a **dead-letter queue** (DLQ). SQS is a fully managed message queuing service that decouples producers from consumers. A dead-letter queue is a special-purpose queue that receives messages that could not be successfully processed after a defined number of attempts.

In the awsvideo architecture, when a video processing message fails three times (as configured by the main queue's `maxReceiveCount`), SQS automatically moves that message here. Without a DLQ, failed messages would cycle endlessly between the queue and the consumer, wasting compute resources and potentially causing cascading failures.

This resource demonstrates Terraform's naming interpolation (`"${var.project_name}-processing-dlq-${var.environment}"`) and the pattern of creating the DLQ before the main queue so that the main queue can reference its ARN.

#### Options Used
- `name = "${var.project_name}-processing-dlq-${var.environment}"` — The queue's name in AWS. SQS queue names must be unique within an AWS account and region. The interpolation pattern produces names like `awsvideo-processing-dlq-dev`. SQS names can be up to 80 characters, must be alphanumeric plus hyphens and underscores.
- `message_retention_seconds = 1209600` — How long SQS keeps undeleted messages. 1,209,600 seconds equals 14 days, which is the maximum SQS allows. This is deliberately set to the maximum because dead-letter messages represent failures that need investigation. You want maximum time to notice the problem, investigate, and potentially replay the messages. The default is 345,600 seconds (4 days), which is often too short for DLQs.
- `tags = var.tags` — Applies the project-wide tagging strategy to this queue for cost tracking and organization.

#### Options Not Used (and What They Do)
- `visibility_timeout_seconds` — How long a message stays invisible after a consumer reads it. Default is 30 seconds. For a DLQ, this matters less because DLQ messages are typically processed by a human or a remediation script, not a high-throughput consumer. The default is fine here.
- `delay_seconds` — Delays delivery of new messages to the queue. Range is 0-900 seconds. Useful when you want consumers to wait before seeing a message (e.g., to give a dependent system time to become ready). Not relevant for a DLQ — you want failed messages visible immediately.
- `max_message_size` — Maximum message size in bytes. Default is 262,144 (256 KB). SQS messages are typically metadata (job IDs, S3 keys), not the actual video data, so the default is more than sufficient.
- `receive_wait_time_seconds` — Enables long polling when set to a value greater than 0 (up to 20 seconds). Long polling reduces empty responses and API costs. Not set here because DLQ consumption patterns are typically infrequent and manual.
- `sqs_managed_sse_enabled` — Enables server-side encryption using SQS-managed keys (SSE-SQS). This encrypts message bodies at rest. For a production system handling sensitive data, you would want this enabled. The default is `false`.
- `kms_master_key_id` — Enables encryption with a customer-managed KMS key instead of SQS-managed encryption. Gives you more control over key rotation and access policies. Costs more due to KMS API calls.
- `fifo_queue` — Makes this a FIFO (First-In-First-Out) queue, guaranteeing message order and exactly-once delivery. Standard queues (the default) offer best-effort ordering and at-least-once delivery. FIFO queues have lower throughput (300 messages/second without batching). For a DLQ, message ordering does not matter.
- `content_based_deduplication` — Only applies to FIFO queues. Automatically deduplicates messages based on a SHA-256 hash of the body.
- `redrive_allow_policy` — Controls which source queues can use this queue as their DLQ. By default, any queue in the account can target it. In a locked-down environment, you would set this to restrict which queues can send failed messages here.

#### Why Doesn't AWS Do This Automatically?
AWS does not automatically create dead-letter queues because the failure-handling strategy is an application design decision. Some applications want to retry indefinitely. Some want to drop failed messages. Some want to alert on failure and halt processing. AWS provides the mechanism (DLQ redrive) but leaves the policy to you. Additionally, SQS is a general-purpose service — not every queue needs a DLQ. AWS follows the principle of not creating resources you have not asked for, both to keep costs predictable and to avoid surprising behavior.

#### What If This Object Is Missing?
If the DLQ is removed from the configuration, Terraform will fail to apply because the processing queue's `redrive_policy` references `aws_sqs_queue.dlq.arn`. You would see an error like: `Reference to undeclared resource`. If you removed both the DLQ and the `redrive_policy` from the main queue, the system would still function, but failed messages would have no safety net. They would be retried until `message_retention_seconds` expires, then silently deleted. You would have no visibility into failures and no ability to replay failed jobs.

#### Alternative Approaches
- **EventBridge with DLQ**: EventBridge rules support their own DLQ configuration. If you moved the event routing to EventBridge entirely, you could handle failures there instead of at the SQS level.
- **Lambda Destination on Failure**: Lambda supports configuring a "failure destination" that sends failed invocation results to an SQS queue, SNS topic, or EventBridge. This is an alternative pattern for capturing failures.
- **CloudWatch Alarm on DLQ depth**: While not a replacement for the DLQ itself, adding a CloudWatch alarm that fires when `ApproximateNumberOfMessagesVisible` on the DLQ exceeds 0 is a common production hardening step. This module does not include it, but a production-ready version should.

---

### `resource "aws_sqs_queue" "processing"`
**File:** `infra/modules/queuing/main.tf`

#### What Is This?
The primary SQS queue that carries video processing job messages through the awsvideo pipeline. When a user uploads a video, the system places a message on this queue describing the work to be done. A consumer (the processing pipeline) reads messages from this queue, processes the video, and deletes the message upon success. If processing fails after three attempts, the message automatically moves to the dead-letter queue.

This resource demonstrates the core implicit dependency pattern. The `redrive_policy` block references `aws_sqs_queue.dlq.arn`, which tells Terraform two things simultaneously: (1) use the DLQ's ARN value in this configuration, and (2) create the DLQ before this queue.

> **Terraform Concept: jsonencode()**
>
> The `redrive_policy` attribute expects a JSON string, not an HCL object. Terraform's built-in `jsonencode()` function converts an HCL map or object into a valid JSON string. This is far safer than writing raw JSON in a heredoc string because Terraform validates the structure at plan time, handles escaping automatically, and allows you to embed resource references (like `aws_sqs_queue.dlq.arn`) that get resolved before encoding.
>
> Compare the clean version used here:
> ```hcl
> redrive_policy = jsonencode({
>   deadLetterTargetArn = aws_sqs_queue.dlq.arn
>   maxReceiveCount     = 3
> })
> ```
>
> With the error-prone alternative:
> ```hcl
> redrive_policy = "{\"deadLetterTargetArn\":\"${aws_sqs_queue.dlq.arn}\",\"maxReceiveCount\":3}"
> ```
>
> Always prefer `jsonencode()` over string interpolation for JSON values.

#### Options Used
- `name = "${var.project_name}-processing-${var.environment}"` — A descriptive, unique name for the queue. Follows the same naming convention as the DLQ but without the `-dlq` suffix.
- `visibility_timeout_seconds = 300` — When a consumer reads a message, that message becomes invisible to other consumers for 300 seconds (5 minutes). This is the window the consumer has to process the message and delete it. If the consumer crashes or takes too long, the message reappears after 5 minutes and another consumer can pick it up. The value of 300 seconds is chosen because video processing can take several minutes. If this were set too low (e.g., 30 seconds, the default), a still-in-progress job would reappear and a second consumer would start processing the same video, wasting resources and potentially causing conflicts. The general rule is: set visibility timeout to at least 6x your expected processing time.
- `message_retention_seconds = 86400` — Messages are kept for 86,400 seconds (24 hours). Unlike the DLQ (which uses the maximum 14 days), the processing queue uses a shorter retention because if a message hasn't been processed within 24 hours, something is fundamentally wrong and the message is likely stale. The default is 345,600 seconds (4 days).
- `redrive_policy` — Configures the dead-letter queue relationship. `deadLetterTargetArn` points to the DLQ, and `maxReceiveCount = 3` means a message can fail three times before being moved to the DLQ. Each "receive" that does not end with a deletion counts as a failure. Three retries is a common choice — enough to survive transient failures (network blips, throttling) but not so many that a genuinely broken message wastes excessive compute.
- `tags = var.tags` — Consistent tagging across all resources.

#### Options Not Used (and What They Do)
- `delay_seconds` — Would delay message delivery by up to 900 seconds. Useful for scenarios like "don't start processing until 60 seconds after upload to ensure the file is fully written." Not used here because S3 upload completion events already guarantee the file is ready.
- `receive_wait_time_seconds` — Enables long polling (up to 20 seconds). With long polling, a `ReceiveMessage` API call waits up to N seconds for a message to arrive instead of returning immediately with an empty response. This reduces the number of empty API calls and saves money. Not configured at the queue level here, but consumers can specify it per-request.
- `sqs_managed_sse_enabled` — Encrypts message bodies at rest using SQS-managed keys. A production system processing user-uploaded video metadata should strongly consider enabling this.
- `fifo_queue` — FIFO queues guarantee ordering and exactly-once processing. Video processing jobs are independent of each other, so ordering does not matter. Standard queues also offer significantly higher throughput.
- `deduplication_scope` — Only relevant for FIFO queues. Controls whether deduplication is per-queue or per-message-group.
- `max_message_size` — Default 256 KB. SQS messages in this system contain job metadata (S3 keys, job IDs), not video data, so the default is fine.
- `policy` — An IAM resource policy attached to the queue itself, controlling who can send/receive messages. Useful when cross-account access is needed. Not required here because all producers and consumers are in the same account.

#### Why Doesn't AWS Do This Automatically?
AWS does not automatically create processing queues because the queuing architecture is an application design decision. Some applications use direct invocation, some use event buses, some use queues, and some use a combination. The choice of visibility timeout, retention, and retry count are all business logic decisions that depend on your workload characteristics. AWS cannot know that your video processing takes up to 5 minutes, so it cannot choose a visibility timeout for you.

#### What If This Object Is Missing?
Without the processing queue, the event-driven pipeline has no way to buffer and distribute work. Video uploads would have no destination for processing messages. The Step Functions workflow (defined in the orchestration module) would fail when trying to send messages to a non-existent queue URL. Lambda functions configured to poll this queue would have no event source. The entire asynchronous processing architecture collapses into nothing.

#### Alternative Approaches
- **Amazon EventBridge**: EventBridge is a serverless event bus that can route events based on content patterns. It is more flexible than SQS for fan-out scenarios but does not provide the same message retention and retry semantics.
- **Amazon Kinesis Data Streams**: For high-throughput, ordered processing of streaming data. Overkill for video processing jobs that arrive in bursts.
- **AWS Step Functions directly**: Step Functions can orchestrate Lambda functions without an intermediary queue. However, queues provide backpressure (the ability to slow down processing when the system is overloaded) that direct invocation does not.
- **Amazon MQ (RabbitMQ/ActiveMQ)**: Managed message broker services for teams that need advanced routing, priority queues, or protocol compatibility. Much more expensive and complex than SQS for simple job queuing.

---

### `resource "aws_sns_topic" "media_processed"`
**File:** `infra/modules/queuing/main.tf`

#### What Is This?
An Amazon SNS (Simple Notification Service) topic that acts as a broadcast channel for "media processing complete" events. SNS implements the publish-subscribe (pub/sub) pattern: a publisher sends a message to a topic, and SNS delivers it to all subscribers. Subscribers can be SQS queues, Lambda functions, HTTP endpoints, email addresses, or SMS numbers.

In the awsvideo architecture, when a video finishes processing, a notification is published to this topic. Any downstream system that cares about completed videos subscribes to this topic. This decouples the processing pipeline from the notification/delivery logic. The processor does not need to know who cares about the result — it just publishes to the topic.

#### Options Used
- `name = "${var.project_name}-media-processed-${var.environment}"` — A descriptive name following the project naming convention. SNS topic names must be unique within an account and region, can be up to 256 characters, and support alphanumeric characters, hyphens, and underscores.
- `tags = var.tags` — Standard tagging for cost tracking and organization.

#### Options Not Used (and What They Do)
- `display_name` — A human-readable name shown in the AWS Console and used as the sender name for SMS subscriptions. Purely cosmetic for non-SMS use cases.
- `kms_master_key_id` — Encrypts messages at rest using a KMS key. SNS stores messages very briefly (just long enough to deliver them), but for compliance-sensitive workloads, encryption at rest may be required. Without this, messages are stored unencrypted during transit.
- `fifo_topic` — Creates a FIFO topic that guarantees message ordering and deduplication. Like FIFO queues, this has lower throughput. Not needed because completion notifications are independent events.
- `policy` — A resource-based IAM policy controlling who can publish to or subscribe to this topic. Useful for cross-account scenarios. Not needed when all publishers and subscribers are in the same account.
- `delivery_policy` — Controls retry behavior for HTTP/S endpoint subscriptions. Defines how many times SNS retries failed deliveries and the backoff strategy. Not relevant unless you have HTTP subscribers.
- `content_based_deduplication` — Only for FIFO topics. Deduplicates based on message body hash.
- `tracing_config` — Enables AWS X-Ray tracing for messages flowing through the topic. Useful for debugging distributed systems but adds cost.
- `archive_policy` — Configures message archiving, allowing you to replay messages. Useful for disaster recovery or debugging, but adds storage costs.

#### Why Doesn't AWS Do This Automatically?
SNS topics are opt-in because not every application needs pub/sub messaging. Many applications use direct integration or point-to-point communication. Creating a topic is an architectural decision — it commits you to a specific communication pattern. AWS also cannot know what your topic should be named, who should be allowed to publish or subscribe, or whether encryption is required.

#### What If This Object Is Missing?
Without this SNS topic, there is no broadcast mechanism for processing completion events. The `sns_topic_arn` output would not exist, and any module that references it (such as the orchestration module's Step Functions state machine) would fail during `terraform plan` with a reference error. Functionally, the pipeline could still process videos, but nothing downstream would know when processing finishes. You would lose the ability to trigger post-processing actions like sending user notifications or updating a dashboard.

#### Alternative Approaches
- **Amazon EventBridge**: EventBridge is increasingly preferred over SNS for event routing because it supports content-based filtering with richer pattern matching, has a schema registry, and integrates with more targets natively.
- **Direct Lambda invocation**: If there is only one downstream consumer, you could skip the topic entirely and invoke the Lambda directly. This is simpler but tightly couples the systems.
- **SQS fan-out**: Instead of SNS, you could have the publisher send messages to multiple SQS queues directly. This eliminates the SNS layer but requires the publisher to know about all consumers.
- **Amazon EventBridge Pipes**: A newer service that connects sources to targets with optional filtering and transformation, without writing any code.

---

### `output "processing_queue_url"`
**File:** `infra/modules/queuing/outputs.tf`

#### What Is This?
Exposes the URL of the processing SQS queue. SQS operations (SendMessage, ReceiveMessage, DeleteMessage) use the queue URL, not the ARN. The URL looks like `https://sqs.us-east-1.amazonaws.com/123456789/awsvideo-processing-dev`. This output allows other modules — particularly the compute module's Lambda functions — to send messages to this queue via their environment variables.

> **Terraform Concept: The Difference Between id, arn, and url**
>
> AWS resources have multiple identifiers that serve different purposes:
> - **ARN** (Amazon Resource Name): Used for IAM policies, cross-service references, and uniquely identifying a resource across all of AWS. Format: `arn:aws:sqs:region:account:queue-name`.
> - **URL**: Used for API operations against the resource. Only some services use URLs (SQS, API Gateway).
> - **id**: The Terraform-assigned identifier. For SQS queues, `id` happens to be the queue URL. For other resources, `id` might be an ARN or a name. Always check the provider documentation.
>
> Notice that this output uses `.id` which returns the URL. This is a quirk of the AWS provider's SQS implementation. Other modules that need the URL reference this output, while modules that need the ARN for IAM policies reference `processing_queue_arn`.

---

### `output "processing_queue_arn"`
**File:** `infra/modules/queuing/outputs.tf`

#### What Is This?
Exposes the ARN of the processing SQS queue. The ARN is used in IAM policies to grant or deny access to the queue. For example, the compute module needs this ARN to create an IAM policy that allows Lambda functions to send messages to the queue. The ARN format for SQS is `arn:aws:sqs:region:account-id:queue-name`.

---

### `output "dlq_url"`
**File:** `infra/modules/queuing/outputs.tf`

#### What Is This?
Exposes the URL of the dead-letter queue. Operators or remediation scripts use this URL to read failed messages, inspect them, and decide whether to replay or discard them. It could also be used by a monitoring Lambda that periodically checks the DLQ for messages and sends alerts.

---

### `output "dlq_arn"`
**File:** `infra/modules/queuing/outputs.tf`

#### What Is This?
Exposes the ARN of the dead-letter queue for use in IAM policies. If you build a DLQ consumer Lambda, you would need this ARN to grant that Lambda permission to read from the DLQ.

---

### `output "sns_topic_arn"`
**File:** `infra/modules/queuing/outputs.tf`

#### What Is This?
Exposes the ARN of the SNS topic for media processing completion events. Other modules use this to publish to the topic (requires `sns:Publish` permission) or subscribe to it (requires `sns:Subscribe` permission). The orchestration module references this ARN when configuring Step Functions to publish a notification upon successful video processing.

---

# Section 8: Compute Module (`infra/modules/compute/`)

> **Terraform Concept Spotlight: `data` Sources and `archive_file`**
>
> Terraform has two fundamental block types for interacting with infrastructure: `resource` blocks **create and manage** infrastructure, while `data` blocks **read** existing information. A `data` source never creates, modifies, or deletes anything in AWS (or any other provider). It fetches information and makes it available to your configuration.
>
> The `archive_file` data source is a special case — it comes from the `hashicorp/archive` provider and operates locally, not against a cloud API. It reads a directory on your filesystem and produces a zip file. Terraform treats this as a data source because from Terraform's perspective, it is reading information (the directory contents) and computing a result (the zip file and its hash). It does not manage cloud infrastructure.
>
> The `archive_file` data source produces two critical attributes:
> - `output_path`: The filesystem path to the generated zip file, used as the `filename` for `aws_lambda_function`.
> - `output_base64sha256`: A hash of the zip contents, used as `source_code_hash` for `aws_lambda_function`. This hash is how Terraform detects code changes — if the hash changes, Terraform knows to update the Lambda function. Without it, Terraform would see no difference between deployments even if you changed your Lambda code.
>
> The `path.module` reference used in the `source_dir` and `output_path` resolves to the directory containing the current `.tf` file. This makes file paths relative to the module, not to where you run `terraform apply`. This is critical for modules that live in subdirectories — without `path.module`, file paths would break depending on your working directory.

The compute module is the largest module in the awsvideo project. It provisions all Lambda functions, their IAM roles and policies, the API Gateway for HTTP access, and the S3 event notification that kicks off the processing pipeline. Understanding this module means understanding how Terraform manages the interplay between compute, permissions, and networking.

This module accepts outputs from the storage, database, and queuing modules as input variables, demonstrating how Terraform modules compose together to form a complete system.

---

### `variable "project_name"`
**File:** `infra/modules/compute/variables.tf`

#### What Is This?
Standard project name variable for resource naming. Every Lambda function, IAM role, and API Gateway in this module uses this as a name prefix.

---

### `variable "environment"`
**File:** `infra/modules/compute/variables.tf`

#### What Is This?
Standard environment variable for resource naming and multi-environment deployment support.

---

### `variable "tags"`
**File:** `infra/modules/compute/variables.tf`

#### What Is This?
Standard tags map applied to all taggable resources in this module.

---

### `variable "region"`
**File:** `infra/modules/compute/variables.tf`

#### What Is This?
The AWS region string (e.g., `us-east-1`) passed as an environment variable to Lambda functions. Lambda functions need to know their region to construct SDK clients for regional services like S3 and DynamoDB. While the AWS SDK can often auto-detect the region from the execution environment, explicitly passing it avoids subtle bugs when working with cross-region resources.

---

### `variable "raw_bucket_arn"` / `variable "raw_bucket_name"`
**File:** `infra/modules/compute/variables.tf`

#### What Is This?
The ARN and name of the raw (upload) S3 bucket, passed from the storage module. The ARN is used in IAM policies (to grant Lambda functions access to the bucket), while the name is used as a Lambda environment variable (so the function code knows which bucket to interact with). This two-variable pattern is common — ARNs for permissions, names for application logic.

---

### `variable "processed_bucket_arn"` / `variable "processed_bucket_name"`
**File:** `infra/modules/compute/variables.tf`

#### What Is This?
The ARN and name of the processed (output) S3 bucket, following the same ARN-for-IAM, name-for-code pattern as the raw bucket variables.

---

### `variable "jobs_table_arn"` / `variable "jobs_table_name"`
**File:** `infra/modules/compute/variables.tf`

#### What Is This?
The ARN and name of the DynamoDB jobs table from the database module. Lambda functions that track processing status need the table name to make API calls, and IAM policies need the ARN to grant access.

---

### `variable "processing_queue_arn"` / `variable "processing_queue_url"`
**File:** `infra/modules/compute/variables.tf`

#### What Is This?
The ARN and URL of the SQS processing queue from the queuing module. Same pattern: ARN for IAM, URL for application code.

---

### `variable "sns_topic_arn"`
**File:** `infra/modules/compute/variables.tf`

#### What Is This?
The ARN of the SNS topic for media processing completion notifications. Passed as an environment variable to Lambda functions that need to publish completion events.

---

### `data "archive_file" "presign"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
A data source that packages the `lambdas/presign` directory into a zip file for deployment to AWS Lambda. The presign Lambda generates pre-signed S3 URLs that allow clients to upload files directly to S3 without the upload flowing through your servers.

The `path.module` reference resolves to `infra/modules/compute/`, so `${path.module}/../../../lambdas/presign` navigates up three directories to the project root and then into the `lambdas/presign` directory. This relative path navigation works because Terraform always resolves `path.module` to the module's own directory, regardless of where you run the command.

#### Options Used
- `type = "zip"` — The archive format. Lambda requires zip files for direct upload. The `archive_file` data source also supports `tar.gz` format, but Lambda does not accept it.
- `source_dir = "${path.module}/../../../lambdas/presign"` — The directory whose contents will be zipped. Every file in this directory (recursively) is included. This is the directory containing the Lambda's `index.js` and any `node_modules`.
- `output_path = "${path.module}/../../../lambdas/presign.zip"` — Where to write the resulting zip file. Placed alongside the source directory for convenience.

#### Options Not Used (and What They Do)
- `source_file` — Zips a single file instead of a directory. Useful for single-file Lambdas, but the awsvideo Lambdas have multiple files including dependencies.
- `source_content` / `source_content_filename` — Creates a zip containing a single file with inline content. Useful for trivial Lambdas defined entirely in Terraform, but terrible for maintainability.
- `excludes` — A list of glob patterns to exclude from the archive. Useful for excluding test files, documentation, or development dependencies from the deployment package.
- `output_file_mode` — Controls file permissions inside the zip. Default is usually fine for Lambda.

#### Why Doesn't AWS Do This Automatically?
AWS Lambda accepts deployment packages in two ways: a zip file uploaded directly, or a reference to a zip file in S3. AWS does not build or package your code because code building is an application concern. Different languages have different build tools, dependency management, and compilation steps. AWS provides the runtime environment; you provide the deployable artifact.

#### What If This Object Is Missing?
If this data source is removed, the `aws_lambda_function.presign` resource cannot find its `filename` or `source_code_hash`, causing a Terraform error. The presign Lambda would not be deployable, and clients would have no way to obtain upload URLs.

#### Alternative Approaches
- **S3 bucket deployment**: Upload the zip to S3 and reference it via `s3_bucket` and `s3_key` on the Lambda function. Better for large deployment packages (over 50 MB) and CI/CD pipelines.
- **Container image deployment**: Lambda supports container images up to 10 GB. You would use ECR instead of zip files. Useful when your function has large dependencies.
- **AWS SAM or CDK**: Higher-level tools that handle packaging automatically. SAM's `sam build` and `sam package` commands manage the zip creation and S3 upload for you.
- **Terraform's `null_resource` with `local-exec`**: Run a build command (like `npm install && zip -r ...`) before the archive step. Useful when you need to install dependencies as part of the deployment.

---

### `data "archive_file" "validator"` / `data "archive_file" "thumbnail"` / `data "archive_file" "ui"` / `data "archive_file" "update_status"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
Identical in structure to the presign archive, these data sources package each Lambda function's directory into a zip file. Each one targets a different directory under `lambdas/`:
- **validator**: Validates uploaded media files (checks file size, format, MIME type).
- **thumbnail**: Generates thumbnail images from processed video.
- **ui**: Serves the jobs API (list jobs, get job status, get outputs, delete jobs).
- **update_status**: Updates job status in DynamoDB when processing state changes.

The pattern repetition is intentional and explicit. Each Lambda function has its own archive, its own IAM role, and its own policy. This follows the principle of least privilege — each function gets exactly the permissions it needs and nothing more.

---

### `data "archive_file" "sharp_layer"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
Packages the Sharp image processing library as a Lambda Layer. Lambda Layers are a mechanism for sharing code and libraries across multiple Lambda functions. Sharp is a high-performance Node.js image processing library that uses native bindings (libvips). Because native bindings must be compiled for the Lambda execution environment (Amazon Linux 2), they are distributed as a pre-built layer rather than bundled with each function.

> **AWS Concept: Lambda Layers**
>
> A Lambda Layer is a zip archive containing libraries, a custom runtime, or other dependencies. You can configure a function to use up to five layers. When Lambda initializes your function, it extracts the layer into the `/opt` directory. Your function code can then `require` or `import` from `/opt/nodejs/node_modules/`.
>
> Layers provide several benefits:
> - **Smaller deployment packages**: Your function zip contains only your code, not large dependencies.
> - **Shared dependencies**: Multiple functions can reference the same layer version.
> - **Independent updates**: You can update the layer without redeploying every function that uses it.
> - **Native binary distribution**: Pre-compiled binaries (like Sharp's libvips) that must match the Lambda runtime architecture.
>
> The directory structure inside a layer zip matters. For Node.js, libraries must be at `nodejs/node_modules/` for automatic resolution.

---

### `resource "aws_lambda_layer_version" "sharp"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
Creates a Lambda Layer version containing the Sharp image processing library. Lambda Layers are versioned — every time you publish new content, a new version number is assigned. Functions reference a specific layer version ARN, ensuring deterministic deployments.

#### Options Used
- `filename = data.archive_file.sharp_layer.output_path` — The local zip file to upload as the layer content. Terraform handles the upload automatically.
- `source_code_hash = data.archive_file.sharp_layer.output_base64sha256` — Enables Terraform to detect when the layer content changes. Without this, Terraform would not know to publish a new version when you update the Sharp library.
- `layer_name = "${var.project_name}-sharp-${var.environment}"` — The layer's name in AWS. Layer names are unique per account and region.
- `compatible_runtimes = ["nodejs22.x"]` — Declares which Lambda runtimes can use this layer. This is informational metadata — it does not enforce anything, but it helps tools and the AWS Console filter layers by compatibility.

#### Options Not Used (and What They Do)
- `compatible_architectures` — Declares which CPU architectures the layer supports (`x86_64`, `arm64`, or both). Important for native binaries like Sharp because a binary compiled for x86_64 will not work on arm64 (Graviton). If your Lambda functions use ARM, you need a separate layer build.
- `description` — Human-readable description shown in the AWS Console. Documentation-only.
- `license_info` — SPDX license identifier for the layer contents. Useful for compliance tracking.
- `s3_bucket` / `s3_key` / `s3_object_version` — Upload the layer from S3 instead of local file. Required for layers over 50 MB.
- `skip_destroy` — If `true`, Terraform will not delete old layer versions when they are no longer referenced. Useful as a safety net if other functions outside of Terraform reference your layer.

#### Why Doesn't AWS Do This Automatically?
Lambda Layers are opt-in because most functions do not need shared libraries. Packaging dependencies directly in the function zip is simpler for small dependencies. AWS cannot know which libraries your functions share or whether you want to manage dependencies at the function level or the layer level.

#### What If This Object Is Missing?
The thumbnail Lambda function references this layer in its `layers` attribute. Without it, `terraform plan` would fail with a reference error. If the layer existed previously and was then removed, the thumbnail function would fail at runtime with a module import error because the Sharp library would not be available in `/opt/nodejs/node_modules/`.

#### Alternative Approaches
- **Bundle Sharp in the function zip**: Include the native binary directly in the function's deployment package. Simpler but makes the zip larger and means every function that needs Sharp carries its own copy.
- **Container image Lambda**: Package everything (code + dependencies) in a Docker image. Eliminates the need for layers entirely, supports up to 10 GB images, and gives you full control over the runtime environment.
- **AWS-provided layers**: Some common libraries have AWS-provided layers (like the AWS SDK). Sharp is not one of them, so a custom layer is required.

---

### `data "aws_iam_policy_document" "lambda_assume"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
A data source that generates the JSON for an IAM assume role policy (also called a trust policy). This policy says "the Lambda service is allowed to assume this role." Every IAM role needs an assume role policy that defines who or what can use the role. For Lambda functions, the trusted entity is always the `lambda.amazonaws.com` service principal.

This data source is used by all five IAM roles in this module (`presign`, `validator`, `ui`, `thumbnail`, `update_status`). Defining it once as a data source and referencing it five times is much cleaner than writing the same JSON five times.

> **AWS Concept: IAM Trust Policies vs. Permission Policies**
>
> IAM roles have two types of policies:
> 1. **Trust policy** (assume role policy): Defines WHO can assume the role. This is attached to the role itself and answers "which principals are allowed to use this role?" In this case, the Lambda service.
> 2. **Permission policy**: Defines WHAT the role can do once assumed. These are the inline policies and managed policy attachments that grant actions like `s3:GetObject` or `dynamodb:PutItem`.
>
> Think of it like a key and a lock. The trust policy is the lock — it controls who can pick up the key. The permission policy is what the key opens — it controls what doors the key holder can walk through. Both are required. A role with no trust policy cannot be assumed by anyone. A role with no permission policy can be assumed but cannot do anything.

#### Options Used
- `statement` — The policy document contains a single statement block.
- `actions = ["sts:AssumeRole"]` — The action being permitted. `sts:AssumeRole` is always the action for trust policies. STS (Security Token Service) is the AWS service that issues temporary credentials.
- `principals` — Defines who is allowed to perform the action. `type = "Service"` means an AWS service (not a user or another role). `identifiers = ["lambda.amazonaws.com"]` specifies the Lambda service.

#### Options Not Used (and What They Do)
- `effect` — Defaults to `"Allow"`. Trust policies are almost always `Allow` — a `Deny` in a trust policy would be unusual and confusing.
- `condition` — Adds conditions to the trust relationship. For example, you could restrict the trust to Lambda functions in a specific account or with a specific tag. This is an advanced security measure.
- `sid` — Statement ID, a human-readable identifier for the statement. Useful when a policy has multiple statements.

#### Why Doesn't AWS Do This Automatically?
AWS follows the principle of least privilege by default. No service can assume any role unless you explicitly grant it. This prevents a compromised service in one account from assuming roles in another. The trust policy is the fundamental access control mechanism for IAM roles.

#### What If This Object Is Missing?
All five IAM roles in this module reference this data source. Without it, Terraform would fail with a reference error during planning. More fundamentally, without a trust policy, IAM roles cannot be created — the `assume_role_policy` argument is required.

---

### `resource "aws_iam_role" "presign"` / `"validator"` / `"ui"` / `"thumbnail"` / `"update_status"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
Five IAM roles, one per Lambda function. Each role is an identity that a Lambda function assumes at runtime. When Lambda executes your function, it assumes the function's configured role and receives temporary credentials scoped to that role's permissions.

The awsvideo project creates a separate role per function rather than sharing one role across all functions. This is the principle of least privilege in action: the presign function can write to S3 and DynamoDB but cannot read from them. The validator can read and delete from S3 but cannot write to DynamoDB. If the presign function were compromised, the attacker could not read or delete existing objects because that permission belongs to a different role.

> **Terraform Concept: Resource Naming and References**
>
> Notice that each role has two names: the Terraform logical name (the string after `"aws_iam_role"`) and the AWS name (the `name` attribute). The Terraform name (`aws_iam_role.presign`) is how you reference the resource within Terraform. The AWS name (`awsvideo-presign-dev`) is how the resource appears in the AWS Console and CLI. These two names serve completely different purposes and do not need to match, though keeping them similar aids readability.

#### Options Used
- `name = "${var.project_name}-presign-${var.environment}"` — The IAM role name. Must be unique within the AWS account (not just the region — IAM is a global service). The naming convention makes it immediately clear which project, function, and environment a role belongs to.
- `assume_role_policy = data.aws_iam_policy_document.lambda_assume.json` — The trust policy allowing Lambda to assume this role. The `.json` attribute on the data source produces the rendered JSON string.
- `tags = var.tags` — Standard tagging.

#### Options Not Used (and What They Do)
- `path` — An IAM path for organizing roles (e.g., `/application/video/`). Defaults to `/`. Paths are used for IAM policy conditions and organizational grouping but are rarely used in practice.
- `max_session_duration` — How long (in seconds) a role session can last. Default is 3,600 (1 hour). Lambda functions have a maximum timeout of 15 minutes, so the default is more than sufficient.
- `permissions_boundary` — An IAM policy that sets the maximum permissions the role can ever have, regardless of what permission policies are attached. Used in organizations where a central security team wants to prevent developers from creating overly permissive roles. If your organization uses permission boundaries, you must include one here.
- `description` — Human-readable description shown in the AWS Console.
- `force_detach_policies` — If `true`, Terraform will detach all policies before deleting the role. Without this, Terraform may fail to delete a role that has attached policies. The default `false` is safer because it forces you to explicitly clean up policies.
- `inline_policy` — An alternative way to define inline policies directly within the role resource block, instead of using separate `aws_iam_role_policy` resources. Using separate resources is more modular.

#### Why Doesn't AWS Do This Automatically?
IAM is the foundation of AWS security. AWS never creates IAM roles automatically because doing so would be a security risk. Every role represents a set of permissions, and every set of permissions is a potential attack surface. The explicit creation requirement ensures that every permission in your account was intentionally granted by someone with the authority to do so.

#### What If This Object Is Missing?
Without an IAM role, a Lambda function cannot be created — the `role` argument is required. Terraform would fail during planning. Even if you could create a function without a role, it would have zero AWS permissions and could not interact with any AWS service, including CloudWatch Logs (meaning you would have no function logs).

---

### `resource "aws_iam_role_policy_attachment" "presign_basic"` (and the other four `*_basic` attachments)
**File:** `infra/modules/compute/main.tf`

#### What Is This?
These five resources attach the AWS-managed `AWSLambdaBasicExecutionRole` policy to each Lambda function's IAM role. This managed policy grants permissions to write logs to CloudWatch Logs — specifically `logs:CreateLogGroup`, `logs:CreateLogStream`, and `logs:PutLogEvents`. Without these permissions, your Lambda function would execute but produce no logs, making debugging nearly impossible.

AWS provides this as a managed policy because virtually every Lambda function needs logging. Rather than writing the same three log permissions in every custom policy, you attach this managed policy once.

> **AWS Concept: Managed Policies vs. Inline Policies**
>
> IAM offers two ways to attach permissions to a role:
> - **Managed policies** are standalone policy documents that exist independently and can be attached to multiple roles. AWS provides many managed policies for common use cases (like `AWSLambdaBasicExecutionRole`). You can also create your own custom managed policies.
> - **Inline policies** are embedded directly in a single role. They are created and deleted with the role. They cannot be shared.
>
> The general guidance is: use managed policies for common, shared permissions (like logging), and inline policies for function-specific permissions (like "this function can write to this specific S3 bucket"). The awsvideo project follows this pattern exactly.

#### Options Used
- `role = aws_iam_role.presign.name` — The role to attach the policy to. Uses the role's name, not its ARN (this is a quirk of the `aws_iam_role_policy_attachment` resource).
- `policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"` — The ARN of the AWS-managed policy. Managed policy ARNs follow a predictable pattern. The `::aws:` in the ARN indicates this is an AWS-owned policy, not a customer-owned one.

#### Options Not Used (and What They Do)
There are no additional options for this resource type. It is purely a binding between a role and a policy.

#### Why Doesn't AWS Do This Automatically?
Even though virtually every Lambda needs logging permissions, AWS does not automatically attach them because IAM follows an explicit-grant model. No permissions exist unless explicitly created. This ensures auditability — you can look at any role and see exactly what permissions it has without wondering about hidden defaults.

#### What If This Object Is Missing?
The Lambda function would still execute, but no logs would be written to CloudWatch. Any `console.log()` in your Node.js code would silently fail. You would have no visibility into function behavior, errors, or performance. When debugging a production issue, missing logs is catastrophic.

---

### `resource "aws_iam_role_policy" "presign"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
An inline IAM policy that grants the presign Lambda function exactly two permissions: `s3:PutObject` on the raw bucket and `dynamodb:PutItem` on the jobs table. This is the minimum set of permissions the presign function needs to generate a pre-signed upload URL and record the new job in DynamoDB.

The policy document is constructed using `jsonencode()` with HCL maps, which is cleaner than using a separate `data "aws_iam_policy_document"` for small, simple policies. The data source approach is better for complex policies with conditions or multiple principals, but for straightforward allow statements, inline JSON is more readable.

#### Options Used
- `name = "${var.project_name}-presign-${var.environment}"` — The policy name. Must be unique within the role.
- `role = aws_iam_role.presign.id` — The role this policy is attached to. Note that inline policies use `id` (which is the role's unique identifier), while policy attachments use `name`.
- `policy = jsonencode({...})` — The policy document as JSON. Contains two statements: one for S3 write access to the raw bucket, one for DynamoDB write access to the jobs table.

#### Why These Specific Permissions?
- `s3:PutObject` on `${var.raw_bucket_arn}/*` — The presign function generates pre-signed URLs for S3 uploads. To generate a pre-signed URL for a PutObject operation, the signing role must itself have PutObject permission. The `/*` suffix means "any object key within the bucket." Without the wildcard, the permission would apply to the bucket itself, not its contents.
- `dynamodb:PutItem` on `var.jobs_table_arn` — When a user requests an upload URL, the function creates a new job record in DynamoDB tracking the upload. PutItem is the only DynamoDB action needed — the presign function does not read, update, or delete jobs.

#### What If This Object Is Missing?
The Lambda function would deploy and execute, but every API call to S3 or DynamoDB would fail with an `AccessDenied` error. The pre-signed URL generation would fail, and the function would return a 500 error to the client. CloudWatch Logs would show the specific permission denial.

---

### `resource "aws_iam_role_policy" "validator"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
An inline IAM policy for the validator Lambda function, granting `s3:GetObject`, `s3:HeadObject`, and `s3:DeleteObject` on the raw bucket. The validator reads uploaded files to check their validity (format, size, content type), uses HeadObject to retrieve metadata without downloading the entire file, and deletes files that fail validation.

Notice the absence of any DynamoDB permissions — the validator does not update the jobs table directly. This is a separation of concerns: the validator focuses on S3 validation, and a separate function (update_status) handles database updates.

---

### `resource "aws_iam_role_policy" "ui"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
An inline IAM policy for the UI Lambda function, which serves the jobs API. This is the most permissive policy in the module because the UI function needs to read job data, list and download processed files, and delete jobs with all their associated files.

The policy grants:
- `dynamodb:GetItem`, `dynamodb:DeleteItem`, `dynamodb:Scan` on the jobs table — Read individual jobs, delete them, and list all jobs.
- `s3:GetObject`, `s3:ListBucket` on both the processed and raw buckets — List and read files from both buckets. `ListBucket` is a bucket-level permission (note the resource is the bucket ARN without `/*`), while `GetObject` is an object-level permission.
- `s3:GetObject`, `s3:DeleteObject` on objects within both buckets — Read and delete individual files. The resource includes `/*` for object-level access.

> **AWS Concept: Bucket-Level vs. Object-Level Permissions**
>
> S3 permissions operate at two levels:
> - **Bucket-level** actions (like `s3:ListBucket`) operate on the bucket itself. The resource ARN is `arn:aws:s3:::bucket-name` (no trailing `/*`).
> - **Object-level** actions (like `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject`) operate on objects within the bucket. The resource ARN is `arn:aws:s3:::bucket-name/*`.
>
> A common mistake is putting `s3:ListBucket` on `bucket-arn/*` or `s3:GetObject` on `bucket-arn` (without `/*`). Both will result in silent permission denials. Terraform will not catch this error — it is syntactically valid IAM JSON. You will only discover the mistake when your application fails at runtime.

---

### `resource "aws_iam_role_policy" "thumbnail"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
An inline IAM policy for the thumbnail Lambda function, granting `s3:GetObject` and `s3:PutObject` on the processed bucket. The thumbnail function reads a processed video file, extracts a frame, generates a thumbnail image, and writes it back to the processed bucket. Both read and write operations target the processed bucket because the input (transcoded video) and output (thumbnail image) both live there.

---

### `resource "aws_iam_role_policy" "update_status"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
An inline IAM policy for the update_status Lambda function, granting only `dynamodb:UpdateItem` on the jobs table. This is the most restrictive custom policy in the module — the function can update existing job records but cannot create, read, or delete them. This is a textbook example of least privilege: the function's sole purpose is to update job status (e.g., from "processing" to "complete"), so it gets only the permission it needs.

---

### `locals` block (lambda_env)
**File:** `infra/modules/compute/main.tf`

#### What Is This?
A `locals` block that defines a map of environment variables shared across all Lambda functions. Instead of duplicating the same environment variable block in five function definitions, the configuration defines them once in `local.lambda_env` and references that local in each function.

> **Terraform Concept: Locals**
>
> The `locals` block defines named values that you can reference elsewhere in the module as `local.<name>`. Locals are computed once and reused. They serve three purposes:
> 1. **DRY (Don't Repeat Yourself)**: Define a value once, use it many times. If the processing queue URL variable name changes, you update one place instead of five.
> 2. **Readability**: Give complex expressions a meaningful name. `local.lambda_env` is more readable than a 6-line map block repeated in every function.
> 3. **Intermediate computation**: Compute values from variables or other resources for use in multiple places.
>
> Locals are not inputs (they cannot be set by the caller) and not outputs (they are not exposed to other modules). They exist purely within the module.

The map includes:
- `REGION` — The AWS region for SDK clients.
- `JOBS_TABLE` — The DynamoDB table name for job tracking.
- `RAW_BUCKET` — The S3 bucket name for raw uploads.
- `PROCESSED_BUCKET` — The S3 bucket name for processed outputs.
- `PROCESSING_QUEUE_URL` — The SQS queue URL for sending processing messages.
- `SNS_TOPIC_ARN` — The SNS topic ARN for publishing completion notifications.

Every Lambda function receives all six variables regardless of whether it uses them all. This is a pragmatic trade-off: it simplifies the Terraform configuration at the cost of giving each function slightly more information than it strictly needs. The security boundary is the IAM policy, not the environment variables — knowing a queue URL is useless without permission to send messages to it.

---

### `resource "aws_lambda_function" "presign"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
The presign Lambda function. When a client wants to upload a video, it calls the API Gateway endpoint, which invokes this function. The function generates a pre-signed S3 URL (a time-limited URL that grants temporary upload permission) and returns it to the client. The client then uploads directly to S3 using that URL, bypassing the Lambda entirely for the actual data transfer.

This is a critical architectural pattern: the Lambda handles authentication and authorization (generating the pre-signed URL with appropriate permissions), while S3 handles the heavy lifting of receiving the file upload. This keeps Lambda costs low and avoids the Lambda payload size limit (6 MB for synchronous invocations).

#### Options Used
- `function_name = "${var.project_name}-presign-${var.environment}"` — The function name in AWS. Must be unique within the account and region.
- `filename = data.archive_file.presign.output_path` — The path to the zip file containing the function code. Terraform uploads this file to Lambda.
- `source_code_hash = data.archive_file.presign.output_base64sha256` — A hash of the zip file contents. Terraform compares this hash against the deployed version to determine if an update is needed. Without this, Terraform would not detect code changes because the `filename` path does not change between deployments.
- `handler = "index.handler"` — The entry point for the function. Format is `filename.exportedFunction`. This means Lambda will load `index.js` and call the `handler` export.
- `runtime = "nodejs22.x"` — The Node.js 22 runtime. Lambda manages the runtime environment, including security patches and minor version updates within the major version.
- `memory_size = 512` — Allocated memory in MB. Lambda allocates CPU proportionally to memory. At 512 MB, you get roughly half of one vCPU. The presign function does minimal computation (generate a URL, write a DynamoDB item), so 512 MB is generous. However, because Lambda bills in 1ms increments, more memory often means shorter execution time and similar cost.
- `timeout = 30` — Maximum execution time in seconds. If the function does not complete within 30 seconds, Lambda kills it. The presign function should complete in under 1 second, so 30 seconds is a generous safety margin. The default is 3 seconds, which is too aggressive for functions that make multiple AWS API calls.
- `role = aws_iam_role.presign.arn` — The IAM role the function assumes at runtime. This implicit dependency ensures Terraform creates the role before the function.
- `tags = var.tags` — Standard tagging.
- `environment { variables = local.lambda_env }` — Sets environment variables that the function code reads at runtime via `process.env`.

#### Options Not Used (and What They Do)
- `description` — Human-readable description shown in the AWS Console.
- `reserved_concurrent_executions` — Limits the maximum number of concurrent instances. Useful for protecting downstream systems from overload. The default (-1) means no limit (up to the account-level concurrent execution limit, which is 1000 by default).
- `publish` — If `true`, every update creates a new version. Lambda versions are immutable snapshots. Useful for canary deployments and aliases.
- `layers` — Lambda Layers to include. The presign function does not need the Sharp layer because it does not process images.
- `vpc_config` — Places the function inside a VPC. Necessary for accessing VPC resources (like RDS databases) but adds cold start latency and requires NAT Gateway for internet access. Not needed here because all services accessed (S3, DynamoDB, SQS) have public endpoints.
- `dead_letter_config` — Configures a DLQ for asynchronous invocations that fail. Not relevant for synchronous (API Gateway) invocations.
- `tracing_config` — Enables AWS X-Ray tracing. Useful for distributed tracing but adds cost.
- `architectures` — Choose between `x86_64` (default) and `arm64` (Graviton2). ARM functions are approximately 20% cheaper. If your dependencies support ARM, it is worth switching.
- `ephemeral_storage` — Configure additional `/tmp` storage (default 512 MB, max 10 GB). Useful for functions that process large files.
- `snap_start` — Enables SnapStart for Java runtimes to reduce cold start times. Not applicable to Node.js.
- `code_signing_config_arn` — Enforces code signing, ensuring only signed deployment packages can be deployed. An enterprise security feature.

#### Why Doesn't AWS Do This Automatically?
Lambda functions require explicit configuration because every aspect is an application decision. AWS cannot know what code to run, how much memory it needs, how long it should be allowed to execute, or what permissions it requires. Lambda is a general-purpose compute platform; you provide the specifics.

#### What If This Object Is Missing?
Without the presign function, the upload flow is broken. The API Gateway route for `GET /upload-url` would have no backend, returning a 500 error. Clients would have no way to obtain upload URLs and could not upload videos to the system.

#### Alternative Approaches
- **API Gateway with S3 integration**: API Gateway can proxy directly to S3 without a Lambda, but generating pre-signed URLs with custom logic (like creating a job record) requires Lambda.
- **Presigned POST**: Instead of a presigned GET URL, S3 supports presigned POST policies with conditions (file size limits, content type restrictions). More secure but more complex for clients.
- **AWS Transfer Family**: Managed SFTP/FTPS/FTP service for file uploads. Better for non-web clients but significantly more expensive.

---

### `resource "aws_lambda_function" "validator"` / `"ui"` / `"thumbnail"` / `"update_status"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
The remaining four Lambda functions follow the same pattern as the presign function with minor variations:

**validator** (`memory_size = 512`, `timeout = 30`): Validates uploaded media files. Triggered by S3 events (via EventBridge, configured in the orchestration module). Reads the uploaded file, checks format and size, and either passes it along for processing or deletes it if invalid.

**ui** (`memory_size = 256`, `timeout = 10`): Serves the jobs REST API. Has lower memory (256 MB) because it only queries DynamoDB and generates signed URLs — no heavy computation. Has a shorter timeout (10 seconds) because API responses should be fast; if it takes longer than 10 seconds, something is wrong.

**thumbnail** (`memory_size = 512`, `timeout = 60`): Generates thumbnail images from processed video. Has the longest timeout (60 seconds) because image processing with Sharp is CPU-intensive. This is the only function that includes the Sharp Lambda Layer via `layers = [aws_lambda_layer_version.sharp.arn]`.

**update_status** (`memory_size = 512`, `timeout = 30`): Updates job status in DynamoDB. A simple function that writes status changes.

> **Terraform Concept: When to Split vs. Share Resources**
>
> You might wonder: why five separate functions instead of one monolithic function with routing logic? And why five separate IAM roles instead of one shared role?
>
> The answers are different:
> - **Separate functions**: Each function has different performance characteristics (memory, timeout), different triggers (API Gateway, S3 events, Step Functions), and different scaling needs. A monolithic function would need the highest memory setting and longest timeout of any path, wasting resources on simple operations.
> - **Separate roles**: Principle of least privilege. A compromised function should only expose the minimum permissions. If the thumbnail function were compromised, the attacker can read and write to the processed bucket but cannot access DynamoDB, the raw bucket, or SQS.
>
> The cost of this separation is more Terraform code. But infrastructure code is cheap; security incidents are expensive.

---

### `resource "aws_apigatewayv2_api" "main"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
An HTTP API in Amazon API Gateway v2. API Gateway is an AWS service that creates, publishes, and manages REST, HTTP, and WebSocket APIs. The v2 API (also called HTTP API) is a newer, faster, and cheaper alternative to the v1 REST API. It serves as the front door for the awsvideo application, receiving HTTP requests from clients and routing them to Lambda functions.

In the awsvideo architecture, this API Gateway handles all client-facing HTTP endpoints: uploading videos (via pre-signed URLs), listing jobs, checking job status, retrieving outputs, and deleting jobs.

#### Options Used
- `name = "${var.project_name}-api-${var.environment}"` — The API name in AWS.
- `protocol_type = "HTTP"` — Creates an HTTP API (as opposed to `"WEBSOCKET"` for WebSocket APIs). HTTP APIs are simpler, cheaper (~70% less expensive than REST APIs), and faster (lower latency) than REST APIs. They support most common use cases.
- `tags = var.tags` — Standard tagging.
- `cors_configuration` — Configures Cross-Origin Resource Sharing (CORS) directly on the API. This block defines which web domains can call your API from a browser.

> **AWS Concept: CORS (Cross-Origin Resource Sharing)**
>
> When a web page at `https://app.example.com` makes an API call to `https://api.example.com`, the browser enforces CORS. Before sending the actual request, the browser sends a "preflight" OPTIONS request asking the API "do you accept requests from app.example.com?" The API must respond with appropriate CORS headers.
>
> The CORS configuration here is:
> - `allow_origins = ["*"]` — Accept requests from any domain. In production, this should be restricted to your actual domain(s) for security.
> - `allow_methods = ["GET", "POST", "DELETE", "OPTIONS"]` — The HTTP methods clients can use.
> - `allow_headers = ["Content-Type"]` — The headers clients can include.
> - `max_age = 3600` — Browsers cache the CORS preflight response for 1 hour, reducing the number of OPTIONS requests.

#### Options Not Used (and What They Do)
- `description` — Human-readable description.
- `disable_execute_api_endpoint` — Disables the default execute-api endpoint. Useful when you want to force all traffic through a custom domain name.
- `route_selection_expression` — For WebSocket APIs, defines how to route incoming messages. Not applicable for HTTP APIs.
- `body` — Import an API definition from an OpenAPI (Swagger) specification. An alternative to defining routes individually in Terraform.
- `fail_on_warnings` — If `true`, API creation fails when warnings are found. Useful for strict validation.

#### Why Doesn't AWS Do This Automatically?
API Gateway is an opt-in service because not every application needs an HTTP API. Some applications use direct SDK calls, CLI access, or other communication patterns. Even for applications that need HTTP APIs, the configuration (routes, CORS, authorization, throttling) is entirely application-specific.

#### What If This Object Is Missing?
Without the API Gateway, there is no HTTP interface to the awsvideo application. The Lambda functions still exist but cannot be invoked via HTTP. Clients have no way to request upload URLs, check job status, or manage jobs. The system becomes inaccessible to end users.

#### Alternative Approaches
- **Application Load Balancer (ALB)**: ALBs can route HTTP traffic to Lambda functions. Better for applications with many routes or when you need advanced routing features (weighted target groups, path-based routing with complex rules). More expensive for low-traffic APIs.
- **Lambda Function URLs**: Lambda can expose a direct HTTPS endpoint without API Gateway. Simpler and free but lacks features like rate limiting, request validation, and multiple routes per function.
- **Amazon CloudFront**: A CDN that can invoke Lambda@Edge functions. Better for globally distributed APIs that need caching.
- **REST API (v1)**: The older API Gateway type with more features (request validation, API keys, usage plans, request/response transformation, caching) but higher cost and latency.

---

### `resource "aws_apigatewayv2_integration" "presign"` / `"ui"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
API Gateway integrations define the backend targets for API routes. Each integration connects the API to a specific Lambda function. When a request arrives at a matching route, API Gateway forwards it to the integration target.

Two integrations are defined: one for the presign function (handling upload URL requests) and one for the UI function (handling all job management endpoints).

#### Options Used
- `api_id = aws_apigatewayv2_api.main.id` — Associates the integration with the main API. Implicit dependency ensures the API is created first.
- `integration_type = "AWS_PROXY"` — Lambda proxy integration. API Gateway passes the entire HTTP request (headers, body, query parameters, path parameters) as a structured event to Lambda, and Lambda returns a structured response that API Gateway converts back to HTTP. This is the most common integration type for Lambda.
- `integration_uri = aws_lambda_function.presign.invoke_arn` — The Lambda function's invoke ARN. This is different from the function ARN — the invoke ARN includes the API Gateway invocation path.
- `payload_format_version = "2.0"` — The event format passed to Lambda. Version 2.0 is simpler and more intuitive than 1.0. It includes the request body directly (not base64-encoded by default), has a flatter structure, and supports automatic response formatting.

#### Options Not Used (and What They Do)
- `connection_type` — `INTERNET` (default) or `VPC_LINK`. VPC_LINK routes traffic through a VPC link for private integrations. Use when your backend is inside a VPC (like an ALB or ECS service).
- `timeout_milliseconds` — Integration timeout. Default is 30,000ms (30 seconds). Maximum for HTTP APIs is 30 seconds.
- `credentials_arn` — An IAM role for API Gateway to assume when calling the integration. Not needed with Lambda proxy because the Lambda permission resource handles authorization.
- `request_parameters` / `response_parameters` — Parameter mapping for transforming requests/responses. Not needed with Lambda proxy because Lambda handles all transformation.

---

### `resource "aws_apigatewayv2_route" "upload_url"` / `"jobs_list"` / `"job_status"` / `"job_outputs"` / `"job_delete"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
API Gateway routes define URL patterns and HTTP methods that the API responds to. Each route maps to an integration (which maps to a Lambda function). The awsvideo API has five routes:

| Route Key | Integration | Purpose |
|---|---|---|
| `GET /upload-url` | presign | Generate a pre-signed upload URL |
| `GET /jobs` | ui | List all processing jobs |
| `GET /job/{id}` | ui | Get status of a specific job |
| `GET /job/{id}/outputs` | ui | Get processed outputs for a job |
| `DELETE /job/{id}` | ui | Delete a job and its associated files |

The `{id}` in the route key is a path parameter. API Gateway extracts the value and passes it to Lambda in the event's `pathParameters` object. For example, a request to `GET /job/abc123/outputs` would produce `event.pathParameters.id = "abc123"` in the Lambda function.

Notice that four of the five routes point to the same integration (ui). The UI Lambda function contains routing logic that inspects the HTTP method and path to determine which operation to perform. This is a common pattern for CRUD APIs — one function handles all routes for a resource.

#### Options Used
- `api_id = aws_apigatewayv2_api.main.id` — Associates the route with the main API.
- `route_key = "GET /upload-url"` — The HTTP method and path pattern. API Gateway matches incoming requests against route keys to determine which integration to invoke.
- `target = "integrations/${aws_apigatewayv2_integration.presign.id}"` — The integration to invoke when this route is matched. The string format `integrations/{id}` is required by API Gateway v2.

#### Options Not Used (and What They Do)
- `authorization_type` — `NONE` (default), `JWT`, `AWS_IAM`, or `CUSTOM`. Controls how the route authenticates requests. `NONE` means the API is open to the public. In production, you would use `JWT` (for Cognito or other OIDC providers) or `CUSTOM` (for a Lambda authorizer).
- `authorizer_id` — References an `aws_apigatewayv2_authorizer` resource. Required when `authorization_type` is `JWT` or `CUSTOM`.
- `api_key_required` — Requires an API key in the request. HTTP APIs (v2) do not natively support API keys — this is a REST API (v1) feature.
- `operation_name` — Metadata for documentation purposes.
- `model_selection_expression` / `request_models` — Request validation against a JSON schema. Useful for catching malformed requests before they reach Lambda.

#### Why Doesn't AWS Do This Automatically?
Route definitions are your application's API contract. AWS cannot know your URL structure, HTTP methods, or which backend handles which route. API Gateway provides the routing engine; you provide the routing rules.

#### What If This Object Is Missing?
Missing routes mean missing API endpoints. If `upload_url` is removed, clients get a 404 when requesting `GET /upload-url` and cannot upload videos. If the job routes are removed, the management API disappears. The Lambda functions still exist but are unreachable via HTTP.

---

### `resource "aws_apigatewayv2_stage" "main"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
An API Gateway stage represents a deployment of the API. Stages are like environments — you might have `dev`, `staging`, and `prod` stages of the same API, each with different settings. The stage name becomes part of the API URL: `https://{api-id}.execute-api.{region}.amazonaws.com/{stage}/`.

#### Options Used
- `api_id = aws_apigatewayv2_api.main.id` — Associates the stage with the main API.
- `name = var.environment` — Uses the environment name as the stage name (e.g., `dev`). This means the API URL includes the environment: `.../dev/upload-url`.
- `auto_deploy = true` — Automatically deploys any route or integration changes to this stage. Without this, you would need to create explicit `aws_apigatewayv2_deployment` resources and manage deployment ordering yourself. `auto_deploy` simplifies the workflow significantly.
- `tags = var.tags` — Standard tagging.

#### Options Not Used (and What They Do)
- `access_log_settings` — Configures access logging to CloudWatch. Logs every API request with details like client IP, request path, response code, and latency. Essential for production monitoring and debugging.
- `default_route_settings` — Default throttling and logging for all routes. Can set `throttling_burst_limit` and `throttling_rate_limit` to protect your backend from traffic spikes.
- `route_settings` — Per-route overrides of the default settings. Useful when some routes need different throttling limits.
- `stage_variables` — Key-value pairs accessible in integrations. Useful for parameterizing integrations by stage (e.g., different Lambda function aliases per stage).
- `description` — Human-readable description.

#### What If This Object Is Missing?
Without a stage, the API has no deployment and no URL. Even though the API, routes, and integrations exist, they are not accessible. The `api_gateway_url` output would not exist, and no other module could reference the API endpoint.

---

### `resource "aws_lambda_permission" "apigw_presign"` / `"apigw_ui"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
Lambda resource-based policies that grant API Gateway permission to invoke the Lambda functions. Even though the API Gateway integration points to the Lambda function, Lambda will reject the invocation unless an explicit permission exists.

This is a two-way authorization model: the integration tells API Gateway which Lambda to call, and the permission tells Lambda to accept calls from API Gateway. Both are required.

> **AWS Concept: Resource-Based Policies vs. Identity-Based Policies**
>
> AWS has two types of IAM policies:
> - **Identity-based policies** are attached to IAM users, groups, or roles. They define what the identity can do. Example: "This Lambda role can write to S3."
> - **Resource-based policies** are attached to resources (Lambda functions, S3 buckets, SQS queues, etc.). They define who can access the resource. Example: "API Gateway can invoke this Lambda function."
>
> For cross-service invocation (API Gateway calling Lambda), you need a resource-based policy on the Lambda function. The `aws_lambda_permission` resource creates this policy.

#### Options Used
- `statement_id = "AllowAPIGatewayPresign"` — A unique identifier for this permission statement. Must be unique within the function's resource policy.
- `action = "lambda:InvokeFunction"` — The specific Lambda action being permitted.
- `function_name = aws_lambda_function.presign.function_name` — The Lambda function receiving the permission.
- `principal = "apigateway.amazonaws.com"` — The AWS service being granted permission.
- `source_arn = "${aws_apigatewayv2_api.main.execution_arn}/*/*"` — Restricts the permission to invocations from this specific API Gateway. The `/*/*` wildcard matches any stage and any route. Without `source_arn`, any API Gateway in any AWS account could invoke your function.

#### Options Not Used (and What They Do)
- `qualifier` — Restricts the permission to a specific function version or alias. Useful for canary deployments where you want API Gateway to invoke a specific version.
- `source_account` — Restricts permission to invocations from a specific AWS account. An additional layer of security on top of `source_arn`.
- `event_source_token` — Used only with Alexa Skills Kit triggers.
- `function_url_auth_type` — Used only with Lambda Function URLs, not API Gateway.
- `principal_org_id` — Restricts permission to principals within a specific AWS Organization.

#### What If This Object Is Missing?
API Gateway would attempt to invoke the Lambda function and receive an `AccessDeniedException`. The API would return a 500 Internal Server Error to clients. CloudWatch Logs for API Gateway (if enabled) would show the permission error. This is one of the most common mistakes when setting up API Gateway + Lambda integrations — forgetting the Lambda permission.

---

### `resource "aws_s3_bucket_notification" "raw"`
**File:** `infra/modules/compute/main.tf`

#### What Is This?
Configures the raw S3 bucket to send event notifications via Amazon EventBridge. When a file is uploaded to (or deleted from) the raw bucket, S3 sends an event to EventBridge. The orchestration module then uses EventBridge rules to trigger the processing pipeline.

This is a single line of configuration (`eventbridge = true`) with enormous architectural significance. It is the bridge between the upload phase (API Gateway + presign Lambda + S3) and the processing phase (EventBridge + Step Functions).

#### Options Used
- `bucket = var.raw_bucket_name` — The S3 bucket to configure. Uses the bucket name, not the ARN.
- `eventbridge = true` — Enables EventBridge notifications for all events on this bucket. Without this, S3 events go nowhere.

#### Options Not Used (and What They Do)
- `lambda_function` — Configure S3 to invoke a Lambda function directly on specific events. An older, simpler pattern than EventBridge. Limited to triggering one Lambda per event type. EventBridge is more flexible because it supports routing to multiple targets, content-based filtering, and integration with Step Functions.
- `queue` — Send S3 events directly to an SQS queue. Another older pattern superseded by EventBridge for most use cases.
- `topic` — Send S3 events to an SNS topic. Same as above — EventBridge is generally preferred for new architectures.

#### Why Doesn't AWS Do This Automatically?
S3 event notifications have cost and security implications. EventBridge charges per event published. Not every bucket needs event notifications — static website buckets, backup buckets, and log buckets typically do not. Additionally, event notifications can trigger downstream processing that costs money, so they should be explicitly opt-in.

#### What If This Object Is Missing?
Without this notification configuration, S3 events from the raw bucket never reach EventBridge. The processing pipeline never starts. Videos are uploaded to S3 and sit there forever, unprocessed. The rest of the infrastructure (Step Functions, ECS, processing Lambda) is fully functional but never triggered. This is a subtle failure — no errors appear anywhere, things just do not happen.

---

### Outputs

**File:** `infra/modules/compute/outputs.tf`

The compute module exposes seven outputs:

- `api_gateway_url` — The full invoke URL including the stage name. This is what clients use to make API calls. Typically displayed after deployment as the primary endpoint.
- `presign_function_name` — Used for testing and monitoring.
- `validator_function_name` — Referenced by the orchestration module to configure EventBridge/Step Functions triggers.
- `thumbnail_lambda_arn` — Referenced by the orchestration module for Step Functions task definitions. ARNs are used for service-to-service invocation.
- `update_status_lambda_arn` — Referenced by the orchestration module for Step Functions state machine tasks.
- `validator_lambda_arn` — Referenced by the orchestration module for EventBridge rule targets.
- `update_status_function_name` — Used for testing and monitoring.

> **Terraform Concept: Output Naming Conventions**
>
> Notice the inconsistency: some outputs expose `function_name`, others expose `lambda_arn`, and one (`api_gateway_url`) uses a completely different naming convention. This is a pragmatic choice based on what the consuming modules need. The orchestration module invokes Lambda functions via Step Functions, which requires ARNs. Testing scripts use function names with the AWS CLI. The API URL is consumed by humans and frontend applications.
>
> In a team setting, establishing consistent output naming conventions up front saves confusion later. A common pattern is to always expose both `name` and `arn` for every resource, letting consumers pick what they need.

---

# Section 9: ECS Module (`infra/modules/ecs/`)

> **Terraform Concept Spotlight: `jsonencode` for Complex Nested Structures**
>
> The ECS module is where `jsonencode()` truly earns its place. ECS task definitions require `container_definitions` — a JSON array of objects describing each container in the task. This JSON includes nested objects (like `logConfiguration`), arrays of objects (like `environment`), and mixed types (strings, booleans, integers).
>
> Writing this as raw JSON would be error-prone:
> ```
> container_definitions = "[{\"name\":\"media-processor\",\"image\":\"...\",\"essential\":true,...}]"
> ```
>
> With `jsonencode()`, you write native HCL and let Terraform handle serialization:
> ```hcl
> container_definitions = jsonencode([
>   {
>     name      = "media-processor"
>     image     = "${aws_ecr_repository.media_processor.repository_url}:latest"
>     essential = true
>     environment = [
>       { name = "OUTPUT_BUCKET", value = var.processed_bucket_name },
>     ]
>   }
> ])
> ```
>
> The HCL version is validated by Terraform's parser, supports resource references (the ECR URL is interpolated), handles boolean/integer types correctly (JSON requires `true` not `"true"`), and is readable. The same pattern applies to the ECR lifecycle policy and the ECS task IAM policy.
>
> A key subtlety: `jsonencode()` preserves types. If you write `essential = true`, the JSON output is `"essential": true` (boolean). If you accidentally write `essential = "true"`, the JSON output is `"essential": "true"` (string), and ECS would reject it. Terraform's type system protects you from this class of bugs.

The ECS module provisions the heavy-compute tier of the awsvideo pipeline. While Lambda handles lightweight tasks (URL generation, validation, status updates, thumbnail generation), video transcoding requires sustained CPU time and more memory than Lambda provides. ECS (Elastic Container Service) with Fargate runs Docker containers without managing servers, making it ideal for the media processing workload.

This module provisions an ECS cluster, a Fargate task definition, an ECR repository for the Docker image, and all associated IAM roles. It does not create an ECS service (a long-running set of tasks) — instead, individual tasks are launched on-demand by Step Functions when a video needs processing. This "task-per-job" pattern means you pay only for active processing time.

---

### `variable "project_name"` / `"environment"` / `"tags"` / `"region"`
**File:** `infra/modules/ecs/variables.tf`

#### What Is This?
Standard variables shared across all modules. The `region` variable is passed to container environment variables so the application code can construct AWS SDK clients for the correct region.

---

### `variable "vpc_id"`
**File:** `infra/modules/ecs/variables.tf`

#### What Is This?
The ID of the VPC where ECS tasks will run. Fargate tasks require a VPC because they are assigned an Elastic Network Interface (ENI). Unlike Lambda (which can run outside a VPC by default), Fargate tasks always run inside a VPC. The VPC ID is used here for reference and documentation purposes — the actual network placement happens through `subnet_ids` and `security_group_ids`.

---

### `variable "subnet_ids"`
**File:** `infra/modules/ecs/variables.tf`

#### What Is This?
A list of VPC subnet IDs where Fargate tasks can be placed. Fargate distributes tasks across these subnets for availability. For the tasks to access AWS services (S3, ECR, CloudWatch), the subnets must either have a NAT Gateway (for private subnets) or be public subnets with a route to an internet gateway.

> **AWS Concept: Subnets, NAT Gateways, and Fargate Networking**
>
> When a Fargate task runs in a private subnet, it has no direct internet access. It needs a NAT Gateway to reach AWS service endpoints (S3 API, ECR to pull images, CloudWatch to send logs). NAT Gateways cost approximately $32/month plus data processing charges.
>
> Alternatively, you can use VPC Endpoints (PrivateLink) to access specific AWS services without internet access. This is more secure (traffic stays on the AWS network) but requires a separate endpoint for each service.
>
> For the awsvideo project, the Fargate tasks need to reach S3 (read source files, write processed files), ECR (pull the container image), CloudWatch Logs (write logs), and Step Functions (report task completion). That is four services, each needing either a NAT Gateway route or a VPC endpoint.

---

### `variable "security_group_ids"`
**File:** `infra/modules/ecs/variables.tf`

#### What Is This?
A list of VPC security group IDs attached to the Fargate task's ENI. Security groups act as virtual firewalls controlling inbound and outbound traffic. For the media processor, the security group typically allows all outbound traffic (to reach AWS services) and no inbound traffic (the container does not accept incoming connections — it pulls work from Step Functions).

---

### `variable "raw_bucket_arn"` / `"raw_bucket_name"` / `"processed_bucket_arn"` / `"processed_bucket_name"`
**File:** `infra/modules/ecs/variables.tf`

#### What Is This?
S3 bucket identifiers from the storage module. The ECS task reads source video from the raw bucket and writes processed output to the processed bucket. As with the compute module, ARNs are for IAM policies and names are for application environment variables.

---

### `resource "aws_ecs_cluster" "main"`
**File:** `infra/modules/ecs/main.tf`

#### What Is This?
An ECS cluster is a logical grouping of tasks and services. It does not provision any compute capacity on its own — think of it as a namespace. Tasks launched into this cluster share the cluster's configuration (capacity providers, monitoring settings) and appear together in the AWS Console.

In the awsvideo project, this cluster hosts the media processing Fargate tasks. Each video processing job launches one task into this cluster, and the task terminates when processing is complete.

#### Options Used
- `name = "${var.project_name}-media-${var.environment}"` — The cluster name. Must be unique within the account and region.
- `tags = var.tags` — Standard tagging.
- `setting` block with `containerInsights = "disabled"` — Container Insights is an ECS monitoring feature that collects per-container metrics (CPU, memory, network, disk) and sends them to CloudWatch. It costs approximately $0.30 per task per day. Disabled here to minimize costs in a development environment. In production, you would enable this for visibility into container performance.

#### Options Not Used (and What They Do)
- `configuration` block — Configures execute command (ECS Exec), which allows you to SSH into running containers for debugging. Requires additional IAM permissions and a KMS key for encryption. Extremely useful for debugging production issues.
- `service_connect_defaults` — Configures a default namespace for ECS Service Connect, a service mesh feature. Not relevant for one-off tasks.

#### Why Doesn't AWS Do This Automatically?
ECS clusters are opt-in because container orchestration is one of many compute models AWS offers. Not every application uses containers. Even for containerized applications, you might choose EKS (Kubernetes), App Runner, or Lightsail Containers instead of ECS. AWS provides multiple container platforms for different needs and complexity levels.

#### What If This Object Is Missing?
Without a cluster, Fargate tasks have nowhere to run. Step Functions would fail when attempting to launch an ECS task with an error like "Cluster not found." Video processing would be completely broken — uploads and validation would succeed, but actual transcoding would never happen.

#### Alternative Approaches
- **EKS (Elastic Kubernetes Service)**: AWS-managed Kubernetes. More powerful and flexible than ECS but significantly more complex. Better for teams already invested in the Kubernetes ecosystem.
- **AWS Batch**: A managed batch computing service that handles job scheduling, queue management, and compute provisioning. Better for high-volume batch processing with complex scheduling requirements.
- **Lambda with large memory**: Lambda supports up to 10 GB memory and 15 minutes timeout. For shorter video processing jobs, Lambda might be sufficient and simpler than ECS.
- **EC2 instances**: Self-managed EC2 instances with processing software. More control but you manage scaling, patching, and availability yourself.

---

### `resource "aws_ecs_cluster_capacity_providers" "main"`
**File:** `infra/modules/ecs/main.tf`

#### What Is This?
Associates capacity providers with the ECS cluster. Capacity providers define where tasks run. This configuration uses `FARGATE_SPOT` as the only capacity provider, which runs tasks on spare AWS compute capacity at up to 70% discount compared to on-demand Fargate pricing.

> **AWS Concept: Fargate vs. Fargate Spot**
>
> - **FARGATE**: On-demand pricing. Tasks run reliably and are never interrupted. You pay the standard per-vCPU and per-GB-memory rate.
> - **FARGATE_SPOT**: Spot pricing. Tasks run on spare AWS capacity at significant discounts. However, AWS can terminate your task with a 2-minute warning when it needs the capacity back.
>
> Fargate Spot is ideal for workloads that are:
> - **Interruptible**: If the task is terminated, you can retry it.
> - **Not latency-sensitive**: A 2-minute shutdown plus retry time is acceptable.
> - **Batch processing**: One-off jobs rather than long-running services.
>
> Video processing in awsvideo is a perfect fit: each job is independent, can be retried if interrupted, and is not latency-sensitive (users do not wait synchronously for processing to complete).

#### Options Used
- `cluster_name = aws_ecs_cluster.main.name` — Associates this configuration with the main cluster.
- `capacity_providers = ["FARGATE_SPOT"]` — Lists the capacity providers available to the cluster. Only Fargate Spot is enabled, meaning all tasks in this cluster use spot pricing.
- `default_capacity_provider_strategy` — Defines the default strategy when launching tasks without specifying a capacity provider. `capacity_provider = "FARGATE_SPOT"` with `weight = 1` means 100% of tasks use Fargate Spot by default.

#### Options Not Used (and What They Do)
- Adding `"FARGATE"` to `capacity_providers` — Would enable on-demand Fargate as a fallback. You could then configure a mixed strategy: `weight = 3` for FARGATE_SPOT and `weight = 1` for FARGATE, meaning 75% spot and 25% on-demand. This provides a balance of cost savings and reliability.
- `base` in the strategy — Specifies a minimum number of tasks that must use a particular capacity provider. For example, `base = 1` on FARGATE ensures at least one task always runs on-demand, even if the rest use spot.

#### Why Doesn't AWS Do This Automatically?
The choice between on-demand and spot is a business decision that balances cost against reliability. AWS cannot know your application's tolerance for interruption. A real-time video streaming service needs on-demand; a batch transcoding pipeline is fine with spot. You make the tradeoff.

#### What If This Object Is Missing?
Without a capacity provider association, you must specify a launch type (`FARGATE` or `EC2`) for every task. The cluster would still work, but the default capacity provider strategy would not be set. Step Functions task launches would need an explicit `LaunchType` parameter.

---

### `resource "aws_cloudwatch_log_group" "media_processor"`
**File:** `infra/modules/ecs/main.tf`

#### What Is This?
A CloudWatch Logs log group that receives container output (stdout/stderr) from the media processor Fargate tasks. Every line your container writes to stdout or stderr is captured and stored in this log group. Without it, container logs disappear when the task stops.

#### Options Used
- `name = "/ecs/${var.project_name}-media-processor-${var.environment}"` — The log group name. The `/ecs/` prefix is a convention (not a requirement) that organizes ECS logs under a common namespace in CloudWatch.
- `retention_in_days = 14` — Logs are automatically deleted after 14 days. Without a retention policy, logs are retained indefinitely and you pay ongoing storage costs. 14 days is enough for debugging recent issues while controlling costs. The default is `0` (never expire).
- `tags = var.tags` — Standard tagging.

#### Options Not Used (and What They Do)
- `kms_key_id` — Encrypts log data at rest with a customer-managed KMS key. CloudWatch Logs encrypts data at rest by default using AWS-managed keys, but a customer-managed key gives you control over key rotation and access policies.
- `log_group_class` — Can be set to `STANDARD` (default) or `INFREQUENT_ACCESS`. Infrequent Access is 50% cheaper for storage but has higher query costs. Good for logs you rarely search.
- `skip_destroy` — If `true`, Terraform will not delete the log group when the resource is removed from the configuration. Useful for preserving logs when decommissioning infrastructure.

#### Why Doesn't AWS Do This Automatically?
CloudWatch Logs groups must be explicitly created because log storage has costs and security implications. Logs may contain sensitive data (PII, credentials, internal system details). AWS requires you to consciously decide where logs go, who can access them, how long they are retained, and whether they are encrypted.

#### What If This Object Is Missing?
The Fargate task definition references this log group in its `logConfiguration`. If the log group does not exist, there are two possible outcomes depending on the ECS task execution role's permissions: either the task fails to start (if the execution role lacks `logs:CreateLogGroup` permission), or the execution role creates the log group automatically (if it has that permission, which `AmazonECSTaskExecutionRolePolicy` grants). However, an auto-created log group has no retention policy, meaning logs accumulate forever.

---

### `data "aws_iam_policy_document" "ecs_assume"`
**File:** `infra/modules/ecs/main.tf`

#### What Is This?
A trust policy allowing the ECS Tasks service (`ecs-tasks.amazonaws.com`) to assume IAM roles. This is the ECS equivalent of the Lambda trust policy in the compute module. ECS tasks need two roles — the execution role (for pulling images and writing logs) and the task role (for application-level AWS access) — and both must trust the ECS tasks service principal.

---

### `resource "aws_iam_role" "task_execution"`
**File:** `infra/modules/ecs/main.tf`

#### What Is This?
The ECS task execution role. This role is used by the ECS agent (not your container code) to perform infrastructure operations: pulling the container image from ECR, writing container logs to CloudWatch, and retrieving secrets from Secrets Manager or SSM Parameter Store.

Think of it this way: the task execution role is for ECS infrastructure, while the task role (below) is for your application. The execution role pulls your Docker image; the task role is what your application code uses to call S3.

> **AWS Concept: ECS Execution Role vs. Task Role**
>
> ECS has a two-role model:
> - **Execution role** (`executionRoleArn`): Used by the ECS agent to manage the task's lifecycle. Permissions needed: pull images from ECR, write logs to CloudWatch, read secrets from Secrets Manager/SSM.
> - **Task role** (`taskRoleArn`): Used by your application code running inside the container. Permissions needed: whatever your application does (S3, DynamoDB, SQS, etc.).
>
> This separation exists because the ECS agent and your application have fundamentally different trust boundaries. The ECS agent is AWS-managed infrastructure; your application is your code. Merging these roles would give your application permissions to pull other container images or read other applications' secrets, violating least privilege.

#### Options Used
- `name = "${var.project_name}-ecs-exec-${var.environment}"` — Role name. The "exec" abbreviation indicates this is the execution role.
- `assume_role_policy = data.aws_iam_policy_document.ecs_assume.json` — Trust policy allowing ECS tasks to assume this role.
- `tags = var.tags` — Standard tagging.

---

### `resource "aws_iam_role_policy_attachment" "task_execution"`
**File:** `infra/modules/ecs/main.tf`

#### What Is This?
Attaches the AWS-managed `AmazonECSTaskExecutionRolePolicy` to the execution role. This managed policy grants permissions to pull images from any ECR repository in the account and write logs to any CloudWatch log group. It also includes permissions to read secrets from SSM Parameter Store and Secrets Manager (for container secrets).

#### Options Used
- `role = aws_iam_role.task_execution.name` — The execution role.
- `policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"` — The AWS-managed policy.

#### Options Not Used (and What They Do)
For tighter security, you could skip the managed policy and create a custom policy that only allows pulling from the specific ECR repository and writing to the specific log group. The managed policy is convenient but broader than strictly necessary.

---

### `resource "aws_iam_role" "task"`
**File:** `infra/modules/ecs/main.tf`

#### What Is This?
The ECS task role. Your application code inside the container uses this role's credentials (automatically injected by ECS via the task metadata endpoint) to interact with AWS services. In the awsvideo pipeline, the media processor container reads source video from S3, writes processed output to S3, and reports task completion to Step Functions.

---

### `resource "aws_iam_role_policy" "task"`
**File:** `infra/modules/ecs/main.tf`

#### What Is This?
An inline IAM policy granting the task role three permissions:

1. `s3:GetObject` on `${var.raw_bucket_arn}/*` — Read source video files from the raw bucket.
2. `s3:PutObject` on `${var.processed_bucket_arn}/*` — Write processed video files to the processed bucket.
3. `states:SendTaskSuccess` and `states:SendTaskFailure` on `*` — Report task completion or failure to Step Functions.

The Step Functions permissions use a wildcard resource (`*`) because at the time the task runs, it needs to report back to whichever Step Functions execution launched it. The execution ARN is dynamic and not known at infrastructure provisioning time. This is a common pattern with Step Functions callback tasks.

> **AWS Concept: Step Functions Callback Pattern**
>
> Step Functions supports a "callback" pattern where a state machine pauses and waits for an external process to report completion. The state machine generates a task token and passes it to the ECS task (via environment variables or container overrides). When the container finishes processing, it calls `SendTaskSuccess` or `SendTaskFailure` with the token. The state machine then resumes.
>
> This pattern is ideal for long-running processes that exceed Lambda's 15-minute timeout. The state machine can wait for hours or days for the callback. The ECS task does the heavy lifting and simply reports back when done.

#### What If This Object Is Missing?
Without this policy, the container starts but cannot read from S3 (cannot access source video), cannot write to S3 (cannot save processed output), and cannot report back to Step Functions (the state machine hangs until it times out). The container logs would show AccessDenied errors.

---

### `resource "aws_ecs_task_definition" "media_processor"`
**File:** `infra/modules/ecs/main.tf`

#### What Is This?
An ECS task definition is a blueprint for running containers. It specifies the Docker image, CPU and memory allocation, networking mode, IAM roles, environment variables, and logging configuration. When Step Functions launches a processing job, it tells ECS "run a task using this task definition" and optionally overrides specific parameters (like the input file path).

The task definition is versioned by AWS — every update creates a new revision number. The `arn` attribute includes the revision, while the `family` is the base name without a revision.

#### Options Used
- `family = "${var.project_name}-media-processor-${var.environment}"` — The task definition family name. All revisions of a task definition share the same family. ECS uses the family name plus revision number to identify specific versions.
- `requires_compatibilities = ["FARGATE"]` — Declares that this task definition is compatible with Fargate. ECS validates the configuration against Fargate requirements (e.g., `network_mode` must be `awsvpc`, certain CPU/memory combinations are required).
- `network_mode = "awsvpc"` — Each task gets its own Elastic Network Interface with a private IP address. This is the only network mode supported by Fargate. EC2 launch type also supports `bridge`, `host`, and `none` modes.
- `cpu = 2048` — CPU units allocated to the task. 2048 units equals 2 vCPUs. Fargate supports specific CPU/memory combinations: 256 (.25 vCPU), 512 (.5 vCPU), 1024 (1 vCPU), 2048 (2 vCPU), 4096 (4 vCPU), 8192 (8 vCPU), 16384 (16 vCPU). Video transcoding is CPU-intensive, so 2 vCPUs is a reasonable starting point.
- `memory = 4096` — Memory in MB. 4096 MB (4 GB). For 2048 CPU units, Fargate allows 4096 to 16384 MB. 4 GB provides enough memory for FFmpeg to process standard video files while keeping costs moderate.
- `execution_role_arn = aws_iam_role.task_execution.arn` — The role ECS uses for infrastructure operations (image pull, logging).
- `task_role_arn = aws_iam_role.task.arn` — The role the container application uses for AWS API calls.
- `tags = var.tags` — Standard tagging.
- `runtime_platform` — Specifies `LINUX` operating system and `X86_64` CPU architecture. This ensures the task runs on the correct compute infrastructure. If your Docker image is built for ARM (e.g., on an Apple Silicon Mac without cross-compilation), changing this to `ARM64` would be necessary.
- `container_definitions = jsonencode([...])` — The JSON array describing the containers in this task. This task runs a single container.

Within the container definition:
- `name = "media-processor"` — The container name. Used in logs and ECS API operations.
- `image = "${aws_ecr_repository.media_processor.repository_url}:latest"` — The Docker image to run. References the ECR repository created in this module. The `:latest` tag means "use the most recently pushed image." In production, you would typically use a specific image digest or semantic version tag for deterministic deployments.
- `essential = true` — If this container stops, the entire task stops. In multi-container tasks, you might have sidecar containers (logging agents, proxy) that are not essential.
- `environment` — A list of key-value pairs injected as environment variables into the container. `OUTPUT_BUCKET` tells the application where to write processed files. `AWS_REGION` tells the AWS SDK which region to use.
- `logConfiguration` — Configures the `awslogs` log driver, which sends container stdout/stderr to CloudWatch Logs. The options specify the log group, region, and stream prefix. Each task instance creates a log stream named `ecs/{container-name}/{task-id}`.

#### Options Not Used (and What They Do)
- `ephemeral_storage` — Additional storage beyond the default 20 GB. Fargate supports up to 200 GB. Video processing may need more temporary storage for large files. If your media processor handles 4K video, you might need 50-100 GB.
- `volumes` — EFS (Elastic File System) or bind mount volumes. Useful for sharing data between containers in a task or persisting data beyond the task's lifetime.
- `proxy_configuration` — Configures an App Mesh proxy sidecar for service mesh functionality. Advanced networking feature.
- `pid_mode` / `ipc_mode` — Linux namespace sharing options. Rarely needed for Fargate tasks.
- Container-level options not used:
  - `secrets` — Inject secrets from Secrets Manager or SSM Parameter Store. More secure than environment variables for sensitive data like API keys or database passwords.
  - `healthCheck` — Container health check command. ECS restarts unhealthy containers in services. Less relevant for one-off tasks.
  - `portMappings` — Expose container ports. Not needed because this container does not accept incoming network connections.
  - `mountPoints` — Mount volumes into the container filesystem.
  - `resourceRequirements` — Request GPU resources. Available on specific EC2 instance types, not Fargate.
  - `linuxParameters` — Low-level Linux configuration (capabilities, devices, shared memory size, tmpfs mounts).
  - `dependsOn` — Container startup ordering within a multi-container task.

#### Why Doesn't AWS Do This Automatically?
Task definitions are the most application-specific piece of ECS configuration. AWS cannot know your Docker image, CPU/memory requirements, environment variables, logging preferences, or networking needs. The task definition is essentially a contract between your application and the ECS runtime.

#### What If This Object Is Missing?
Without a task definition, Step Functions cannot launch ECS tasks. The `task_definition_arn` output would not exist, and the orchestration module would fail to plan. Video processing would be impossible — the system could accept uploads and validate files but could never transcode them.

#### Alternative Approaches
- **Lambda for processing**: For short videos (under 15 minutes of processing time) with modest memory needs (under 10 GB), Lambda is simpler and has no container management overhead.
- **AWS Batch with job definitions**: AWS Batch uses job definitions instead of task definitions. Batch handles job queuing, scheduling, and retry logic automatically, which is useful for high-volume batch processing.
- **EC2-backed ECS**: Use EC2 instances as the compute substrate instead of Fargate. More control over instance types (including GPU instances for hardware-accelerated transcoding) and potentially cheaper at scale, but you manage the instances.
- **AWS MediaConvert**: A fully managed video transcoding service. No containers, no infrastructure — just API calls. Better if your transcoding needs are standard (format conversion, resolution scaling). Less flexible for custom processing pipelines.

---

### `resource "aws_ecr_repository" "media_processor"`
**File:** `infra/modules/ecs/ecr.tf`

#### What Is This?
An Amazon ECR (Elastic Container Registry) repository that stores Docker images for the media processor container. ECR is a fully managed Docker registry — think of it as a private Docker Hub hosted in your AWS account. When ECS launches a Fargate task, it pulls the container image from this ECR repository.

#### Options Used
- `name = "${var.project_name}-media-processor-${var.environment}"` — The repository name. This becomes part of the image URI: `{account}.dkr.ecr.{region}.amazonaws.com/{name}:{tag}`.
- `image_tag_mutability = "MUTABLE"` — Allows pushing a new image with the same tag (e.g., overwriting `:latest`). This is convenient for development but risky for production because the same tag can point to different images over time. `IMMUTABLE` forces unique tags for every push, ensuring reproducible deployments.
- `force_delete = true` — Allows Terraform to delete the repository even if it contains images. Without this, Terraform would fail to destroy the repository because ECR protects non-empty repositories by default. Set to `true` for development convenience; in production, you might want the protection of `false` to prevent accidental image deletion.
- `tags = var.tags` — Standard tagging.
- `image_scanning_configuration` with `scan_on_push = true` — Automatically scans every pushed image for known security vulnerabilities (CVEs) in OS packages and application dependencies. Scan results appear in the ECR console and can trigger EventBridge events for automated alerting.

#### Options Not Used (and What They Do)
- `encryption_configuration` — By default, ECR uses AES-256 server-side encryption. You can switch to a customer-managed KMS key for tighter control over encryption key access and rotation.
- `image_tag_mutability = "IMMUTABLE"` — Prevents overwriting existing tags. Highly recommended for production to ensure that tag `:v1.2.3` always points to the same image.

#### Why Doesn't AWS Do This Automatically?
Container registries are opt-in because not every AWS customer uses containers. Even for container users, the choice of registry (ECR, Docker Hub, GitHub Container Registry, self-hosted) is a team decision. ECR charges for storage and data transfer, so AWS requires explicit creation.

#### What If This Object Is Missing?
Without the ECR repository, there is nowhere to push the media processor Docker image. The task definition references the repository URL, so `terraform plan` would fail with a reference error. Even if you hardcoded a different registry URL, the ECS execution role's managed policy only grants pull access to ECR repositories in the same account.

#### Alternative Approaches
- **Docker Hub**: Public or private Docker Hub repositories. Simpler for open-source projects but adds external dependency and potential rate limiting.
- **GitHub Container Registry (ghcr.io)**: Good for teams using GitHub Actions for CI/CD. Free for public images.
- **ECR Public**: AWS's public container registry. Free for public images, but not appropriate for private application images.
- **Self-hosted registry**: Running your own Docker registry on EC2. Maximum control but significant operational overhead.

---

### `resource "aws_ecr_lifecycle_policy" "media_processor"`
**File:** `infra/modules/ecs/ecr.tf`

#### What Is This?
An ECR lifecycle policy that automatically cleans up old container images. Without this, every `docker push` accumulates images in the repository, and storage costs grow indefinitely. This policy keeps the 5 most recent images and deletes everything older.

The policy is defined as JSON using `jsonencode()`, which is the required format for ECR lifecycle policies. The structure uses `rules` (an array), each with `rulePriority`, `selection` criteria, and an `action`.

#### Options Used
- `repository = aws_ecr_repository.media_processor.name` — The repository this policy applies to.
- `policy = jsonencode({...})` — The lifecycle rules as JSON.
  - `rulePriority = 1` — Rules are evaluated in priority order. With only one rule, this is straightforward.
  - `description = "Keep last 5 images"` — Human-readable description.
  - `selection.tagStatus = "any"` — Applies to all images regardless of whether they are tagged or untagged.
  - `selection.countType = "imageCountMoreThan"` — Triggers when the total image count exceeds the threshold.
  - `selection.countNumber = 5` — Keep 5 images, delete the rest.
  - `action.type = "expire"` — Delete matching images.

#### Options Not Used (and What They Do)
- `countType = "sinceImagePushed"` — Delete images older than a specified number of days. Useful for time-based retention (e.g., delete images older than 30 days).
- `tagStatus = "tagged"` with `tagPrefixList` — Apply the rule only to images with specific tag prefixes. Useful for cleaning up development builds (tagged `dev-*`) while preserving release builds (tagged `v*`).
- `tagStatus = "untagged"` — Target only untagged images (image manifests left behind when tags are overwritten). Common housekeeping rule.
- Multiple rules — You can combine rules: "keep last 3 release images, keep last 10 dev images, delete all untagged images older than 1 day."

#### Why Doesn't AWS Do This Automatically?
ECR does not auto-delete images because deletion is destructive and irreversible. An image that seems old might be the exact version running in production. Automatic deletion without explicit policy would be dangerous. AWS requires you to define what "old" and "unnecessary" mean for your workflow.

#### What If This Object Is Missing?
Without the lifecycle policy, the repository accumulates images indefinitely. Each image is typically 100 MB to several GB for media processing containers. Over months, storage costs add up. More practically, the repository becomes cluttered with old images, making it harder to identify the current version. This is a cost and hygiene issue, not a functionality issue — the system works fine without it.

---

### Outputs

**File:** `infra/modules/ecs/outputs.tf`

The ECS module exposes five outputs:

- `cluster_arn` — The ECS cluster ARN, referenced by the orchestration module when launching tasks. Step Functions needs the cluster ARN to specify where to run the ECS task.
- `task_definition_arn` — The task definition ARN including the revision number. Step Functions uses this to know which container configuration to launch.
- `task_execution_role_arn` — Exposed for reference and for any additional policy attachments that might be needed in the root module.
- `task_role_arn` — Exposed for reference. Useful if the orchestration module needs to grant additional permissions to the task role.
- `ecr_repository_url` — The full ECR repository URL (e.g., `123456789.dkr.ecr.us-east-1.amazonaws.com/awsvideo-media-processor-dev`). Used by CI/CD pipelines to push Docker images and by developers for manual image builds.

> **Terraform Concept: Output Design for Module Composition**
>
> Well-designed module outputs anticipate what consuming modules need. The ECS module outputs ARNs (for IAM and service integration), URLs (for Docker operations), and role identifiers (for permission extension). This allows the orchestration module to wire everything together without reaching into the ECS module's internals.
>
> A common anti-pattern is outputting entire resource objects. While tempting (`output "cluster" { value = aws_ecs_cluster.main }`), this exposes internal implementation details and creates tight coupling. If you refactor the module's internals, consumers break. By outputting specific attributes (ARN, URL, name), you create a stable API that can survive internal refactoring.
---

# Section 10: CDN Module (`infra/modules/cdn/`)

> **Terraform Concept Spotlight: Resource Policies and Cross-Service Authorization**
>
> In AWS, services do not automatically trust each other. When CloudFront needs to read objects from an S3 bucket, you must establish a chain of trust through **resource policies**. A resource policy is a JSON document attached to an AWS resource (like an S3 bucket) that declares who is allowed to do what. This is the inverse of IAM role policies: instead of saying "this identity can access that resource," a resource policy says "this resource allows access from that identity."
>
> In Terraform, this means you often create resources in a specific dependency order: first the bucket, then the CloudFront distribution (which needs the bucket's domain name), then the bucket policy (which needs the distribution's ARN to lock access down). Terraform figures out this ordering automatically through **implicit dependencies** --- when one resource references another's attribute, Terraform knows it must create the referenced resource first.
>
> The pattern you will see in this module is the modern replacement for the older "Origin Access Identity" (OAI) approach. Origin Access Control (OAC) uses SigV4 signing, which is more secure and supports additional S3 features like SSE-KMS encryption. If you encounter OAI in older codebases, understand that OAC is the recommended path forward.

---

### `aws_s3_bucket.frontend`
**File:** `infra/modules/cdn/main.tf`

#### What Is This?

Amazon S3 (Simple Storage Service) is an object storage service. This resource creates the S3 bucket that holds the compiled frontend application --- the HTML, CSS, JavaScript, and image files that make up the web interface users interact with in their browsers.

In the awsvideo architecture, the frontend is a single-page application (SPA). After the build process compiles the React/Vue/Angular app into static files, those files are uploaded to this bucket. Users never access this bucket directly; instead, CloudFront serves the files from edge locations around the world.

This resource demonstrates Terraform's **string interpolation** for generating unique bucket names. S3 bucket names are globally unique across all AWS accounts, so including the project name and environment ensures no collisions.

#### Options Used

- `bucket = "${var.project_name}-frontend-${var.environment}"` --- Sets the bucket name explicitly using string interpolation. Without this, AWS would generate a random name like `terraform-20240115123456789000000001`, which is unusable for humans. The pattern of `{project}-{purpose}-{env}` makes it immediately clear what this bucket is for when browsing the AWS console or reading CloudTrail logs.

- `force_destroy = true` --- Allows Terraform to delete the bucket even when it contains objects. By default, S3 refuses to delete a non-empty bucket, which means `terraform destroy` would fail with an error like `BucketNotEmpty: The bucket you tried to delete is not empty`. Setting this to `true` tells the AWS provider to empty the bucket first, then delete it. This is appropriate for frontend assets that can always be rebuilt from source code, but you would never set this on a bucket containing user uploads or data that cannot be regenerated.

- `tags = var.tags` --- Applies the standard set of tags passed down from the root module. Tags propagate to the bucket and appear in AWS Cost Explorer, making it possible to track how much this bucket costs per environment.

#### Options Not Used (and What They Do)

- `bucket_prefix` --- Instead of setting an exact bucket name, you can provide a prefix and let Terraform append a random suffix. This is useful when you need guaranteed uniqueness without worrying about name collisions, but it produces names that are harder to remember and reference in deployment scripts.

- `object_lock_enabled` --- Enables S3 Object Lock, which prevents objects from being deleted or overwritten for a retention period. This is critical for compliance workloads (financial records, healthcare data) but completely unnecessary for frontend assets that change on every deployment.

- `acceleration_status` --- Enables S3 Transfer Acceleration, which uses CloudFront's edge network to speed up uploads to the bucket. Since this bucket is written to only during deployments (not by end users), and CloudFront is already handling reads, transfer acceleration would add cost with no benefit.

#### Why Doesn't AWS Do This Automatically?

S3 buckets are a foundational primitive. AWS cannot know whether you want a bucket for a website, for data lake storage, for backups, or for application logs. Each use case demands different configurations for versioning, encryption, lifecycle rules, and access patterns. AWS provides the raw building block; you configure it for your purpose.

#### What If This Object Is Missing?

Without this bucket, there is nowhere to store the frontend application. The CloudFront distribution would have no origin to pull content from, resulting in 502 or 503 errors for every request. The CI/CD pipeline would fail at the deployment step when it tries to sync files to a bucket that does not exist. Every downstream resource in this module --- the public access block, the bucket policy, and the CloudFront origin configuration --- would also fail because they all reference this bucket.

#### Alternative Approaches

- **AWS Amplify Hosting** --- A managed service that handles the S3 bucket, CloudFront distribution, and CI/CD pipeline as a single unit. Less control, but far less configuration. Suitable for teams that do not need fine-grained CDN tuning.
- **Nginx on EC2/ECS** --- Serve static files from a web server. This was the standard before S3+CloudFront became the norm. It requires managing servers, scaling, and patching, with no edge caching unless you add a CDN in front anyway.
- **GitHub Pages or Netlify** --- Third-party hosting platforms. Simpler, but you lose control over the CDN configuration and cannot integrate tightly with your AWS backend.

---

### `aws_s3_bucket_public_access_block.frontend`
**File:** `infra/modules/cdn/main.tf`

#### What Is This?

The S3 Public Access Block is a safety mechanism that prevents the bucket from ever being made publicly accessible, regardless of what bucket policies or ACLs someone might apply in the future. Think of it as a master switch that overrides any attempt to make the bucket public.

In the awsvideo architecture, this is essential because the frontend bucket should only be accessible through CloudFront. If someone accidentally applied a public bucket policy, this block would prevent it from taking effect. The only path to the content is CloudFront's Origin Access Control, which signs every request to S3 using SigV4.

> **AWS Concept: Defense in Depth**
>
> AWS provides multiple layers of access control for S3. You have IAM policies, bucket policies, ACLs, and public access blocks. The public access block is the outermost layer --- it can override everything else. This is an example of the "defense in depth" security principle: even if one layer is misconfigured, another layer catches the mistake. In production systems, you should always enable all four settings on buckets that should not be public.

#### Options Used

- `bucket = aws_s3_bucket.frontend.id` --- Associates this public access block with the frontend bucket. This is an implicit dependency: Terraform knows to create the bucket before applying this block. The `.id` attribute returns the bucket name, which S3 uses as the identifier.

- `block_public_acls = true` --- Rejects any PUT request that includes a public ACL. If a deployment script accidentally tried to upload a file with `--acl public-read`, the request would be denied with an `AccessDenied` error.

- `block_public_policy = true` --- Prevents applying any bucket policy that would grant public access. If someone tried to add a `"Principal": "*"` statement to the bucket policy, S3 would reject the policy entirely.

- `ignore_public_acls = true` --- Even if public ACLs already exist on objects (perhaps from before this block was enabled), S3 ignores them and treats all objects as private.

- `restrict_public_buckets = true` --- Restricts access to the bucket to only AWS service principals and authorized users. Cross-account access through public policies is blocked.

#### Options Not Used (and What They Do)

There are no additional options. This resource has exactly four boolean settings, and all four are enabled. This is the maximum-security configuration and the one AWS recommends for all buckets that should not be public.

#### Why Doesn't AWS Do This Automatically?

As of April 2023, AWS does enable the public access block by default on new buckets. However, Terraform explicitly sets these values for two reasons: (1) to be declarative about the intended configuration rather than relying on defaults that could change, and (2) to ensure that `terraform plan` shows the exact state, making security audits straightforward. If AWS changed the default, your Terraform code would still enforce the correct setting.

#### What If This Object Is Missing?

The bucket would still work, and CloudFront would still serve content. However, you lose a critical safety net. A misconfigured bucket policy or a careless `aws s3api put-object-acl` command could expose your frontend assets (and potentially sensitive configuration baked into the JavaScript bundle) to the entire internet without going through CloudFront. This means bypassing any CloudFront-level protections like WAF rules, geographic restrictions, or signed URLs you might add later.

#### Alternative Approaches

- **S3 Account-Level Public Access Block** --- Instead of setting this per-bucket, you can set it at the AWS account level to block public access on every bucket in the account. This is a good additional safeguard but should not replace per-bucket settings, because the account-level block can be removed by an administrator, and you want your Terraform state to reflect the intended per-bucket configuration.

---

### `aws_cloudfront_origin_access_control.frontend`
**File:** `infra/modules/cdn/main.tf`

#### What Is This?

Origin Access Control (OAC) is a CloudFront feature that securely connects a CloudFront distribution to an S3 bucket. When CloudFront needs to fetch an object from S3, it signs the request using AWS Signature Version 4 (SigV4). The S3 bucket policy then verifies this signature to ensure the request genuinely came from this specific CloudFront distribution.

In the awsvideo architecture, OAC is the mechanism that makes the "private bucket, public CDN" pattern work. Users request `https://d1234abcdef.cloudfront.net/index.html`, CloudFront checks its cache, and if the object is not cached, it sends a signed request to S3 to retrieve it. The bucket policy only accepts requests signed by this specific distribution.

> **Terraform Concept: Resources That Are Pure Configuration**
>
> Not every Terraform resource maps to a running piece of infrastructure. `aws_cloudfront_origin_access_control` is a configuration object --- it defines a set of signing rules that CloudFront will use. It does not run, does not cost money, and does not process data. It exists solely to be referenced by the `aws_cloudfront_distribution` resource. You will encounter many such "glue" resources in Terraform, especially in IAM (policies, roles, role-policy attachments) and networking (route table associations, security group rules).

#### Options Used

- `name = "${var.project_name}-frontend-${var.environment}"` --- A human-readable name for the OAC. This appears in the CloudFront console and API responses. Following the same naming convention as other resources keeps the AWS console navigable.

- `origin_access_control_origin_type = "s3"` --- Specifies that this OAC is for an S3 origin. OAC also supports `mediastore` and `lambda` origin types, each with different signing behaviors. S3 is by far the most common.

- `signing_behavior = "always"` --- CloudFront signs every request to the origin. The alternative is `"never"` (no signing, used when the origin is publicly accessible) or `"no-override"` (only sign if the viewer request did not include an `Authorization` header). For a private S3 bucket, `"always"` is the only correct choice.

- `signing_protocol = "sigv4"` --- Uses AWS Signature Version 4 for request signing. This is currently the only supported protocol for OAC, but the option exists for forward compatibility if AWS introduces new signing methods.

#### Options Not Used (and What They Do)

- `description` --- A free-text description field. Useful for documentation in the AWS console but not functionally significant. In a Terraform-managed codebase, the `.tf` files serve as the documentation.

#### Why Doesn't AWS Do This Automatically?

CloudFront supports many origin types: S3 buckets, ALBs, API Gateways, custom HTTP servers, and even other CloudFront distributions. AWS cannot assume that every S3 origin should use signed requests. Some S3 buckets are intentionally public (open data sets, public assets). The explicit OAC configuration lets you declare your security intent.

#### What If This Object Is Missing?

Without an OAC, the CloudFront distribution has no way to authenticate its requests to S3. Since the bucket has public access blocked, every request from CloudFront to S3 would receive a `403 Forbidden` response. Users would see a CloudFront error page (or a blank page) instead of the frontend application.

#### Alternative Approaches

- **Origin Access Identity (OAI)** --- The predecessor to OAC. OAI creates a special CloudFront identity that gets listed in S3 bucket policies. OAI is simpler but does not support SigV4, SSE-KMS encryption, or S3 bucket policies that use conditions like `aws:SourceArn`. AWS recommends migrating from OAI to OAC.
- **Public S3 Bucket with Static Website Hosting** --- You could make the bucket public and enable S3's built-in static website hosting. CloudFront would connect to it as a custom origin (HTTP endpoint) rather than an S3 origin. This works but sacrifices the security benefits of a private bucket and does not support OAC signing.

---

### `aws_cloudfront_distribution.frontend`
**File:** `infra/modules/cdn/main.tf`

#### What Is This?

Amazon CloudFront is a Content Delivery Network (CDN). A CloudFront distribution is a configuration that tells CloudFront where to fetch your content (the "origin"), how to cache it, and how to serve it to users. CloudFront has edge locations in over 400 cities worldwide. When a user in Tokyo requests your website, they connect to a nearby edge location rather than crossing the ocean to reach your S3 bucket in us-east-1.

In the awsvideo architecture, this distribution serves the entire frontend application. It handles HTTPS termination, compresses responses with gzip/brotli, caches static assets at edge locations, and routes all requests to the S3 origin. The custom error responses make single-page application routing work by returning `index.html` for any path the browser requests.

> **AWS Concept: CloudFront Price Classes**
>
> CloudFront edge locations are grouped into price classes based on geography. `PriceClass_100` includes only the cheapest regions: North America and Europe. `PriceClass_200` adds Asia, Middle East, and Africa. `PriceClass_All` includes every edge location, including South America and Oceania, which are the most expensive. Choosing a lower price class means users in excluded regions will be routed to the nearest included edge location, adding latency but reducing cost. For a development or internal tool, `PriceClass_100` is a sensible starting point.

#### Options Used

- `enabled = true` --- Activates the distribution. Setting this to `false` disables it without deleting it, which is useful for maintenance windows or incident response. A disabled distribution returns `403` for all requests.

- `default_root_object = "index.html"` --- When a user requests the root URL (e.g., `https://d1234.cloudfront.net/`), CloudFront serves `index.html` from S3 instead of returning a directory listing or error. This only applies to the root path; it does not affect subpaths like `/about`.

- `price_class = "PriceClass_100"` --- Limits distribution to North America and Europe edge locations. Keeps costs low for a project that does not need global coverage. Changing this to `PriceClass_All` at a later stage is a non-disruptive operation.

- `tags = var.tags` --- Standard tagging for cost allocation and resource identification.

- `origin` block --- Defines where CloudFront fetches content:
  - `domain_name = aws_s3_bucket.frontend.bucket_regional_domain_name` --- Uses the bucket's regional domain name (e.g., `my-bucket.s3.us-east-1.amazonaws.com`) rather than the global domain (`my-bucket.s3.amazonaws.com`). The regional endpoint avoids temporary redirect issues that can occur with the global endpoint when the bucket is in a region other than us-east-1.
  - `origin_id = "s3"` --- An arbitrary identifier for this origin, used to reference it from cache behaviors. Since this distribution has only one origin, a simple name suffices. Multi-origin distributions might use `"s3-static"` and `"api-backend"`.
  - `origin_access_control_id = aws_cloudfront_origin_access_control.frontend.id` --- Links the OAC to this origin, enabling SigV4 request signing.

- `default_cache_behavior` block --- Controls how CloudFront handles requests that do not match any other cache behavior (and since no other behaviors are defined, this handles all requests):
  - `target_origin_id = "s3"` --- Routes requests to the origin with id `"s3"`.
  - `viewer_protocol_policy = "redirect-to-https"` --- If a user makes an HTTP request, CloudFront responds with a `301` redirect to the HTTPS version. The alternatives are `"allow-all"` (serve both HTTP and HTTPS, insecure) and `"https-only"` (return `403` for HTTP requests instead of redirecting, which can break bookmarks and links).
  - `allowed_methods = ["GET", "HEAD"]` --- This distribution only accepts read requests. POST, PUT, DELETE, and other methods are rejected. For a static frontend, there is no reason to allow write methods.
  - `cached_methods = ["GET", "HEAD"]` --- Only GET and HEAD responses are cached. This is the default and the only sensible choice for a static site.
  - `compress = true` --- CloudFront automatically compresses responses using gzip or brotli if the viewer's request includes an `Accept-Encoding` header. This typically reduces JavaScript and CSS file sizes by 60-80%, dramatically improving load times.
  - `forwarded_values` block --- Controls what parts of the viewer's request are forwarded to the origin and used as cache keys:
    - `query_string = false` --- Query strings are stripped before forwarding to S3 and are not part of the cache key. This means `?v=1` and `?v=2` serve the same cached content. For a static site where query strings are only used for cache busting in HTML references, this is correct.
    - `cookies { forward = "none" }` --- No cookies are forwarded to S3 (S3 does not use cookies) and cookies are not part of the cache key. This maximizes cache hit rates.

- `custom_error_response` blocks (two of them) --- This is where single-page application (SPA) routing is handled:
  - For `error_code = 403` and `error_code = 404`, CloudFront returns `index.html` with a `200` status code instead of the error page. When a user navigates to `/videos/123` and refreshes the page, S3 returns a 404 because there is no file at that path. CloudFront intercepts this 404, serves `index.html` instead, and the SPA's client-side router takes over to render the correct page.

- `restrictions` block:
  - `geo_restriction { restriction_type = "none" }` --- No geographic restrictions. The distribution is available worldwide (within the price class). You could use `"whitelist"` or `"blacklist"` with a list of country codes to restrict access.

- `viewer_certificate` block:
  - `cloudfront_default_certificate = true` --- Uses the `*.cloudfront.net` SSL certificate provided by AWS. This means the site is available at `https://d1234abcdef.cloudfront.net`. For a custom domain like `app.example.com`, you would instead specify an ACM certificate ARN and configure CNAME aliases.

#### Options Not Used (and What They Do)

- `aliases` --- A list of custom domain names (CNAMEs) for the distribution. Without this, the distribution is only accessible at its `cloudfront.net` domain. Adding an alias like `["app.example.com"]` requires a matching ACM certificate.

- `web_acl_id` --- Associates an AWS WAF (Web Application Firewall) Web ACL with the distribution. WAF can block malicious requests, rate-limit by IP, or enforce geographic restrictions with more granularity than CloudFront's built-in geo restriction. Adding a WAF is a common production hardening step.

- `logging_config` --- Sends access logs to an S3 bucket. Each log line includes the viewer's IP, the requested URL, the HTTP status code, cache hit/miss, and timing information. Useful for analytics and troubleshooting but adds S3 storage costs.

- `ordered_cache_behavior` --- Additional cache behaviors that match specific path patterns. For example, you might cache `/assets/*` for a year but cache `/index.html` for only 5 minutes. The awsvideo frontend relies on filename hashing (e.g., `main.a1b2c3.js`) for cache busting, so a single cache behavior is sufficient.

- `custom_header` inside the `origin` block --- Adds custom headers to every request CloudFront sends to the origin. Sometimes used to pass a shared secret that the origin can verify, providing an additional layer of authentication beyond OAC.

- `response_headers_policy_id` --- Attaches a response headers policy to add security headers like `Content-Security-Policy`, `X-Frame-Options`, or `Strict-Transport-Security` to every response. This is a production best practice that is commonly added after initial deployment.

- `default_ttl`, `min_ttl`, `max_ttl` inside the cache behavior --- Fine-grained control over how long CloudFront caches objects. When not specified, CloudFront respects the `Cache-Control` and `Expires` headers from the origin. Since S3 objects can have metadata set during upload, the deployment pipeline can control caching per file type.

#### Why Doesn't AWS Do This Automatically?

A CDN is a complex piece of infrastructure with hundreds of configuration options that depend entirely on your application. A video streaming site needs different cache behaviors than an API gateway or a static documentation site. AWS provides CloudFront as a general-purpose CDN; you configure it for your specific use case.

#### What If This Object Is Missing?

Without the CloudFront distribution, there is no public-facing endpoint for the frontend. The S3 bucket is private (all public access is blocked), so users have no way to reach the application. You would need to either make the bucket public (a security downgrade) or access the files through the AWS console. The entire frontend deployment pipeline depends on this distribution's ID for cache invalidation after deploys.

#### Alternative Approaches

- **S3 Static Website Hosting** --- S3 can serve websites directly without CloudFront, but you lose edge caching, HTTPS on custom domains, compression, and WAF integration. Only appropriate for internal tools where latency and security are not concerns.
- **AWS Global Accelerator** --- Provides a similar global network but is designed for dynamic content routed to ALBs or EC2 instances, not static content from S3.
- **Third-party CDNs (Cloudflare, Fastly, Akamai)** --- Viable alternatives with different pricing models and feature sets. Using a non-AWS CDN with an S3 origin requires making the bucket public or using pre-signed URLs, since OAC is CloudFront-specific.

---

### `aws_s3_bucket_policy.frontend`
**File:** `infra/modules/cdn/main.tf`

#### What Is This?

An S3 bucket policy is a resource-based IAM policy attached directly to a bucket. It defines who can perform which actions on the bucket and its objects. Unlike IAM policies (which are attached to users, groups, or roles and say "this identity can access these resources"), bucket policies are attached to the resource itself and say "these identities can access this resource."

In the awsvideo architecture, this bucket policy is the crucial link that allows CloudFront to read objects from the private bucket. It grants `s3:GetObject` permission to the CloudFront service principal, but only when the request comes from this specific CloudFront distribution (verified by the `AWS:SourceArn` condition).

> **Terraform Concept: `jsonencode()` for Policy Documents**
>
> Terraform provides two ways to create IAM/S3 policy documents:
>
> 1. **`jsonencode()`** --- Takes an HCL map/list structure and converts it to JSON. This is what the CDN module uses. It is concise and readable, but Terraform treats the entire policy as an opaque string, so it cannot validate the policy structure or detect conflicts.
>
> 2. **`data "aws_iam_policy_document"`** --- A Terraform data source that generates policy JSON from HCL blocks. This is what the orchestration module uses for assume-role policies. It provides better validation, supports merging multiple policy documents, and produces cleaner diffs in `terraform plan`. The trade-off is more verbose syntax.
>
> Both approaches produce identical JSON. Teams should pick one and use it consistently. The awsvideo codebase uses both, which is common in real-world projects --- `jsonencode()` for simpler policies and `data.aws_iam_policy_document` for assume-role policies where Terraform's validation is more valuable.

#### Options Used

- `bucket = aws_s3_bucket.frontend.id` --- Attaches this policy to the frontend bucket. This creates an implicit dependency ensuring the bucket exists before the policy is applied.

- `policy = jsonencode({...})` --- The policy document itself:
  - `Version = "2012-10-17"` --- The IAM policy language version. Always use `"2012-10-17"` (the current version). The only other value is `"2008-10-17"`, which lacks features like policy variables and conditions.
  - `Statement` --- An array of permission statements. This policy has exactly one:
    - `Effect = "Allow"` --- Grants permission (as opposed to `"Deny"`, which explicitly blocks).
    - `Principal = { Service = "cloudfront.amazonaws.com" }` --- The entity being granted permission is the CloudFront service itself. This is not a specific IAM user or role; it is the AWS service principal for CloudFront.
    - `Action = "s3:GetObject"` --- The only permitted action is reading objects. CloudFront cannot list the bucket, delete objects, or modify anything. This follows the principle of least privilege.
    - `Resource = "${aws_s3_bucket.frontend.arn}/*"` --- The permission applies to all objects in the bucket (the `/*` suffix). Without the wildcard, the permission would apply to the bucket itself, not the objects inside it. This is a common source of confusion in S3 policies.
    - `Condition` block --- The most important part of this policy. `StringEquals` on `"AWS:SourceArn"` ensures that only requests originating from this specific CloudFront distribution are allowed. Without this condition, any CloudFront distribution in any AWS account could read from this bucket (since the principal is the CloudFront service, not a specific distribution).

#### Options Not Used (and What They Do)

- Additional `Statement` entries --- You could add statements for other purposes: allowing a CI/CD role to upload files (`s3:PutObject`), allowing CloudFront to list objects (`s3:ListBucket`), or denying access from specific IP ranges. Each statement is evaluated independently, and an explicit `Deny` always wins over an `Allow`.

- `Condition` with `StringLike` --- For more flexible matching. You could use wildcards in the ARN to allow multiple distributions, though this weakens the security posture.

- `NotPrincipal`, `NotAction`, `NotResource` --- Inverse matching for advanced deny policies. For example, a `Deny` with `NotPrincipal` can ensure that only specific entities can ever access the bucket, regardless of other policies.

#### Why Doesn't AWS Do This Automatically?

When you create an OAC and attach it to a CloudFront distribution, AWS tells you in the console: "You must update your S3 bucket policy." CloudFront and S3 are separate services with separate permission models. CloudFront's OAC handles the request-signing side, but S3 needs to be told to accept those signed requests. This two-sided authorization is a fundamental pattern in AWS: both the caller and the target must agree to the interaction.

#### What If This Object Is Missing?

CloudFront would send properly signed SigV4 requests to S3, but S3 would reject every request with `403 Forbidden` because no policy grants CloudFront permission to read objects. Users would see a CloudFront error page. This is one of the most common mistakes when setting up CloudFront+S3: creating the OAC and distribution but forgetting the bucket policy.

#### Alternative Approaches

- **`data "aws_iam_policy_document"` instead of `jsonencode()`** --- As discussed above, using the Terraform data source provides better validation and cleaner plan output. The equivalent data source would define the statement, principal, action, resource, and condition as separate HCL blocks.
- **IAM Role-Based Access** --- Instead of a resource policy on S3, you could give CloudFront an IAM role with S3 read permissions. However, CloudFront's S3 origin integration does not work this way; it uses OAC and bucket policies by design.

---

### `output.frontend_bucket_name`
**File:** `infra/modules/cdn/outputs.tf`

#### What Is This?

This output exposes the S3 bucket name so that other modules and deployment scripts can reference it. In the awsvideo architecture, the CI/CD pipeline needs this value to run `aws s3 sync` to upload the compiled frontend files to the correct bucket.

#### Options Used

- `value = aws_s3_bucket.frontend.bucket` --- Returns the bucket name string (e.g., `awsvideo-frontend-dev`). This is functionally the same as `.id` for S3 buckets.

#### What If This Object Is Missing?

Any module or script that references this output would fail. The CI/CD pipeline would not know which bucket to deploy to. You would need to hardcode the bucket name or look it up through the AWS CLI.

---

### `output.cloudfront_distribution_id`
**File:** `infra/modules/cdn/outputs.tf`

#### What Is This?

This output exposes the CloudFront distribution ID (e.g., `E1234567890ABC`). The distribution ID is needed for cache invalidation during deployments. After uploading new files to S3, the deployment pipeline runs `aws cloudfront create-invalidation --distribution-id <ID> --paths "/*"` to purge the old files from CloudFront's edge caches.

#### Options Used

- `value = aws_cloudfront_distribution.frontend.id` --- The CloudFront distribution ID, a unique alphanumeric string assigned by AWS.

#### What If This Object Is Missing?

Deployments would succeed (files would be uploaded to S3) but users would continue seeing the old version until CloudFront's cache naturally expires. Depending on the cache TTL, this could be minutes or days.

---

### `output.cloudfront_domain_name`
**File:** `infra/modules/cdn/outputs.tf`

#### What Is This?

This output exposes the CloudFront domain name (e.g., `d1234abcdef.cloudfront.net`). This is the URL where the frontend application is accessible. It is typically displayed at the end of `terraform apply` so developers know where to find the deployed application.

#### Options Used

- `value = aws_cloudfront_distribution.frontend.domain_name` --- The `*.cloudfront.net` domain name assigned to this distribution.

#### What If This Object Is Missing?

Developers would need to look up the distribution domain name in the AWS console or via the CLI. Not a functional problem, but an inconvenience that slows down development workflows.

---
---

# Section 11: Orchestration Module (`infra/modules/orchestration/`)

> **Terraform Concept Spotlight: `locals` for Complex JSON Structures and the `merge()` Function**
>
> Terraform's `locals` block lets you define named values that are computed once and reused throughout your module. They are the Terraform equivalent of local variables in a programming language. Unlike `variable` blocks, locals are not exposed as inputs --- they are internal to the module.
>
> The orchestration module pushes `locals` to an extreme: it defines the entire AWS Step Functions state machine as an HCL data structure, then converts it to JSON with `jsonencode()`. This is a powerful pattern because it lets you use Terraform functions within the structure. The key function here is `merge()`, which takes two or more maps and combines them into one. If the same key exists in multiple maps, the last map wins.
>
> Consider the `update_status_task` local. It defines a base configuration for a Lambda-invoking Step Functions task. Then, each state that updates a status uses `merge(local.update_status_task, { ... })` to combine the base with state-specific overrides (like the `Parameters` and `Next` fields). This is the same concept as class inheritance or object spread in programming languages, applied to infrastructure configuration. Without `merge()`, the `update_status_task` boilerplate would be duplicated five times across SetValidating, SetTranscoding, SetGeneratingThumbnails, SetComplete, and JobFailed --- about 60 lines of repetition.
>
> One subtlety: `merge()` only works one level deep. It replaces top-level keys, it does not recursively merge nested maps. So when the merged object overrides `Parameters`, it replaces the entire `Parameters` map from the base, not just the fields within it. This is intentional --- each status update state needs different parameters.

---

### `aws_cloudwatch_log_group.sfn`
**File:** `infra/modules/orchestration/main.tf`

#### What Is This?

Amazon CloudWatch Logs is AWS's centralized logging service. A log group is a container for log streams, which in turn contain the actual log entries. This resource creates a log group specifically for the Step Functions state machine, capturing every execution event: state transitions, input/output data, errors, and retries.

In the awsvideo architecture, this log group is essential for debugging the media processing pipeline. When a video upload fails, engineers can examine the execution logs to see exactly which state failed, what input it received, and what error was thrown.

#### Options Used

- `name = "/states/${var.project_name}-media-workflow-${var.environment}"` --- The log group name follows the `/states/` prefix convention that AWS recommends for Step Functions logs. The hierarchical naming with `/` separators creates a navigable folder-like structure in the CloudWatch console.

- `retention_in_days = 14` --- Log entries are automatically deleted after 14 days. Without this setting, logs are retained forever, accumulating storage costs indefinitely. Fourteen days provides enough history for debugging recent issues while keeping costs manageable. Production environments might use 30 or 90 days; compliance-sensitive environments might use 365 or more.

- `tags = var.tags` --- Standard tagging for cost allocation.

#### Options Not Used (and What They Do)

- `kms_key_id` --- Encrypts log data at rest using a customer-managed KMS key. By default, CloudWatch Logs uses AWS-managed encryption (SSE), which is sufficient for most use cases. Customer-managed keys are required when you need to control key rotation, grant cross-account access to logs, or meet specific compliance requirements.

- `skip_destroy` --- When set to `true`, Terraform removes the log group from state but does not delete it from AWS. Useful when you want to preserve logs even after tearing down infrastructure.

- `log_group_class` --- Can be set to `INFREQUENT_ACCESS` for log groups that are written frequently but rarely queried. This reduces storage costs by about 50% but charges per query. For a debugging-focused log group, standard access is more appropriate.

#### Why Doesn't AWS Do This Automatically?

Step Functions can optionally log to CloudWatch, but it does not create log groups automatically. This is because logging captures potentially sensitive data (the input and output of every state, which in this case includes S3 keys, job IDs, and error messages). AWS requires you to explicitly opt in to logging and specify where logs should go, what level of detail to capture, and how long to retain them.

#### What If This Object Is Missing?

The Step Functions state machine would still run, but the `logging_configuration` block on the state machine resource would fail because it references this log group's ARN. If you also removed the logging configuration, the state machine would work but produce no execution logs. Debugging failures would require inspecting the Step Functions console's execution history, which is limited to 90 days and does not integrate with CloudWatch alarms or metrics filters.

#### Alternative Approaches

- **Step Functions execution history without CloudWatch** --- Step Functions stores execution history for 90 days by default. For simple workflows, this might be sufficient without additional CloudWatch logging.
- **Logging to S3 via CloudWatch subscription filter** --- For long-term archival, you can stream CloudWatch Logs to S3 using a subscription filter. This is cheaper for storage but slower for queries.

---

### `data.aws_iam_policy_document.sfn_assume`
**File:** `infra/modules/orchestration/main.tf`

#### What Is This?

This is a Terraform **data source**, not a resource. It does not create anything in AWS; it generates a JSON policy document locally. The `aws_iam_policy_document` data source is a structured way to build IAM policies in HCL rather than writing raw JSON.

This specific policy document is an **assume role policy** (also called a trust policy). It defines who is allowed to assume the IAM role that Step Functions will use. The policy says: "The AWS Step Functions service (`states.amazonaws.com`) is allowed to call `sts:AssumeRole` to obtain temporary credentials for this role."

> **AWS Concept: The AssumeRole Chain**
>
> When Step Functions executes your state machine, it needs AWS credentials to invoke Lambda functions, run ECS tasks, and publish to SNS. The process works like this:
>
> 1. Step Functions calls `sts:AssumeRole` with the role ARN specified in the state machine configuration.
> 2. AWS STS checks the role's trust policy (the assume role policy) to verify that `states.amazonaws.com` is listed as a trusted principal.
> 3. If allowed, STS returns temporary credentials (an access key, secret key, and session token) that expire after a set duration.
> 4. Step Functions uses these temporary credentials to make API calls on behalf of your state machine.
>
> This is why every AWS service that "does things" needs two policies: a trust policy (who can assume the role) and a permissions policy (what the role can do). The trust policy is the gatekeeper; the permissions policy is the keychain.

#### Options Used

- `statement` block:
  - `actions = ["sts:AssumeRole"]` --- The only action allowed is `AssumeRole`. This is standard for all trust policies.
  - `principals` block:
    - `type = "Service"` --- The principal is an AWS service, not a user or account.
    - `identifiers = ["states.amazonaws.com"]` --- The Step Functions service. This identifier is the same regardless of region or account.

#### Options Not Used (and What They Do)

- `condition` block --- You could restrict when the service can assume the role. For example, a condition on `aws:SourceArn` would limit assumption to a specific state machine. This is a security hardening step (called the "confused deputy" mitigation) that prevents other state machines in your account from using this role.

- Multiple `statement` blocks --- You could allow multiple services to assume the same role. This is generally discouraged because it violates the principle of least privilege.

#### Why Doesn't AWS Do This Automatically?

IAM is the foundation of all AWS security. Every permission must be explicitly granted. AWS does not create roles or trust policies automatically because it cannot know which services should be trusted in your specific architecture. A role with an overly broad trust policy is a security vulnerability.

#### What If This Object Is Missing?

Since this is a data source (not a resource), nothing would be "missing" in AWS. However, the `aws_iam_role.sfn` resource that references `data.aws_iam_policy_document.sfn_assume.json` would fail during `terraform plan` with an unresolved reference error.

#### Alternative Approaches

- **Inline JSON with `jsonencode()`** --- You could write the assume role policy as `assume_role_policy = jsonencode({ ... })` directly on the role resource. The `aws_iam_policy_document` data source is preferred for assume role policies because it validates the structure and produces cleaner diffs in `terraform plan`.

---

### `aws_iam_role.sfn`
**File:** `infra/modules/orchestration/main.tf`

#### What Is This?

An IAM role is an identity with specific permissions that AWS services (or users) can assume to perform actions. This role is the identity that the Step Functions state machine operates under. When the state machine invokes a Lambda function, runs an ECS task, or publishes to SNS, it does so using the permissions granted to this role.

In the awsvideo architecture, this role is the single point of authorization for the entire media processing pipeline. It needs permissions to invoke three Lambda functions (validator, thumbnail generator, status updater), run ECS tasks, pass roles to ECS, publish to SNS, and write logs.

#### Options Used

- `name = "${var.project_name}-sfn-${var.environment}"` --- Explicit role name following the project naming convention. IAM role names are unique within an AWS account (but not globally).

- `assume_role_policy = data.aws_iam_policy_document.sfn_assume.json` --- The trust policy generated by the data source above. The `.json` attribute returns the rendered JSON string.

- `tags = var.tags` --- Standard tagging.

#### Options Not Used (and What They Do)

- `max_session_duration` --- How long temporary credentials obtained by assuming this role remain valid. Defaults to 1 hour (3600 seconds), maximum 12 hours. Step Functions manages its own credential refresh, so the default is fine.

- `permissions_boundary` --- An IAM policy that acts as a ceiling on the role's permissions. Even if the role's permission policy allows an action, the permissions boundary must also allow it. Used in organizations where a central team wants to limit what individual teams can grant to their roles.

- `path` --- An organizational path for the role (e.g., `/application/media/`). Useful for large organizations that use IAM paths to organize roles and apply path-based policies.

- `inline_policy` block --- An alternative to creating a separate `aws_iam_role_policy` resource. Terraform supports defining inline policies directly on the role resource, but using a separate resource makes it easier to manage multiple policies independently.

#### Why Doesn't AWS Do This Automatically?

The principle of least privilege requires that every role be explicitly scoped to exactly the permissions it needs. AWS cannot know what your state machine will do or which resources it will access. Creating a role with broad permissions would be a security risk.

#### What If This Object Is Missing?

The `aws_sfn_state_machine.media_workflow` resource would fail because it requires a `role_arn`. Without a role, Step Functions has no permissions to do anything, and the state machine cannot be created.

#### Alternative Approaches

- **Service-linked roles** --- Some AWS services provide pre-configured roles that you do not manage. Step Functions does not offer a service-linked role, so a custom role is required.

---

### `aws_iam_role_policy.sfn`
**File:** `infra/modules/orchestration/main.tf`

#### What Is This?

This is an inline IAM policy attached directly to the Step Functions role. While the trust policy (assume role) defines who can use the role, this permissions policy defines what the role can do. It is the keychain that grants specific permissions for each AWS service the state machine interacts with.

In the awsvideo architecture, this policy is a detailed manifest of every action the state machine needs to perform, organized by service.

> **Terraform Concept: Inline Policies vs. Managed Policies**
>
> AWS IAM supports two types of policies on roles:
>
> - **Inline policies** (via `aws_iam_role_policy`) are embedded directly in the role. They have a 1:1 relationship with the role and are deleted when the role is deleted. They are ideal when a policy is specific to a single role.
>
> - **Managed policies** (via `aws_iam_policy` + `aws_iam_role_policy_attachment`) are standalone resources that can be attached to multiple roles. They are ideal for shared permission sets like "read-only access to S3."
>
> The awsvideo codebase uses inline policies because each role's permissions are unique to that role. There is no permission set that needs to be shared across roles.

#### Options Used

- `name = "${var.project_name}-sfn-${var.environment}"` --- The policy name. Must be unique within the role.

- `role = aws_iam_role.sfn.id` --- Attaches this policy to the Step Functions role.

- `policy = jsonencode({...})` --- The permissions, broken into five statements:

  - **Lambda:InvokeFunction** --- Allows the state machine to invoke the validator, thumbnail, and status update Lambda functions. The `Resource` is an array of the three specific function ARNs. This is least-privilege: the state machine cannot invoke any other Lambda function in the account.

  - **ECS:RunTask** --- Allows running ECS tasks, but only the specific task definition used by the media processor. This prevents the state machine from launching arbitrary containers.

  - **IAM:PassRole** --- When Step Functions launches an ECS task, it must "pass" the task's execution role and task role to ECS. AWS requires explicit `iam:PassRole` permission for this because passing a role is effectively delegating your permissions. Without this, a malicious state machine could escalate privileges by passing an admin role to a container.

  - **SNS:Publish** --- Allows publishing messages to the notification topic. The Resource is the specific topic ARN, not a wildcard.

  - **Logs** --- Allows the state machine to write execution logs to CloudWatch. The `Resource = "*"` is required by AWS because Step Functions needs to manage log delivery resources at the account level, not just the specific log group. This is one of the cases where AWS's API design forces a broader permission than you would ideally want.

#### Options Not Used (and What They Do)

- `Condition` blocks on individual statements --- You could add conditions like `aws:SourceArn` to further restrict when permissions apply. For example, you could ensure that `ecs:RunTask` is only allowed when called from a specific state machine ARN.

- Separate `aws_iam_role_policy` resources per statement --- Instead of one policy with five statements, you could create five policies, each with one statement. This makes it easier to add or remove individual permissions but increases the number of Terraform resources to manage.

#### Why Doesn't AWS Do This Automatically?

Every permission in AWS is deny-by-default. A newly created IAM role can do nothing until you explicitly grant permissions. This is a fundamental security design: administrators must consciously decide what each identity can do.

#### What If This Object Is Missing?

The Step Functions state machine would be created and could be triggered, but every state transition that calls an AWS service would fail with `AccessDeniedException`. The state machine would immediately enter the Catch/FailState path because it cannot invoke Lambda, run ECS tasks, or publish to SNS.

#### Alternative Approaches

- **AWS-managed policies** --- AWS provides pre-built policies like `AWSLambdaFullAccess` and `AmazonECS_FullAccess`. These are convenient but violate least privilege because they grant access to all resources of that type, not just the ones your state machine uses.
- **Separate managed policies** --- Create individual `aws_iam_policy` resources for each permission set and attach them to the role. More modular but more verbose.

---

### `data.aws_iam_policy_document.eventbridge_assume`
**File:** `infra/modules/orchestration/main.tf`

#### What Is This?

This data source generates the trust policy for the EventBridge role. It follows the exact same pattern as the Step Functions trust policy, but the trusted service is `events.amazonaws.com` (Amazon EventBridge, formerly CloudWatch Events).

EventBridge needs its own IAM role because it must call `states:StartExecution` on the Step Functions state machine when an S3 upload event occurs. Just as Step Functions needs a role to invoke Lambda, EventBridge needs a role to start state machine executions.

#### Options Used

- Identical structure to `data.aws_iam_policy_document.sfn_assume`, with `identifiers = ["events.amazonaws.com"]` instead of `["states.amazonaws.com"]`.

#### Why Doesn't AWS Do This Automatically?

Same reason as above: IAM requires explicit trust relationships. EventBridge is one of the most powerful services in AWS --- it can react to nearly any event and trigger nearly any action. AWS does not automatically trust it to trigger arbitrary resources because that would be a security risk.

#### What If This Object Is Missing?

The `aws_iam_role.eventbridge` resource would fail to create because it depends on this data source for its assume role policy.

---

### `aws_iam_role.eventbridge`
**File:** `infra/modules/orchestration/main.tf`

#### What Is This?

This IAM role gives EventBridge permission to start Step Functions executions. It is a single-purpose role: the only thing it can do is start the media workflow state machine.

In the awsvideo architecture, this role is part of the event-driven trigger chain: S3 upload -> EventBridge rule -> EventBridge assumes this role -> EventBridge calls `states:StartExecution` -> State machine begins processing.

#### Options Used

- `name = "${var.project_name}-eb-sfn-${var.environment}"` --- The "eb-sfn" prefix makes it clear this role bridges EventBridge to Step Functions.
- `assume_role_policy = data.aws_iam_policy_document.eventbridge_assume.json` --- Trust policy allowing EventBridge to assume this role.
- `tags = var.tags` --- Standard tagging.

#### Options Not Used (and What They Do)

Same as `aws_iam_role.sfn` above.

#### What If This Object Is Missing?

The EventBridge target would fail to start the state machine because it has no credentials to call the Step Functions API. S3 uploads would complete successfully, the EventBridge rule would match the event, but the target execution would fail with an IAM error. These failures appear in the EventBridge dead-letter queue (if configured) or are silently dropped (if not).

---

### `aws_iam_role_policy.eventbridge`
**File:** `infra/modules/orchestration/main.tf`

#### What Is This?

The permissions policy for the EventBridge role. It grants exactly one permission: starting executions of the media workflow state machine.

#### Options Used

- `name = "${var.project_name}-eb-sfn-${var.environment}"` --- Policy name matching the role.
- `role = aws_iam_role.eventbridge.id` --- Attached to the EventBridge role.
- `policy = jsonencode({...})` --- A single statement allowing `states:StartExecution` on the specific state machine ARN.

#### Options Not Used (and What They Do)

- Additional `states:*` actions --- `states:StopExecution`, `states:DescribeExecution`, etc. EventBridge only needs to start executions; it does not need to monitor or cancel them.

#### Why Doesn't AWS Do This Automatically?

Again, least privilege. EventBridge can target dozens of AWS services. AWS cannot assume which services any given EventBridge rule should be allowed to invoke.

#### What If This Object Is Missing?

The role exists but has no permissions. EventBridge assumes the role successfully but the `states:StartExecution` call is denied. The effect is the same as if the role were missing: uploads trigger the rule but the state machine never starts.

---

### `aws_cloudwatch_event_rule.s3_upload`
**File:** `infra/modules/orchestration/main.tf`

#### What Is This?

An EventBridge rule defines a pattern that matches incoming events. When an event matches the pattern, EventBridge routes it to one or more targets. This rule watches for S3 "Object Created" events from the raw uploads bucket.

In the awsvideo architecture, this is the entry point for the entire media processing pipeline. When a user uploads a video through the API, the video lands in the raw S3 bucket. S3 emits an "Object Created" event to EventBridge, this rule matches it, and the Step Functions workflow begins.

> **AWS Concept: EventBridge vs. S3 Event Notifications**
>
> S3 can send event notifications in two ways:
>
> 1. **S3 Event Notifications** (the older approach) --- Configured on the bucket itself, sending events directly to SNS, SQS, or Lambda. Simple but limited: you get one destination per event type, no filtering on object key patterns, and no dead-letter queue.
>
> 2. **EventBridge integration** (the modern approach) --- S3 sends all events to EventBridge, where you define rules with rich filtering and multiple targets. This is what the awsvideo codebase uses. It requires enabling EventBridge notifications on the S3 bucket (done in the storage module, not shown here), but provides more flexibility and better observability.
>
> The EventBridge approach is preferred for new projects because it decouples the event source (S3) from the event consumer (Step Functions) and supports sophisticated event routing.

#### Options Used

- `name = "${var.project_name}-s3-upload-${var.environment}"` --- Human-readable rule name.
- `tags = var.tags` --- Standard tagging.
- `event_pattern = jsonencode({...})` --- The matching criteria:
  - `source = ["aws.s3"]` --- Only match events from S3.
  - `detail-type = ["Object Created"]` --- Only match object creation events (not deletions, restores, or lifecycle transitions).
  - `detail.bucket.name = [var.raw_bucket_name]` --- Only match events from the raw uploads bucket. This prevents the rule from triggering on uploads to the processed bucket, frontend bucket, or any other bucket in the account.

#### Options Not Used (and What They Do)

- `schedule_expression` --- Instead of matching events, you can trigger the rule on a schedule (e.g., `rate(5 minutes)` or `cron(0 12 * * ? *)`). This is for periodic tasks, not event-driven workflows.

- `description` --- A human-readable description shown in the EventBridge console.

- `is_enabled` --- Defaults to `true`. Set to `false` to disable the rule without deleting it, which is useful for temporarily pausing the pipeline during maintenance.

- `event_bus_name` --- Which event bus to listen on. Defaults to the `"default"` bus, which receives all AWS service events. Custom event buses are used for application-to-application event routing.

- More specific `detail` filtering --- You could filter on `detail.object.key` to only match specific file extensions (e.g., `.mp4`, `.mov`) or specific key prefixes. The awsvideo pipeline handles format validation in the Step Functions workflow instead, which provides better error reporting.

#### Why Doesn't AWS Do This Automatically?

EventBridge handles millions of events per second across all AWS services. Creating rules automatically would be impossible because AWS cannot know which events you care about or what you want to happen when they occur. The rule is the mechanism by which you declare your interest in a specific event pattern.

#### What If This Object Is Missing?

S3 uploads would complete successfully, and EventBridge would still receive the events, but no rule would match them. The events would be silently discarded. Videos would sit in the raw bucket indefinitely without being processed. This is a silent failure --- no errors appear anywhere because there is nothing expecting these events.

#### Alternative Approaches

- **S3 Event Notifications to Lambda** --- The Lambda function would then start the Step Functions execution. This adds an intermediate Lambda invocation but gives you a place to add preprocessing or filtering logic.
- **S3 Event Notifications to SQS + Lambda consumer** --- Adds a queue between S3 and the processing pipeline, providing buffering and replay capability for high-volume workloads.

---

### `aws_cloudwatch_event_target.sfn`
**File:** `infra/modules/orchestration/main.tf`

#### What Is This?

An EventBridge target defines what happens when a rule matches an event. This target starts a Step Functions execution, passing the S3 bucket name and object key from the event as input to the state machine.

In the awsvideo architecture, this is the bridge between "a file was uploaded" and "start processing it." The `input_transformer` extracts just the fields the state machine needs from the full EventBridge event (which contains dozens of fields including account ID, region, event time, and other metadata).

> **Terraform Concept: Heredoc Strings**
>
> The `input_template` uses a heredoc string (`<<-EOF ... EOF`). The `<<-` variant (with the dash) strips leading whitespace from each line, aligning the template with the surrounding code. Without the dash (`<<EOF`), every space of indentation in the Terraform file would appear in the output string. This is important because the template produces JSON that Step Functions parses --- extraneous whitespace would not cause errors but would make debugging harder.

> **AWS Concept: EventBridge Input Transformers**
>
> The `input_transformer` has two parts:
>
> 1. **`input_paths`** --- A map of variable names to JSONPath expressions that extract values from the event. `"$.detail.bucket.name"` reaches into the event JSON to pull out the bucket name. These extracted values become variables that can be referenced in the template.
>
> 2. **`input_template`** --- A template string that constructs the output using the extracted variables. Variables are referenced with angle brackets: `<bucket>` and `<key>`. The output of this template becomes the input to the Step Functions execution.
>
> Without the input transformer, the entire EventBridge event (dozens of fields) would be passed as input to the state machine. The transformer filters this down to just `bucket` and `sourceKey`, which is all the state machine needs.

#### Options Used

- `rule = aws_cloudwatch_event_rule.s3_upload.name` --- Associates this target with the S3 upload rule.
- `arn = aws_sfn_state_machine.media_workflow.arn` --- The target is the Step Functions state machine.
- `role_arn = aws_iam_role.eventbridge.arn` --- The role EventBridge assumes to call `states:StartExecution`.
- `input_transformer` block --- Transforms the raw EventBridge event into a clean input for the state machine:
  - `input_paths` --- Extracts `bucket` from `$.detail.bucket.name` and `key` from `$.detail.object.key`.
  - `input_template` --- Produces `{"bucket": "my-bucket", "sourceKey": "uploads/video.mp4"}`.

#### Options Not Used (and What They Do)

- `dead_letter_config` --- Sends failed invocations to an SQS queue. Without this, if EventBridge cannot start the state machine (IAM error, throttling, service outage), the event is lost. Adding a dead-letter queue is a production best practice that ensures no uploads are silently dropped.

- `retry_policy` --- Configures how many times EventBridge retries failed deliveries and for how long. Defaults to retrying for 24 hours with exponential backoff. Customizing this lets you fail faster or persist longer.

- `input` --- A static JSON string to use as the target input instead of the event. Cannot be used together with `input_transformer`.

- `target_id` --- A unique identifier for the target within the rule. If not specified, Terraform generates one. Useful when a single rule has multiple targets.

#### Why Doesn't AWS Do This Automatically?

A single EventBridge rule can have up to five targets, each potentially a different AWS service with different input requirements. AWS cannot assume what input format each target expects or what role to use for invocation.

#### What If This Object Is Missing?

The EventBridge rule would match S3 upload events but have nothing to do with them. Events would be matched and then discarded because there are no targets. The effect is the same as a missing rule: uploads are not processed.

---

### `locals.ecs_network_config`
**File:** `infra/modules/orchestration/main.tf`

#### What Is This?

This local value defines the networking configuration for ECS Fargate tasks launched by the state machine. Fargate tasks run in a VPC and need subnet and security group assignments.

In the awsvideo architecture, the media processing container runs on Fargate and needs network access to download videos from S3 and upload processed files. The `AssignPublicIp = "ENABLED"` setting gives the container a public IP address, which is necessary for internet access when running in public subnets without a NAT Gateway.

> **AWS Concept: Fargate Networking**
>
> Fargate tasks use "awsvpc" networking mode, where each task gets its own Elastic Network Interface (ENI) with a private IP address in your VPC. To access the internet (needed for pulling container images from ECR, accessing S3 via public endpoints, etc.), the task needs either:
>
> 1. A **public IP** in a public subnet (what this configuration uses) --- simpler, cheaper, but the container is directly addressable from the internet (the security group controls what traffic is allowed).
> 2. A **NAT Gateway** in a private subnet --- more secure because the container has no public IP, but NAT Gateways cost ~$32/month per AZ plus data processing charges.
>
> The awsvideo codebase uses public IPs to avoid NAT Gateway costs, which is a reasonable trade-off for a non-production workload. The security groups restrict inbound traffic to prevent unwanted connections.

Note the capitalized key names (`AwsvpcConfiguration`, `Subnets`, `SecurityGroups`, `AssignPublicIp`). These are not Terraform conventions; they are the exact key names expected by the Step Functions / ECS API. When Terraform converts this HCL map to JSON via `jsonencode()`, the capitalization is preserved, producing the JSON that the ECS API expects.

#### What If This Object Is Missing?

The `Transcode` state in the state machine definition references `local.ecs_network_config`. If the local were missing, `terraform plan` would fail with an error about an undefined reference. The state machine definition would be incomplete, and the entire module would fail to apply.

---

### `locals.update_status_task`
**File:** `infra/modules/orchestration/main.tf`

#### What Is This?

This local defines a base template for a "status update" Step Functions task. Five states in the state machine (SetValidating, SetTranscoding, SetGeneratingThumbnails, SetComplete, JobFailed) all follow the same pattern: invoke the update-status Lambda function with a job ID and a status string. Instead of duplicating this configuration five times, the base template is defined once and merged with state-specific overrides.

> **Terraform Concept: DRY with `merge()`**
>
> The `merge()` function is Terraform's primary tool for avoiding repetition in map structures. Consider how this local is used:
>
> ```hcl
> SetValidating = merge(local.update_status_task, {
>   Parameters = { ... }
>   Next = "Validate"
> })
> ```
>
> The base `update_status_task` defines `Type = "Task"`, `Resource = "arn:aws:states:::lambda:invoke"`, and default `Parameters`. The merge overlays the state-specific `Parameters` (completely replacing the base `Parameters` because merge is shallow) and adds `Next`. The result is a complete state definition with no duplicated boilerplate.
>
> The `ResultPath = null` in the base template is worth noting. In Step Functions, `ResultPath = null` means "discard the task's output and pass the original input unchanged to the next state." This is correct for status updates because the update-status Lambda's return value is not needed by subsequent states --- they need the original job data (job ID, bucket, source key) to continue processing.

#### What If This Object Is Missing?

Every `merge(local.update_status_task, { ... })` call would fail. You would need to inline the full task definition in each of the five states, resulting in approximately 60 additional lines of duplicated HCL.

---

### `locals.state_machine_definition`
**File:** `infra/modules/orchestration/main.tf`

#### What Is This?

This is the entire AWS Step Functions state machine definition, written as an HCL map that will be converted to JSON by `jsonencode()`. Step Functions uses Amazon States Language (ASL), a JSON-based language for defining state machines. By writing the definition in HCL, you get access to Terraform variables, locals, and functions, which would not be available in a raw JSON file.

This is the heart of the awsvideo media processing pipeline. It defines the complete workflow: validate the upload, transcode the video, generate thumbnails, update status at each step, handle errors, and send notifications on completion.

> **Terraform Concept: Encoding HCL as JSON for AWS Services**
>
> Many AWS services accept JSON configuration: Step Functions (state machine definitions), EventBridge (event patterns), IAM (policies), API Gateway (OpenAPI specs), and more. Terraform gives you two options:
>
> 1. **Inline HCL with `jsonencode()`** --- What this module does. The definition lives in the same `.tf` file as the rest of the infrastructure. You can use Terraform variables and functions within the structure. The downside is that HCL syntax highlighting and validation do not understand ASL, so IDE support is limited.
>
> 2. **External JSON file with `file()` or `templatefile()`** --- Store the state machine definition in a separate `.json` file (or `.json.tpl` for templates). This gives you ASL-aware IDE plugins like the AWS Toolkit's Step Functions visualizer. The downside is that you need `templatefile()` to inject Terraform variables, which uses a different interpolation syntax (`${var_name}` in the template file) and cannot use Terraform functions.
>
> The inline approach is better when the definition heavily references Terraform resources (ARNs, names, IDs), as this one does. The external file approach is better for very large state machines or when non-Terraform developers need to edit the workflow.

> **AWS Concept: Amazon States Language (ASL) and JSONPath**
>
> Throughout this state machine definition, you will see a distinctive pattern: keys ending in `.$` with values starting with `$.`. This is ASL's JSONPath syntax for dynamic values:
>
> - `"jobId.$" = "$.sourceKey"` means: "Set the `jobId` field in the output to the value of `sourceKey` from the input." The `.$` suffix on the key tells Step Functions that the value is a JSONPath expression, not a literal string.
>
> - `"Value.$" = "$$.Task.Token"` uses `$$` to reference the **context object**, which contains metadata about the execution. `$$.Task.Token` is the task token for callback-based integrations (more on this in the Transcode state).
>
> Without the `.$` suffix, Step Functions would treat `"$.sourceKey"` as a literal string, not a path expression. This is a common source of bugs when writing ASL by hand.

The state machine follows this flow:

1. **SetValidating** --- Update status to "VALIDATING"
2. **Validate** --- Run the validator Lambda to check the file format and extract metadata
3. **SetTranscoding** --- Update status to "TRANSCODING"
4. **Transcode** --- Run the FFmpeg container on Fargate to transcode the video
5. **SetGeneratingThumbnails** --- Update status to "GENERATING_THUMBNAILS"
6. **GenerateThumbnails** --- Run the thumbnail Lambda to extract frames
7. **SetComplete** --- Update status to "COMPLETE" with output file paths
8. **NotifyComplete** --- Publish a completion message to SNS
9. **JobSucceeded** --- Terminal success state

Error handling: Any failure in Validate, Transcode, or GenerateThumbnails is caught and routed to **JobFailed** (which updates the status to "FAILED") and then to **FailState** (the terminal failure state).

Let's examine the key states individually.

#### State: SetValidating

```hcl
SetValidating = merge(local.update_status_task, {
  Parameters = {
    FunctionName = var.update_status_lambda_arn
    Payload = {
      "jobId.$"     = "$.sourceKey"
      status        = "VALIDATING"
      extractJobId  = true
    }
  }
  Next = "Validate"
})
```

This is the first state, as indicated by `StartAt = "SetValidating"`. It merges the base `update_status_task` template with state-specific parameters. The `extractJobId = true` flag tells the Lambda function to parse the job ID from the S3 key (which follows a convention like `{jobId}/original.mp4`). The `"jobId.$" = "$.sourceKey"` uses JSONPath to pass the source key from the input.

#### State: Validate

This state invokes the validator Lambda, which checks the uploaded file's format, codec, resolution, and other metadata. Several ASL features are demonstrated:

- **`ResultSelector`** --- Reshapes the Lambda output before passing it to the next state. Lambda invocations return a wrapper object with `Payload`, `StatusCode`, etc. `ResultSelector` extracts just the fields from `$.Payload` that downstream states need. Without this, every subsequent state would need to navigate the Lambda response wrapper.

- **`Retry`** --- Automatically retries the task if it fails with `States.TaskFailed`. `IntervalSeconds = 5` waits 5 seconds before retrying, and `MaxAttempts = 1` allows one retry (two total attempts). This handles transient failures like Lambda cold starts or temporary network issues.

- **`Catch`** --- If all retries are exhausted, `Catch` prevents the execution from failing immediately. Instead, it captures the error in `$.error` (via `ResultPath = "$.error"`) and transitions to `FailState`. This allows the state machine to perform cleanup (updating status to "FAILED") before terminating.

#### State: Transcode

This is the most complex state and demonstrates the **waitForTaskToken** integration pattern.

> **AWS Concept: waitForTaskToken (Callback Pattern)**
>
> Most Step Functions integrations are synchronous: Step Functions calls an API, waits for the response, and moves to the next state. But ECS tasks can run for minutes or hours, and Step Functions cannot hold an API connection open that long.
>
> The `waitForTaskToken` pattern works differently:
>
> 1. Step Functions generates a unique **task token** and passes it to the ECS task via the `$$.Task.Token` context variable.
> 2. Step Functions pauses the execution and waits.
> 3. The ECS task does its work (transcoding the video).
> 4. When finished, the ECS task calls `SendTaskSuccess` (or `SendTaskFailure`) with the task token and the result.
> 5. Step Functions resumes the execution with the result.
>
> This decouples the execution from the task's runtime. The state machine can wait for hours without consuming resources. The task token is passed via the `TASK_TOKEN` environment variable in the container overrides.

The `Overrides.ContainerOverrides` section injects environment variables into the Fargate task:

- `TASK_TOKEN` --- The Step Functions callback token (`$$.Task.Token`).
- `JOB_ID` --- The job identifier for tracking.
- `SOURCE_KEY` --- The S3 key of the uploaded video.
- `SOURCE_BUCKET` --- The S3 bucket containing the video.

The Retry configuration is more aggressive for ECS: `IntervalSeconds = 30` (ECS tasks take time to start) and `MaxAttempts = 2` (three total attempts). The Catch block routes failures to `JobFailed` instead of directly to `FailState`, ensuring the status is updated to "FAILED" before the execution terminates.

`ResultSelector` extracts the transcoding outputs (job ID, frame key for thumbnails, output file paths) from the task's `SendTaskSuccess` response. `ResultPath = "$.transcode"` stores these results under a `transcode` key in the state data, preserving the original input alongside the new results. This is important because subsequent states need both the original job data and the transcoding results.

#### State: GenerateThumbnails

This state invokes the thumbnail Lambda with the frame key extracted by the transcoder. Note how it reaches into the nested `$.transcode.jobId` and `$.transcode.frameKey` paths --- these were placed there by the Transcode state's `ResultPath = "$.transcode"`.

`ResultPath = "$.thumbnailResult"` adds the thumbnail outputs to the state data without overwriting existing fields. At this point, the state data contains the original input, the transcode results under `$.transcode`, and the thumbnail results under `$.thumbnailResult`.

#### State: SetComplete

This state demonstrates the richest use of the merge pattern. It overrides `Parameters` with a payload that pulls data from multiple levels of the state data:

- `"jobId.$" = "$.jobId"` --- Original job ID from early in the pipeline.
- `"outputs.$" = "$.transcode.outputs"` --- Transcoded file paths from the Transcode state.
- `"frameKey.$" = "$.transcode.frameKey"` --- Frame key from the Transcode state.
- `"thumbnails.$" = "$.thumbnailResult.Payload.outputs"` --- Thumbnail file paths from the GenerateThumbnails Lambda response (note the `.Payload` because `ResultSelector` was not used on this state).

#### State: NotifyComplete

This state uses the `arn:aws:states:::sns:publish` resource, which is a Step Functions **service integration** for SNS. Instead of invoking a Lambda function that publishes to SNS, Step Functions calls the SNS API directly. This is more efficient (no Lambda invocation cost or cold start) and simpler.

#### State: JobFailed

This state uses the same merge pattern to update the status to "FAILED" and include the error reason from `$.error.Cause`. After updating the status, it transitions to `FailState`, which terminates the execution with an error. The separation between `JobFailed` (a Task state that updates the database) and `FailState` (a Fail state that marks the execution as failed) is necessary because Step Functions Fail states cannot invoke services --- they only set the execution status.

#### State: FailState

A terminal state of type `Fail`. It sets the execution status to "Failed" in the Step Functions console and includes a static error message. Any monitoring or alerting configured on Step Functions execution failures will trigger when this state is reached.

#### Alternative Approaches

- **External JSON file** --- Store the ASL definition in a separate `.asl.json` file and load it with `templatefile()`. Better IDE support for ASL but loses Terraform function access.
- **AWS CDK** --- AWS CDK provides a high-level Step Functions construct library that generates ASL from programming language code (TypeScript, Python, etc.). This provides compile-time validation and a more natural programming model, but introduces a build step and the CDK framework dependency.
- **AWS Step Functions Workflow Studio** --- A visual drag-and-drop editor in the AWS console. Good for prototyping but not suitable for infrastructure-as-code workflows.

---

### `aws_sfn_state_machine.media_workflow`
**File:** `infra/modules/orchestration/main.tf`

#### What Is This?

This is the AWS Step Functions state machine resource itself. While `locals.state_machine_definition` defines what the state machine does (the workflow logic), this resource creates the actual state machine in AWS and configures its runtime properties: the IAM role, the type, and the logging configuration.

In the awsvideo architecture, this state machine is the backbone of the media processing pipeline. Every video upload triggers an execution of this state machine, which orchestrates the complete processing workflow from validation through transcoding to thumbnail generation and notification.

> **AWS Concept: Standard vs. Express State Machines**
>
> Step Functions offers two types:
>
> - **Standard** (used here) --- Executions can last up to one year, support all integration patterns (including `waitForTaskToken`), and provide full execution history. Priced per state transition (~$0.025 per 1,000 transitions). Best for long-running, low-volume workflows like media processing.
>
> - **Express** --- Executions can last up to 5 minutes, do not support `waitForTaskToken`, and have limited execution history. Priced by execution duration and memory (~$1.00 per million 100ms executions). Best for high-volume, short-duration workloads like API request processing.
>
> The awsvideo pipeline uses Standard because video transcoding can take minutes to hours and relies on `waitForTaskToken` for the ECS integration.

#### Options Used

- `name = "${var.project_name}-media-workflow-${var.environment}"` --- The state machine name shown in the Step Functions console and used in ARN construction.

- `role_arn = aws_iam_role.sfn.arn` --- The IAM role the state machine assumes when executing. This role must have permissions for every AWS API call the state machine makes (Lambda invoke, ECS run task, SNS publish, etc.).

- `type = "STANDARD"` --- Creates a Standard state machine. See the concept box above for the comparison with Express.

- `tags = var.tags` --- Standard tagging.

- `definition = jsonencode(local.state_machine_definition)` --- Converts the entire HCL state machine definition to JSON and passes it as the ASL definition. This is where the `locals` block pays off: one function call turns the entire nested HCL structure into valid ASL JSON.

- `logging_configuration` block:
  - `log_destination = "${aws_cloudwatch_log_group.sfn.arn}:*"` --- Sends logs to the CloudWatch log group created earlier. The `:*` suffix is required by Step Functions to indicate that logs should go to all log streams within the group.
  - `include_execution_data = true` --- Includes the input and output of each state in the logs. This is invaluable for debugging ("what data did the Validate state receive?") but can increase log volume and may expose sensitive data if your workflow processes PII.
  - `level = "ALL"` --- Logs every event: state entered, state exited, task started, task succeeded, task failed, execution started, execution succeeded, execution failed. Other options are `"ERROR"` (only failures), `"FATAL"` (only execution-level failures), and `"OFF"` (no logging).

#### Options Not Used (and What They Do)

- `tracing_configuration` --- Enables AWS X-Ray tracing for the state machine. X-Ray provides a visual trace of each execution, showing timing for each state and downstream service call. Adds ~$5/million traces but is powerful for performance optimization.

- `publish` and `version_description` --- Step Functions supports versioning and aliases, similar to Lambda. Publishing creates an immutable version that can be referenced by an alias. This enables blue/green deployments of state machine changes, where the alias points to the new version only after testing.

- `encryption_configuration` --- Encrypts execution data at rest using a customer-managed KMS key. By default, Step Functions uses AWS-managed encryption.

#### Why Doesn't AWS Do This Automatically?

A state machine is a user-defined workflow. AWS provides the execution engine; you provide the workflow definition, permissions, and configuration. There is no default workflow because every application's orchestration needs are different.

#### What If This Object Is Missing?

Without the state machine, there is nothing for EventBridge to trigger. Video uploads would land in S3 and never be processed. The EventBridge target would fail because the state machine ARN does not exist. The entire media processing pipeline is inoperative.

#### Alternative Approaches

- **AWS Glue Workflows** --- For data-centric ETL pipelines. Less flexible than Step Functions but integrates tightly with Glue crawlers and jobs.
- **Apache Airflow (via MWAA)** --- A Python-based orchestration platform. More powerful for complex DAGs and better for teams with Python expertise, but significantly more expensive and complex to operate.
- **Custom orchestration with SQS and Lambda** --- Build your own state machine using queues and functions. Maximum flexibility but you implement error handling, retries, and state tracking yourself.
- **AWS Batch** --- For batch computing workloads. Manages compute resources and job queues but does not provide the state machine abstraction for multi-step workflows.

---

### `output.state_machine_arn`
**File:** `infra/modules/orchestration/outputs.tf`

#### What Is This?

This output exposes the Step Functions state machine ARN so other modules and resources can reference it. In the awsvideo architecture, this ARN is used by the EventBridge target (to know which state machine to start) and could be used by monitoring systems, dashboards, or CLI scripts that need to interact with the state machine.

#### Options Used

- `value = aws_sfn_state_machine.media_workflow.arn` --- The full ARN of the state machine (e.g., `arn:aws:states:us-east-1:123456789012:stateMachine:awsvideo-media-workflow-dev`).

#### What If This Object Is Missing?

Any module that depends on this output would fail during `terraform plan`. The EventBridge target in particular requires the state machine ARN to configure its target. Without this output, the orchestration module is a black box that creates a state machine but gives no one a way to reference it.

---

> **Terraform Concept: Module Boundary Design**
>
> Notice how the orchestration module takes in ARNs (Lambda functions, ECS task definitions, SNS topics) and outputs ARNs (the state machine). It does not create Lambda functions or ECS clusters itself. This is intentional module boundary design:
>
> - Each module is responsible for one "concern" (orchestration, compute, storage, CDN, etc.).
> - Modules communicate through **inputs** (variables) and **outputs**.
> - The root module (not shown in this section) wires modules together by passing one module's outputs as another module's inputs.
>
> This separation means you can change the compute module (swap ECS for Lambda, change the container image, modify resource limits) without touching the orchestration module, as long as the outputs (task definition ARN, role ARNs, etc.) remain the same. This is the same principle as interface-based programming in software engineering: modules depend on contracts, not implementations.
