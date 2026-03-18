# Terraform & AWS Extended Training

> This document covers advanced Terraform and AWS topics that go beyond the fundamentals in [TERRAFORM.md](TERRAFORM.md). It assumes familiarity with HCL syntax, resource/data blocks, state basics, count/for_each, and core AWS services.

---

# Advanced Terraform & AWS Training — Part I & II

---

# Part I: Advanced HCL & Language Features

---

## 1. Dynamic Blocks

When a resource needs a repeated nested block — for example, multiple ingress rules on a security group — you normally have to write each block by hand. Dynamic blocks let you generate them programmatically from a collection.

### Basic Syntax

A `dynamic` block replaces a repeated nested block. It has a `for_each` that iterates over a collection, and a `content {}` block that defines what each generated block looks like.

```hcl
variable "ingress_rules" {
  type = list(object({
    from_port   = number
    to_port     = number
    protocol    = string
    cidr_blocks = list(string)
    description = string
  }))
  default = [
    {
      from_port   = 443
      to_port     = 443
      protocol    = "tcp"
      cidr_blocks = ["0.0.0.0/0"]
      description = "HTTPS"
    },
    {
      from_port   = 80
      to_port     = 80
      protocol    = "tcp"
      cidr_blocks = ["0.0.0.0/0"]
      description = "HTTP"
    },
    {
      from_port   = 22
      to_port     = 22
      protocol    = "tcp"
      cidr_blocks = ["10.0.0.0/8"]
      description = "SSH from internal"
    }
  ]
}

resource "aws_security_group" "web" {
  name   = "web-sg"
  vpc_id = aws_vpc.main.id

  dynamic "ingress" {
    for_each = var.ingress_rules
    content {
      from_port   = ingress.value.from_port
      to_port     = ingress.value.to_port
      protocol    = ingress.value.protocol
      cidr_blocks = ingress.value.cidr_blocks
      description = ingress.value.description
    }
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
```

The label after `dynamic` (here `"ingress"`) must match the nested block type on the resource. Inside `content {}`, you access each element via `ingress.value` — where `ingress` is the implicit iterator named after the label.

### Custom Iterator Naming

You can override the iterator name when it would shadow or confuse:

```hcl
resource "aws_security_group" "app" {
  name   = "app-sg"
  vpc_id = aws_vpc.main.id

  dynamic "ingress" {
    for_each = var.ingress_rules
    iterator = rule
    content {
      from_port   = rule.value.from_port
      to_port     = rule.value.to_port
      protocol    = rule.value.protocol
      cidr_blocks = rule.value.cidr_blocks
      description = rule.value.description
    }
  }
}
```

Now inside `content {}` you use `rule.value` instead of `ingress.value`. The iterator object also exposes `rule.key` — the map key or list index.

### Dynamic Blocks with IAM Policy Statements

```hcl
variable "policy_statements" {
  type = list(object({
    sid       = string
    effect    = string
    actions   = list(string)
    resources = list(string)
  }))
  default = [
    {
      sid       = "ReadS3"
      effect    = "Allow"
      actions   = ["s3:GetObject", "s3:ListBucket"]
      resources = ["arn:aws:s3:::my-bucket", "arn:aws:s3:::my-bucket/*"]
    },
    {
      sid       = "WriteDynamo"
      effect    = "Allow"
      actions   = ["dynamodb:PutItem", "dynamodb:UpdateItem"]
      resources = ["arn:aws:dynamodb:us-east-1:123456789012:table/my-table"]
    }
  ]
}

data "aws_iam_policy_document" "app" {
  dynamic "statement" {
    for_each = var.policy_statements
    content {
      sid       = statement.value.sid
      effect    = statement.value.effect
      actions   = statement.value.actions
      resources = statement.value.resources
    }
  }
}

resource "aws_iam_policy" "app" {
  name   = "app-policy"
  policy = data.aws_iam_policy_document.app.json
}
```

### Dynamic Tags

```hcl
variable "extra_tags" {
  type = map(string)
  default = {
    CostCenter  = "engineering"
    ManagedBy   = "terraform"
    Environment = "production"
  }
}

resource "aws_autoscaling_group" "app" {
  name                = "app-asg"
  min_size            = 1
  max_size            = 5
  desired_capacity    = 2
  vpc_zone_identifier = aws_subnet.private[*].id

  launch_template {
    id      = aws_launch_template.app.id
    version = "$Latest"
  }

  dynamic "tag" {
    for_each = var.extra_tags
    content {
      key                 = tag.key
      value               = tag.value
      propagate_at_launch = true
    }
  }
}
```

> **Note:** ASG `tag` blocks are special — each is a separate block with `key`, `value`, and `propagate_at_launch`. Dynamic blocks are the cleanest way to handle them.

### Nested Dynamic Blocks

You can nest dynamic blocks when a resource has repeated blocks inside repeated blocks:

```hcl
variable "load_balancer_listeners" {
  type = list(object({
    port     = number
    protocol = string
    actions = list(object({
      type             = string
      target_group_arn = string
    }))
  }))
}

resource "aws_lb_listener" "this" {
  for_each = { for l in var.load_balancer_listeners : l.port => l }

  load_balancer_arn = aws_lb.main.arn
  port              = each.value.port
  protocol          = each.value.protocol

  dynamic "default_action" {
    for_each = each.value.actions
    content {
      type             = default_action.value.type
      target_group_arn = default_action.value.target_group_arn
    }
  }
}
```

### When to Use Dynamic Blocks vs. Flattening Manually

| Situation | Approach | Why |
|---|---|---|
| Repeated nested blocks on a single resource | `dynamic` block | Clean, readable, exactly what it was designed for |
| Repeated top-level resources | `for_each` on the resource | Dynamic blocks only work for nested blocks |
| Complex nested structures with heavy logic | Flatten into a local first, then use `dynamic` | Keeps the resource block readable |
| Only 2–3 static entries | Write them out by hand | Dynamic blocks add indirection; for a small fixed set, explicit is clearer |

> **Note:** Overusing dynamic blocks makes code hard to read. If you find yourself nesting more than two levels deep, step back and consider restructuring your variables or using `locals` to pre-compute a flat collection.

---

## 2. Expressions & Operators

### Conditional Expressions

The ternary operator works like most languages:

```hcl
variable "environment" {
  type    = string
  default = "production"
}

resource "aws_instance" "app" {
  ami           = data.aws_ami.amazon_linux.id
  instance_type = var.environment == "production" ? "m5.xlarge" : "t3.micro"

  root_block_device {
    volume_size = var.environment == "production" ? 100 : 20
    encrypted   = true
  }
}
```

You can use conditionals to control whether a resource is created at all:

```hcl
variable "create_bastion" {
  type    = bool
  default = false
}

resource "aws_instance" "bastion" {
  count         = var.create_bastion ? 1 : 0
  ami           = data.aws_ami.amazon_linux.id
  instance_type = "t3.micro"
  subnet_id     = aws_subnet.public[0].id
}
```

### For Expressions

`for` expressions transform collections. They can produce lists or maps.

**List comprehension** — wrap in `[]`:

```hcl
variable "instance_ids" {
  type    = list(string)
  default = ["i-abc123", "i-def456", "i-ghi789"]
}

locals {
  upper_ids = [for id in var.instance_ids : upper(id)]
}
```

**Map comprehension** — wrap in `{}` and use `=>`:

```hcl
variable "users" {
  type = list(object({
    name  = string
    email = string
  }))
  default = [
    { name = "alice", email = "alice@example.com" },
    { name = "bob", email = "bob@example.com" }
  ]
}

locals {
  user_emails = { for user in var.users : user.name => user.email }
}
```

Result: `{ "alice" = "alice@example.com", "bob" = "bob@example.com" }`

**Filtering with `if`:**

```hcl
variable "instances" {
  type = list(object({
    name        = string
    environment = string
    type        = string
  }))
  default = [
    { name = "web-1", environment = "prod", type = "m5.large" },
    { name = "web-2", environment = "staging", type = "t3.micro" },
    { name = "api-1", environment = "prod", type = "m5.large" },
  ]
}

locals {
  prod_instances = [for inst in var.instances : inst if inst.environment == "prod"]
  prod_names     = [for inst in var.instances : inst.name if inst.environment == "prod"]
}
```

**Grouping with `...`:**

When your `for` expression that produces a map would yield duplicate keys, append `...` to group values into lists:

```hcl
locals {
  instances_by_env = {
    for inst in var.instances : inst.environment => inst.name...
  }
}
```

Result: `{ "prod" = ["web-1", "api-1"], "staging" = ["web-2"] }`

### Splat Expressions

The splat operator `[*]` is shorthand for a `for` expression that extracts a single attribute:

```hcl
resource "aws_instance" "web" {
  count         = 3
  ami           = data.aws_ami.amazon_linux.id
  instance_type = "t3.micro"
}

output "instance_ids" {
  value = aws_instance.web[*].id
}

output "private_ips" {
  value = aws_instance.web[*].private_ip
}
```

`aws_instance.web[*].id` is equivalent to `[for inst in aws_instance.web : inst.id]`.

> **Note:** Splat expressions only work with `count`-based resources and lists. For `for_each` resources (which produce maps), use `values(aws_instance.web)[*].id` or a `for` expression.

### Type Constraints

You can enforce types in variable declarations:

```hcl
variable "allowed_ports" {
  type = list(number)
}

variable "tags" {
  type = map(string)
}

variable "config" {
  type = object({
    name     = string
    replicas = number
    enabled  = bool
  })
}
```

### Key Functions

**`try()`** — returns the first expression that does not produce an error:

```hcl
variable "config" {
  type    = any
  default = {}
}

locals {
  port = try(var.config.server.port, 8080)
}
```

If `var.config` does not have a `server` key, or `server` does not have `port`, it returns `8080` instead of erroring.

**`can()`** — returns `true` if an expression can be evaluated without error:

```hcl
locals {
  has_custom_port = can(var.config.server.port)
}
```

**`coalesce()`** — returns the first non-null, non-empty-string argument:

```hcl
variable "custom_domain" {
  type    = string
  default = ""
}

locals {
  domain = coalesce(var.custom_domain, "${var.project_name}.example.com")
}
```

**`lookup()`** — retrieves a value from a map with an optional default:

```hcl
variable "instance_type_map" {
  type = map(string)
  default = {
    dev     = "t3.micro"
    staging = "t3.small"
    prod    = "m5.large"
  }
}

locals {
  instance_type = lookup(var.instance_type_map, var.environment, "t3.micro")
}
```

**`flatten()`** — takes a list of lists and produces a single flat list:

```hcl
variable "vpc_configs" {
  type = list(object({
    name    = string
    subnets = list(string)
  }))
  default = [
    { name = "vpc-a", subnets = ["10.0.1.0/24", "10.0.2.0/24"] },
    { name = "vpc-b", subnets = ["10.1.1.0/24", "10.1.2.0/24"] }
  ]
}

locals {
  all_subnets = flatten([for vpc in var.vpc_configs : vpc.subnets])
}
```

Result: `["10.0.1.0/24", "10.0.2.0/24", "10.1.1.0/24", "10.1.2.0/24"]`

**`distinct()`** — removes duplicate elements from a list:

```hcl
locals {
  all_regions = ["us-east-1", "us-west-2", "us-east-1", "eu-west-1", "us-west-2"]
  unique_regions = distinct(local.all_regions)
}
```

Result: `["us-east-1", "us-west-2", "eu-west-1"]`

**`setproduct()`** — computes the Cartesian product of multiple sets:

```hcl
variable "environments" {
  type    = list(string)
  default = ["dev", "staging", "prod"]
}

variable "services" {
  type    = list(string)
  default = ["api", "web", "worker"]
}

locals {
  env_service_pairs = [
    for pair in setproduct(var.environments, var.services) : {
      environment = pair[0]
      service     = pair[1]
    }
  ]
}

resource "aws_sqs_queue" "service" {
  for_each = { for p in local.env_service_pairs : "${p.environment}-${p.service}" => p }
  name     = "${each.value.environment}-${each.value.service}-queue"
}
```

This creates 9 queues: `dev-api-queue`, `dev-web-queue`, ..., `prod-worker-queue`.

---

## 3. Type System Deep Dive

### Primitive Types

Terraform has three primitive types:

```hcl
variable "name" {
  type = string
}

variable "replica_count" {
  type = number
}

variable "enable_logging" {
  type = bool
}
```

Terraform automatically converts between these in some cases: `"true"` (string) becomes `true` (bool), `"42"` becomes `42`. But relying on this is fragile — always use the correct type.

### Complex Types

**`list`** — ordered sequence of values of the same type:

```hcl
variable "availability_zones" {
  type    = list(string)
  default = ["us-east-1a", "us-east-1b", "us-east-1c"]
}
```

**`map`** — key-value pairs where all values have the same type:

```hcl
variable "instance_types" {
  type = map(string)
  default = {
    web = "t3.small"
    api = "m5.large"
    db  = "r5.xlarge"
  }
}
```

**`set`** — unordered collection of unique values:

```hcl
variable "allowed_account_ids" {
  type    = set(string)
  default = ["111111111111", "222222222222"]
}
```

> **Note:** Sets have no duplicates and no defined order. You cannot index into a set with `[0]`. Use `tolist()` to convert if you need ordering.

**`object`** — a structural type where each attribute has a named key and a specific type:

```hcl
variable "database_config" {
  type = object({
    engine         = string
    engine_version = string
    instance_class = string
    allocated_storage = number
    multi_az       = bool
    backup_retention = number
  })
  default = {
    engine            = "postgres"
    engine_version    = "15.4"
    instance_class    = "db.r5.large"
    allocated_storage = 100
    multi_az          = true
    backup_retention  = 7
  }
}

resource "aws_db_instance" "main" {
  engine               = var.database_config.engine
  engine_version       = var.database_config.engine_version
  instance_class       = var.database_config.instance_class
  allocated_storage    = var.database_config.allocated_storage
  multi_az             = var.database_config.multi_az
  backup_retention_period = var.database_config.backup_retention
  identifier           = "${var.project_name}-db"
  db_name              = var.project_name
  username             = "admin"
  manage_master_user_password = true
}
```

**`tuple`** — ordered sequence where each position has its own type:

```hcl
variable "mixed_config" {
  type    = tuple([string, number, bool])
  default = ["web-server", 3, true]
}
```

Tuples are rarely used in practice. Objects are almost always a better choice.

### The `any` Type

The `any` type is a placeholder that tells Terraform to infer the type from the value supplied:

```hcl
variable "settings" {
  type    = any
  default = {
    timeout = 30
    retries = 3
    verbose = true
  }
}
```

Terraform will determine the actual type at plan time. This is useful for passing through arbitrary JSON structures, but it sacrifices compile-time type checking.

> **Note:** `any` does not mean "accepts anything at any time." It means "Terraform will decide the concrete type from the first value it sees." Once set, the type is fixed for that plan run.

### Type Conversion Rules

Terraform performs automatic conversions in specific cases:

| From | To | Rule |
|---|---|---|
| `string` | `number` | Works if the string is numeric (`"42"` → `42`) |
| `string` | `bool` | Works for `"true"` / `"false"` only |
| `number` | `string` | Always works (`42` → `"42"`) |
| `bool` | `string` | Always works (`true` → `"true"`) |
| `list` | `set` | Works (drops order, deduplicates) |
| `set` | `list` | Works (order is lexicographic for strings) |
| `list` | `tuple` | Works if element types are compatible |
| `map` | `object` | Works if all required attributes are present |

When conversions fail, Terraform gives a clear error:

```hcl
variable "port" {
  type = number
}
```

If you pass `port = "not_a_number"` in your `.tfvars`, you get:

```
Error: Invalid value for variable
  "port" must be a number; got string "not_a_number"
```

### Optional Attributes in Objects (Terraform 1.3+)

Before Terraform 1.3, every attribute in an `object()` type constraint was required. Now you can mark attributes as optional and provide defaults:

```hcl
variable "cache_config" {
  type = object({
    engine         = string
    node_type      = string
    num_cache_nodes = optional(number, 1)
    port           = optional(number, 6379)
    az_mode        = optional(string, "single-az")
    tags           = optional(map(string), {})
  })
}
```

Callers can now omit optional attributes:

```hcl
cache_config = {
  engine    = "redis"
  node_type = "cache.t3.micro"
}
```

The omitted attributes get their default values. Without the second argument to `optional()`, omitted attributes default to `null`.

**Nested optional objects:**

```hcl
variable "app_config" {
  type = object({
    name     = string
    replicas = optional(number, 1)
    logging = optional(object({
      level      = optional(string, "info")
      format     = optional(string, "json")
      retention  = optional(number, 30)
    }), {})
  })
}
```

This allows deeply nested configs with sensible defaults at every level:

```hcl
app_config = {
  name = "my-app"
}
```

Results in: `{ name = "my-app", replicas = 1, logging = { level = "info", format = "json", retention = 30 } }`

### Common Type Mismatch and Fix

A frequent mistake is passing a map where an object is expected or vice versa:

```hcl
variable "config" {
  type = map(string)
}
```

If you try to pass `config = { name = "test", count = 5 }`, this fails because `5` is a number and the type demands `map(string)`. Fix: either change the type to `map(any)` or convert the value: `config = { name = "test", count = "5" }`.

---

## 4. String Templates & Directives

### The `templatefile()` Function

`templatefile()` reads a file from disk and renders it as a template with variables you provide. This is the standard way to generate complex multi-line strings.

```hcl
resource "aws_instance" "web" {
  ami           = data.aws_ami.amazon_linux.id
  instance_type = "t3.small"

  user_data = templatefile("${path.module}/templates/user_data.sh.tpl", {
    region       = var.region
    cluster_name = var.cluster_name
    environment  = var.environment
    packages     = ["nginx", "awscli", "jq"]
  })
}
```

**`templates/user_data.sh.tpl`:**

```hcl
#!/bin/bash
set -euo pipefail

REGION="${region}"
CLUSTER="${cluster_name}"
ENVIRONMENT="${environment}"

yum update -y

%{ for pkg in packages ~}
yum install -y ${pkg}
%{ endfor ~}

aws configure set default.region $REGION

if [ "$ENVIRONMENT" = "production" ]; then
  systemctl enable nginx
  systemctl start nginx
fi

echo "Instance initialized for cluster $CLUSTER in $ENVIRONMENT" >> /var/log/init.log
```

### Template Directives

Templates support two directives: `%{ for }` and `%{ if }`.

**For loops:**

```hcl
%{ for name, port in services ~}
upstream ${name} {
  server 127.0.0.1:${port};
}
%{ endfor ~}
```

The `~` (tilde) after `%{` or before `}` strips whitespace/newlines on that side, giving you control over formatting.

**Conditionals:**

```hcl
%{ if enable_ssl ~}
listen 443 ssl;
ssl_certificate     /etc/ssl/certs/server.crt;
ssl_certificate_key /etc/ssl/private/server.key;
%{ else ~}
listen 80;
%{ endif ~}
```

### Generating IAM Policy Documents with Templates

```hcl
locals {
  policy = templatefile("${path.module}/templates/policy.json.tpl", {
    bucket_arns = [for b in aws_s3_bucket.data : b.arn]
    account_id  = data.aws_caller_identity.current.account_id
    region      = var.region
  })
}

resource "aws_iam_policy" "data_access" {
  name   = "data-access"
  policy = local.policy
}
```

**`templates/policy.json.tpl`:**

```hcl
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ReadDataBuckets",
      "Effect": "Allow",
      "Action": [
        "s3:GetObject",
        "s3:ListBucket"
      ],
      "Resource": [
%{ for i, arn in bucket_arns ~}
        "${arn}",
        "${arn}/*"%{ if i < length(bucket_arns) - 1 },%{ endif }
%{ endfor ~}
      ]
    },
    {
      "Sid": "WriteCloudWatch",
      "Effect": "Allow",
      "Action": [
        "logs:CreateLogGroup",
        "logs:CreateLogStream",
        "logs:PutLogEvents"
      ],
      "Resource": "arn:aws:logs:${region}:${account_id}:*"
    }
  ]
}
```

> **Note:** For IAM policies, prefer the `aws_iam_policy_document` data source over JSON templates when possible. It gives you Terraform-native validation. Use templates for truly complex or non-IAM configs (nginx configs, shell scripts, ECS task definitions).

### ECS Task Definition with `templatefile()`

```hcl
resource "aws_ecs_task_definition" "app" {
  family                   = "${var.project_name}-app"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.task_cpu
  memory                   = var.task_memory
  execution_role_arn       = aws_iam_role.ecs_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn

  container_definitions = templatefile("${path.module}/templates/container_def.json.tpl", {
    app_name    = var.project_name
    image       = "${aws_ecr_repository.app.repository_url}:${var.image_tag}"
    cpu         = var.task_cpu
    memory      = var.task_memory
    port        = var.container_port
    region      = var.region
    log_group   = aws_cloudwatch_log_group.app.name
    environment = [
      { name = "NODE_ENV", value = var.environment },
      { name = "PORT", value = tostring(var.container_port) },
      { name = "DB_HOST", value = aws_db_instance.main.address }
    ]
    secrets = [
      { name = "DB_PASSWORD", valueFrom = aws_secretsmanager_secret.db_password.arn }
    ]
  })
}
```

**`templates/container_def.json.tpl`:**

```hcl
[
  {
    "name": "${app_name}",
    "image": "${image}",
    "cpu": ${cpu},
    "memory": ${memory},
    "portMappings": [
      {
        "containerPort": ${port},
        "protocol": "tcp"
      }
    ],
    "environment": [
%{ for i, env in environment ~}
      {
        "name": "${env.name}",
        "value": "${env.value}"
      }%{ if i < length(environment) - 1 },%{ endif }
%{ endfor ~}
    ],
    "secrets": [
%{ for i, secret in secrets ~}
      {
        "name": "${secret.name}",
        "valueFrom": "${secret.valueFrom}"
      }%{ if i < length(secrets) - 1 },%{ endif }
%{ endfor ~}
    ],
    "logConfiguration": {
      "logDriver": "awslogs",
      "options": {
        "awslogs-group": "${log_group}",
        "awslogs-region": "${region}",
        "awslogs-stream-prefix": "${app_name}"
      }
    },
    "essential": true
  }
]
```

### Heredoc Trimming

HCL supports heredoc syntax. The `<<-` variant strips leading whitespace based on the least-indented line, letting you indent heredocs naturally inside blocks:

```hcl
resource "aws_iam_role" "lambda" {
  name = "${var.project_name}-lambda-role"

  assume_role_policy = <<-EOF
    {
      "Version": "2012-10-17",
      "Statement": [
        {
          "Action": "sts:AssumeRole",
          "Principal": {
            "Service": "lambda.amazonaws.com"
          },
          "Effect": "Allow"
        }
      ]
    }
  EOF
}
```

Without the `-` in `<<-`, every line would include the leading whitespace, producing invalid JSON.

```hcl
resource "aws_instance" "app" {
  ami           = data.aws_ami.amazon_linux.id
  instance_type = "t3.micro"

  user_data = <<-EOF
    #!/bin/bash
    set -euo pipefail
    yum update -y
    yum install -y docker
    systemctl enable docker
    systemctl start docker
    docker run -d -p 80:8080 ${var.docker_image}
  EOF
}
```

---

## 5. Custom Validation Rules

### Variable Validation Blocks

You can enforce constraints on variable values at plan time:

```hcl
variable "environment" {
  type = string

  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "Environment must be one of: dev, staging, prod."
  }
}

variable "instance_type" {
  type = string

  validation {
    condition     = can(regex("^(t3|m5|r5|c5)\\.", var.instance_type))
    error_message = "Instance type must be from the t3, m5, r5, or c5 family."
  }
}
```

**CIDR validation:**

```hcl
variable "vpc_cidr" {
  type = string

  validation {
    condition     = can(cidrhost(var.vpc_cidr, 0))
    error_message = "vpc_cidr must be a valid CIDR block (e.g. 10.0.0.0/16)."
  }

  validation {
    condition     = tonumber(split("/", var.vpc_cidr)[1]) >= 16 && tonumber(split("/", var.vpc_cidr)[1]) <= 24
    error_message = "VPC CIDR prefix must be between /16 and /24."
  }
}
```

**Multiple validations on one variable** are allowed — Terraform checks them all:

```hcl
variable "bucket_name" {
  type = string

  validation {
    condition     = length(var.bucket_name) >= 3 && length(var.bucket_name) <= 63
    error_message = "Bucket name must be between 3 and 63 characters."
  }

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9.-]*[a-z0-9]$", var.bucket_name))
    error_message = "Bucket name must start and end with a letter or number, and contain only lowercase letters, numbers, hyphens, and periods."
  }

  validation {
    condition     = !can(regex("\\.\\.|-\\.", var.bucket_name))
    error_message = "Bucket name must not contain consecutive periods or a period after a hyphen."
  }
}
```

### Preconditions and Postconditions

Added in Terraform 1.2, these go inside `lifecycle {}` blocks on resources and data sources.

**Preconditions** run before the resource is created/updated. Use them to validate assumptions:

```hcl
data "aws_ami" "app" {
  most_recent = true
  owners      = ["self"]

  filter {
    name   = "name"
    values = ["${var.project_name}-*"]
  }

  lifecycle {
    postcondition {
      condition     = self.image_id != ""
      error_message = "No AMI found matching pattern '${var.project_name}-*'. Build an AMI first."
    }
  }
}

resource "aws_instance" "app" {
  ami           = data.aws_ami.app.id
  instance_type = var.instance_type
  subnet_id     = var.subnet_id

  lifecycle {
    precondition {
      condition     = var.environment == "dev" || var.instance_type != "t3.micro"
      error_message = "t3.micro instances are only allowed in the dev environment."
    }

    postcondition {
      condition     = self.private_ip != ""
      error_message = "Instance was created but did not receive a private IP."
    }
  }
}
```

**Postconditions** run after the resource is created. They validate the result. Use `self` to reference the resource's own attributes.

```hcl
resource "aws_db_instance" "main" {
  identifier     = "${var.project_name}-db"
  engine         = "postgres"
  engine_version = "15.4"
  instance_class = var.db_instance_class
  allocated_storage = var.db_storage
  multi_az       = var.environment == "prod"

  manage_master_user_password = true
  db_name  = var.project_name
  username = "admin"

  lifecycle {
    postcondition {
      condition     = self.multi_az == true || var.environment != "prod"
      error_message = "Production databases must have Multi-AZ enabled."
    }

    postcondition {
      condition     = self.storage_encrypted == true
      error_message = "Database storage must be encrypted."
    }
  }
}
```

### Check Blocks (Terraform 1.5+)

`check` blocks define continuous assertions that Terraform evaluates on every plan and apply, but they produce warnings rather than errors. They do not block operations — they surface drift or violations.

```hcl
check "api_health" {
  data "http" "api" {
    url = "https://${aws_lb.main.dns_name}/health"
  }

  assert {
    condition     = data.http.api.status_code == 200
    error_message = "API health check failed with status ${data.http.api.status_code}."
  }
}

check "certificate_expiry" {
  data "aws_acm_certificate" "main" {
    domain   = var.domain_name
    statuses = ["ISSUED"]
  }

  assert {
    condition     = timecmp(data.aws_acm_certificate.main.not_after, timeadd(timestamp(), "720h")) > 0
    error_message = "SSL certificate for ${var.domain_name} expires within 30 days."
  }
}
```

**Tag enforcement check:**

```hcl
check "required_tags" {
  assert {
    condition = alltrue([
      for instance in aws_instance.app :
      contains(keys(instance.tags), "Environment") &&
      contains(keys(instance.tags), "ManagedBy") &&
      contains(keys(instance.tags), "Project")
    ])
    error_message = "All instances must have Environment, ManagedBy, and Project tags."
  }
}
```

> **Note:** `check` blocks are ideal for organizational policy enforcement. They let you surface violations without breaking the workflow. If you need a hard stop, use preconditions/postconditions instead.

---

# Part II: State Management & Operations

---

## 6. State Deep Dive

### What State Is

Terraform state is a JSON file that maps your configuration to real-world resources. When you run `terraform apply`, Terraform writes (or updates) this file so it knows what it created and can detect changes on subsequent runs.

By default, state lives in a local file named `terraform.tfstate`. In team environments, you store it in a remote backend (S3, Terraform Cloud, etc.).

### State File Anatomy

Here is a simplified state file with a single S3 bucket, annotated field by field:

```hcl
{
  "version": 4,
  "terraform_version": "1.6.0",
  "serial": 12,
  "lineage": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "outputs": {
    "bucket_arn": {
      "value": "arn:aws:s3:::my-project-data",
      "type": "string",
      "sensitive": false
    }
  },
  "resources": [
    {
      "mode": "managed",
      "type": "aws_s3_bucket",
      "name": "data",
      "provider": "provider[\"registry.terraform.io/hashicorp/aws\"]",
      "instances": [
        {
          "schema_version": 0,
          "attributes": {
            "id": "my-project-data",
            "arn": "arn:aws:s3:::my-project-data",
            "bucket": "my-project-data",
            "region": "us-east-1",
            "tags": {
              "Environment": "production",
              "ManagedBy": "terraform"
            },
            "versioning": [
              {
                "enabled": true,
                "mfa_delete": false
              }
            ]
          },
          "sensitive_attributes": [],
          "dependencies": []
        }
      ]
    }
  ],
  "check_results": null
}
```

**Field-by-field breakdown:**

| Field | Purpose |
|---|---|
| `version` | State file format version. Currently `4`. Terraform uses this to know how to parse the file. |
| `terraform_version` | Which version of Terraform last wrote this state. Used for compatibility warnings. |
| `serial` | Incremented on every write. Remote backends use this for conflict detection (optimistic locking). |
| `lineage` | A UUID generated when the state is first created. Prevents accidentally pushing state from one project into another. |
| `outputs` | Current values of all `output` blocks. Includes type and sensitivity flag. |
| `resources[]` | The core content. One entry per resource in your config. |
| `resources[].mode` | `"managed"` for `resource` blocks, `"data"` for `data` blocks. |
| `resources[].type` | The resource type (e.g., `aws_s3_bucket`). |
| `resources[].name` | The local name you gave it in your config. |
| `resources[].provider` | Full provider address. |
| `resources[].instances[]` | One entry per instance. A resource with `count = 3` has three entries here. |
| `instances[].attributes` | Every attribute of the resource, including computed ones (ARN, ID). This is what Terraform compares against the config and the real world. |
| `instances[].dependencies` | Explicit list of other resources this one depends on. Used for destruction ordering. |
| `check_results` | Results of `check` block assertions from the last apply. |

### Sensitive Data in State

State files contain everything Terraform knows about your resources. This includes:

- Database passwords (if set via `password = var.db_password`)
- Private keys
- Access tokens
- Any attribute returned by the provider

Even if you mark a variable as `sensitive = true`, the value is still stored in plain text in the state file. The `sensitive` flag only prevents Terraform from displaying it in CLI output.

> **Note:** Always encrypt your state at rest (S3 server-side encryption), restrict access via IAM policies, and never commit `terraform.tfstate` to version control. Treat your state file with the same security as a database credential file.

### State File Size and Performance

Every resource adds to the state file. A project with thousands of resources can have a state file in the tens of megabytes. This affects:

- **Plan time.** Terraform refreshes every resource in state by default (unless you use `-refresh=false` or targeted plans).
- **Lock duration.** Longer plans mean longer lock holds on the state, blocking other team members.
- **Blast radius.** A mistake in a large state can affect many resources at once.

Mitigation strategies:

- Split infrastructure into multiple state files (networking, compute, data, etc.)
- Use `-target` for focused operations during development (but never as a permanent practice)
- Use `-refresh=false` when you know nothing has changed outside Terraform

### Useful State Commands

```hcl
terraform show
```

Displays the current state in human-readable format. With `-json`, produces machine-readable output.

```hcl
terraform state list
```

Lists all resources in state:

```
aws_s3_bucket.data
aws_s3_bucket_versioning.data
aws_iam_role.lambda
aws_iam_role_policy_attachment.lambda_basic
aws_lambda_function.processor
module.vpc.aws_vpc.this
module.vpc.aws_subnet.private[0]
module.vpc.aws_subnet.private[1]
```

```hcl
terraform state show aws_s3_bucket.data
```

Shows the full attributes of a single resource — useful for debugging.

---

## 7. State Operations

State operations modify the state file directly. They are powerful and dangerous. Always back up your state before performing any manual state operation.

### `terraform state mv` — Renaming/Refactoring

When you rename a resource in your config, Terraform sees the old name disappear and a new name appear. It plans to destroy the old resource and create a new one. `state mv` tells Terraform "this resource just got a new name — do not destroy/recreate it."

**Rename a resource:**

```hcl
terraform state mv aws_s3_bucket.data aws_s3_bucket.application_data
```

Before running this, rename the resource in your `.tf` file from `"data"` to `"application_data"`. Then run `state mv`. Now `terraform plan` shows no changes.

**Move a resource into a module:**

```hcl
terraform state mv aws_instance.web module.compute.aws_instance.web
```

**Move a resource between module instances:**

```hcl
terraform state mv 'module.app["api"]' 'module.services["api"]'
```

> **Note:** For Terraform 1.1+, prefer `moved {}` blocks (Section 9) over manual `state mv`. They are declarative, reviewable, and work across the entire team without manual steps.

### `terraform state rm` — Removing from Management

This removes a resource from Terraform's state without destroying the actual infrastructure. The resource continues to exist in AWS — Terraform just stops managing it.

```hcl
terraform state rm aws_instance.legacy_server
```

Use cases:

- Migrating a resource to a different Terraform project
- A resource was created by Terraform but should now be managed manually
- Cleaning up after a failed import

> **Note:** After `state rm`, the resource still exists in your `.tf` files. Remove it from config too, or Terraform will try to create a new one on the next apply.

### `terraform state pull` / `terraform state push`

**Pull** downloads the current state from the remote backend to stdout:

```hcl
terraform state pull > state_backup.json
```

This is your primary backup mechanism before risky operations.

**Push** uploads a local state file to the remote backend:

```hcl
terraform state push state_backup.json
```

> **Note:** `state push` checks the serial number and lineage. It refuses to push if the serial is older than what the backend has, preventing accidental overwrites. Use `-force` only if you absolutely know what you are doing.

### `terraform state replace-provider`

When a provider changes its registry address (common during the HashiCorp/OpenTofu split, or when third-party providers move), you need to update state:

```hcl
terraform state replace-provider "registry.terraform.io/hashicorp/aws" "registry.opentofu.org/hashicorp/aws"
```

### Dangers and Safeguards

| Operation | Danger | Safeguard |
|---|---|---|
| `state mv` | Incorrect mapping causes destroy/recreate on next apply | Always run `terraform plan` immediately after and verify no unexpected changes |
| `state rm` | Resource becomes unmanaged; could be accidentally deleted manually | Document what was removed and why; remove from config |
| `state push` | Can overwrite the entire team's state | Always `state pull` first for backup; never use `-force` without team consensus |
| `state replace-provider` | Incorrect provider mapping breaks all resources of that type | Test on a non-production state first |

**Step-by-step safe state operation workflow:**

```hcl
terraform state pull > backup_$(date +%Y%m%d_%H%M%S).json

terraform state mv aws_instance.old aws_instance.new

terraform plan
```

If the plan shows unexpected changes, restore:

```hcl
terraform state push backup_20260318_120000.json
```

---

## 8. Import

### Legacy `terraform import` Command

The original import workflow requires you to manually write the resource config first, then import:

**Step 1:** Write the resource block in your `.tf` file:

```hcl
resource "aws_s3_bucket" "existing" {
  bucket = "my-existing-bucket-12345"
}
```

**Step 2:** Run the import command:

```hcl
terraform import aws_s3_bucket.existing my-existing-bucket-12345
```

**Step 3:** Run plan and fill in missing attributes until `terraform plan` shows no changes:

```hcl
terraform plan
```

This is tedious for large resources — you often need many iterations to match every attribute.

### The `import` Block (Terraform 1.5+)

The declarative `import` block makes import part of your normal plan/apply workflow:

```hcl
import {
  to = aws_s3_bucket.existing
  id = "my-existing-bucket-12345"
}

resource "aws_s3_bucket" "existing" {
  bucket = "my-existing-bucket-12345"
}
```

Now `terraform plan` shows the import action alongside any needed attribute adjustments. `terraform apply` performs the import. Once imported, you remove the `import` block.

### Generating Config with `terraform plan -generate-config-out`

Terraform 1.5+ can generate the resource configuration for you:

```hcl
import {
  to = aws_s3_bucket.existing
  id = "my-existing-bucket-12345"
}
```

Then:

```hcl
terraform plan -generate-config-out=generated.tf
```

Terraform reads the real resource from AWS and writes a complete `resource` block to `generated.tf`. You review it, clean it up, and move it into your main config files.

> **Note:** Generated config often includes computed attributes that should not be in your config (like `arn`, `id`). Always review and remove attributes that Terraform should compute rather than manage.

### Full Example: Importing an Existing S3 Bucket

Suppose you have a bucket `acme-app-uploads` that was created in the console. Here is the complete workflow:

**Step 1:** Create the import block:

```hcl
import {
  to = aws_s3_bucket.uploads
  id = "acme-app-uploads"
}

import {
  to = aws_s3_bucket_versioning.uploads
  id = "acme-app-uploads"
}

import {
  to = aws_s3_bucket_server_side_encryption_configuration.uploads
  id = "acme-app-uploads"
}
```

**Step 2:** Generate config:

```hcl
terraform plan -generate-config-out=imported_bucket.tf
```

**Step 3:** Review `imported_bucket.tf`, clean it up:

```hcl
resource "aws_s3_bucket" "uploads" {
  bucket = "acme-app-uploads"

  tags = {
    Environment = "production"
    ManagedBy   = "terraform"
  }
}

resource "aws_s3_bucket_versioning" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "aws:kms"
    }
  }
}
```

**Step 4:** Remove the `import` blocks and apply:

```hcl
terraform apply
```

Plan should show the imports and zero changes to attributes.

### Full Example: Importing an Existing EC2 Instance

```hcl
import {
  to = aws_instance.legacy
  id = "i-0abc123def456789"
}

import {
  to = aws_security_group.legacy
  id = "sg-0abc123def456789"
}
```

Generate and review:

```hcl
terraform plan -generate-config-out=imported_ec2.tf
```

Clean up `imported_ec2.tf`:

```hcl
resource "aws_instance" "legacy" {
  ami           = "ami-0abc123def456789"
  instance_type = "m5.large"
  subnet_id     = "subnet-0abc123def456789"
  key_name      = "production-key"

  vpc_security_group_ids = [aws_security_group.legacy.id]

  root_block_device {
    volume_size = 50
    volume_type = "gp3"
    encrypted   = true
  }

  tags = {
    Name        = "legacy-app-server"
    Environment = "production"
    ManagedBy   = "terraform"
  }
}

resource "aws_security_group" "legacy" {
  name   = "legacy-app-sg"
  vpc_id = "vpc-0abc123def456789"

  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["10.0.0.0/8"]
    description = "HTTPS from internal"
  }

  ingress {
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = ["10.0.0.0/8"]
    description = "SSH from internal"
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name      = "legacy-app-sg"
    ManagedBy = "terraform"
  }
}
```

### Bulk Import Strategies

For large environments with hundreds of resources:

1. **Use a script to generate `import` blocks.** Query AWS with the CLI and produce HCL:

```hcl
aws ec2 describe-instances --query 'Reservations[].Instances[].InstanceId' --output text | while read id; do
  echo "import {"
  echo "  to = aws_instance.imported[\"$id\"]"
  echo "  id = \"$id\""
  echo "}"
done > imports.tf
```

2. **Use `-generate-config-out` to produce the initial config.**
3. **Review in batches.** Do not try to import everything at once. Group by service (networking, compute, storage) and import one group at a time.
4. **Consider tools like `terraformer`** for initial bulk import, then clean up the generated code.

> **Note:** Importing is a one-time operation per resource. Once a resource is in state, the `import` block is unnecessary and should be removed to keep your config clean.

---

## 9. Moved Blocks

### What `moved {}` Does

Added in Terraform 1.1, the `moved {}` block tells Terraform that a resource changed its address in config but should not be destroyed and recreated. Unlike `terraform state mv`, it is declarative — checked into version control and applied automatically when any team member runs `terraform apply`.

### Renaming a Resource

**Before:**

```hcl
resource "aws_s3_bucket" "data" {
  bucket = "${var.project_name}-data"
}
```

**After:**

```hcl
resource "aws_s3_bucket" "application_data" {
  bucket = "${var.project_name}-data"
}

moved {
  from = aws_s3_bucket.data
  to   = aws_s3_bucket.application_data
}
```

When anyone runs `terraform plan`, Terraform sees the `moved` block, updates the state automatically, and shows no destroy/create — just a move.

### Moving a Resource into a Module

**Before (root module):**

```hcl
resource "aws_instance" "web" {
  ami           = var.ami_id
  instance_type = "t3.small"
}
```

**After (resource moved into `module.compute`):**

```hcl
module "compute" {
  source        = "./modules/compute"
  ami_id        = var.ami_id
  instance_type = "t3.small"
}

moved {
  from = aws_instance.web
  to   = module.compute.aws_instance.web
}
```

### Moving a Resource out of a Module

```hcl
resource "aws_s3_bucket" "logs" {
  bucket = "${var.project_name}-logs"
}

moved {
  from = module.storage.aws_s3_bucket.logs
  to   = aws_s3_bucket.logs
}
```

### Renaming a Module

```hcl
module "networking" {
  source = "./modules/vpc"
}

moved {
  from = module.vpc
  to   = module.networking
}
```

### Moving Between Module Instances

When refactoring from `count` to `for_each`:

```hcl
moved {
  from = aws_instance.web[0]
  to   = aws_instance.web["web-1"]
}

moved {
  from = aws_instance.web[1]
  to   = aws_instance.web["web-2"]
}

moved {
  from = aws_instance.web[2]
  to   = aws_instance.web["web-3"]
}
```

### Chaining Moves

Moved blocks can be chained over time. If you renamed `A → B` in one PR and later rename `B → C`, Terraform resolves the chain:

```hcl
moved {
  from = aws_s3_bucket.data
  to   = aws_s3_bucket.app_data
}

moved {
  from = aws_s3_bucket.app_data
  to   = aws_s3_bucket.application_data
}
```

A team member who has not applied any changes since before both renames will still get a clean move from `data` to `application_data`.

### Limitations

- You cannot move between different resource types. Moving `aws_instance.web` to `aws_lb.web` is not supported — they are fundamentally different resources.
- Moved blocks cannot cross state file boundaries. Both `from` and `to` must be in the same Terraform project.
- Moved blocks do not work with `terraform state` commands — they are processed only during `plan` and `apply`.
- You should keep moved blocks in your config for a reasonable period (until all team members and CI pipelines have applied) and then remove them.

### Before/After Summary

| Scenario | Without `moved` | With `moved` |
|---|---|---|
| Rename a resource | Destroy old + create new (downtime, data loss) or manual `state mv` | Automatic state update, zero infrastructure change |
| Move into a module | Destroy + recreate or manual `state mv` for every resource | Declarative, version-controlled, no manual steps |
| Refactor `count` to `for_each` | Destroy all + recreate all (count indices shift) | Map each old index to a new key explicitly |
| Team coordination | Everyone must run `state mv` locally or one person does it centrally | Everyone gets the move automatically on next apply |

---

## 10. Workspaces

### What Workspaces Are

Terraform workspaces let you maintain multiple separate state files for the same configuration. Each workspace has its own state, so resources in one workspace do not interfere with resources in another.

The default workspace is called `default`. You can create additional workspaces for different environments, experiments, or tenants.

### Workspace Commands

```hcl
terraform workspace list
```

Lists all workspaces. The current one is marked with `*`:

```
  default
* staging
  production
```

```hcl
terraform workspace new dev
```

Creates a new workspace and switches to it.

```hcl
terraform workspace select production
```

Switches to an existing workspace.

```hcl
terraform workspace show
```

Prints the name of the current workspace.

```hcl
terraform workspace delete dev
```

Deletes a workspace. Terraform refuses if the workspace's state still contains resources — you must `terraform destroy` first.

### Workspace-Aware Configurations

Use `terraform.workspace` to make your config adapt to the current workspace:

```hcl
locals {
  env_config = {
    dev = {
      instance_type = "t3.micro"
      min_size      = 1
      max_size      = 2
      multi_az      = false
    }
    staging = {
      instance_type = "t3.small"
      min_size      = 1
      max_size      = 3
      multi_az      = false
    }
    production = {
      instance_type = "m5.large"
      min_size      = 2
      max_size      = 10
      multi_az      = true
    }
  }

  config = local.env_config[terraform.workspace]
}

resource "aws_instance" "app" {
  ami           = data.aws_ami.amazon_linux.id
  instance_type = local.config.instance_type

  tags = {
    Name        = "${var.project_name}-app-${terraform.workspace}"
    Environment = terraform.workspace
  }
}

resource "aws_db_instance" "main" {
  identifier     = "${var.project_name}-${terraform.workspace}"
  engine         = "postgres"
  instance_class = "db.t3.medium"
  multi_az       = local.config.multi_az

  tags = {
    Environment = terraform.workspace
  }
}
```

### S3 Backend with Workspaces

When using the S3 backend, each workspace gets its own state file under a `workspace_key_prefix`:

```hcl
terraform {
  backend "s3" {
    bucket               = "mycompany-terraform-state"
    key                  = "app/terraform.tfstate"
    region               = "us-east-1"
    dynamodb_table       = "terraform-locks"
    encrypt              = true
    workspace_key_prefix = "env"
  }
}
```

With this config:
- `default` workspace state: `app/terraform.tfstate`
- `staging` workspace state: `env:staging/app/terraform.tfstate`
- `production` workspace state: `env:production/app/terraform.tfstate`

### When to Use Workspaces

Workspaces work well when:
- The infrastructure is structurally identical across environments
- The only differences are sizing, counts, and feature flags
- You want a lightweight mechanism without duplicating directory trees

Workspaces do NOT work well when:
- Environments have significantly different architectures (prod has WAF, CDN, multi-region; dev does not)
- Different environments need different Terraform or provider versions
- You need strict access control separation (workspaces share the same backend credentials)

### Tradeoff Table: Workspaces vs. Directory-per-Env vs. Terragrunt

| Dimension | Workspaces | Directory-per-Env | Terragrunt |
|---|---|---|---|
| **Config duplication** | None — one config, multiple states | High — each env has its own `.tf` files (can use symlinks/modules) | None — DRY config with `terragrunt.hcl` wrappers |
| **Structural differences** | Hard — all envs share the same config | Easy — each env can have unique resources | Easy — each env includes only what it needs |
| **State isolation** | Separate state per workspace, same backend | Completely separate backends possible | Completely separate backends by default |
| **Access control** | Weak — same credentials for all workspaces | Strong — different IAM roles per env directory | Strong — different IAM roles per env |
| **Blast radius** | Medium — a `terraform destroy` in the wrong workspace is catastrophic | Low — each env is fully independent | Low — each env is fully independent |
| **Learning curve** | Low — built into Terraform | Low — just files and directories | Medium — requires learning Terragrunt syntax |
| **CI/CD complexity** | Low — workspace select before plan/apply | Medium — separate pipelines or matrix builds | Medium — Terragrunt-aware pipeline needed |
| **Provider/version pinning** | Same version for all envs | Can differ per env | Can differ per env |
| **Refactoring** | Easy — change once, applies everywhere | Tedious — change in every env directory | Easy — change the base module |
| **Best for** | Small teams, similar envs, simple projects | Large orgs, divergent envs, strict compliance | Medium-to-large projects wanting DRY configs with full isolation |

> **Note:** Many teams start with workspaces for simplicity and migrate to directory-per-env or Terragrunt as their infrastructure grows and diverges. There is no single right answer — pick the approach that matches your team's size, compliance requirements, and tolerance for complexity.
# Part III: Module Design & Reuse

---

## 11. Module Design Patterns

Modules are the primary mechanism for code reuse in Terraform. A module is simply a directory of `.tf` files. Every Terraform working directory is already a module -- the "root module." When you call another directory of `.tf` files using a `module` block, that becomes a "child module."

The question is never *whether* to use modules, but *how* to structure them so they remain maintainable as your infrastructure grows.

### Flat vs Nested Modules

A **flat** module structure means every module lives at the same level under a top-level `modules/` directory:

```
infrastructure/
  modules/
    vpc/
    ecs-cluster/
    rds/
    s3-bucket/
    lambda-function/
  environments/
    dev/
      main.tf
    prod/
      main.tf
```

A **nested** module structure means modules contain other modules:

```
infrastructure/
  modules/
    networking/
      modules/
        vpc/
        subnets/
        nat-gateway/
      main.tf
    compute/
      modules/
        ecs-cluster/
        ecs-service/
      main.tf
```

> **Note:** Flat structures are almost always better. Nested modules add indirection that makes debugging harder -- when a `terraform plan` shows a change to `module.networking.module.subnets.aws_subnet.private[0]`, figuring out which variable to adjust requires tracing through multiple layers. Keep nesting to a maximum of two levels.

### Composition Patterns

The composition pattern builds higher-level abstractions by wiring simpler modules together in the root module:

```hcl
module "vpc" {
  source = "./modules/vpc"

  cidr_block         = "10.0.0.0/16"
  availability_zones = ["eu-central-1a", "eu-central-1b", "eu-central-1c"]
  environment        = var.environment
}

module "ecs_cluster" {
  source = "./modules/ecs-cluster"

  vpc_id             = module.vpc.vpc_id
  private_subnet_ids = module.vpc.private_subnet_ids
  environment        = var.environment
}

module "rds" {
  source = "./modules/rds"

  vpc_id             = module.vpc.vpc_id
  private_subnet_ids = module.vpc.private_subnet_ids
  allowed_security_groups = [module.ecs_cluster.service_security_group_id]
  environment        = var.environment
}
```

Each module does one thing. The root module wires them together. This is the most readable and maintainable pattern for teams.

### Facade Modules

A facade module wraps multiple lower-level modules behind a single interface. This is useful when the same combination of infrastructure is deployed repeatedly with minor variations:

```hcl
module "web_service" {
  source = "./modules/web-service"

  name               = "user-api"
  container_image    = "123456789012.dkr.ecr.eu-central-1.amazonaws.com/user-api:v1.2.3"
  container_port     = 8080
  cpu                = 512
  memory             = 1024
  desired_count      = var.environment == "prod" ? 3 : 1
  health_check_path  = "/health"
  environment        = var.environment
}
```

Internally, this `web-service` module might create an ECS service, a target group, an ALB listener rule, a CloudWatch log group, and an autoscaling policy. The consumer does not need to know about any of those details.

> **Note:** Facade modules are powerful but dangerous. If the facade hides too much, engineers cannot understand what infrastructure they are deploying. Use facades for standardized, well-understood patterns -- not as a way to hide complexity you do not want to deal with.

### Module Sizing Guidelines

A module should manage a **coherent group of resources that are created and destroyed together**. Some heuristics:

- If you would never create Resource A without Resource B, they belong in the same module.
- If two resources have different lifecycles (one changes weekly, the other changes yearly), they belong in separate modules or even separate state files.
- If a module has more than 10-15 resources, consider splitting it.
- If a module has more than 8-10 input variables, it is probably doing too much.

### The "One Module Per Service" Pattern

For microservice architectures, create a generic service module that encapsulates everything a single service needs:

```hcl
module "order_service" {
  source = "./modules/microservice"

  name            = "order-service"
  image           = var.order_service_image
  port            = 8080
  cpu             = 256
  memory          = 512
  environment     = var.environment
  vpc_id          = module.vpc.vpc_id
  subnet_ids      = module.vpc.private_subnet_ids
  listener_arn    = module.alb.listener_arn
  path_pattern    = "/orders/*"
  desired_count   = var.environment == "prod" ? 3 : 1

  environment_variables = {
    DATABASE_URL = module.order_db.connection_string
    QUEUE_URL    = module.order_queue.url
  }
}
```

Every team uses the same module, so every service gets the same observability, security, and scaling patterns by default.

### Input Validation in Modules

Terraform supports `validation` blocks inside `variable` blocks. Use them to catch bad inputs before Terraform talks to the API:

```hcl
variable "environment" {
  type        = string
  description = "Deployment environment"

  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "Environment must be one of: dev, staging, prod."
  }
}

variable "cidr_block" {
  type        = string
  description = "VPC CIDR block"

  validation {
    condition     = can(cidrhost(var.cidr_block, 0))
    error_message = "Must be a valid CIDR block (e.g., 10.0.0.0/16)."
  }
}

variable "instance_type" {
  type        = string
  description = "EC2 instance type"

  validation {
    condition     = can(regex("^(t3|t3a|m5|m5a|c5|r5)\\.", var.instance_type))
    error_message = "Only t3, t3a, m5, m5a, c5, and r5 instance families are allowed."
  }
}

variable "desired_count" {
  type        = number
  description = "Number of tasks to run"

  validation {
    condition     = var.desired_count >= 1 && var.desired_count <= 20
    error_message = "Desired count must be between 1 and 20."
  }
}
```

> **Note:** Validation runs at `plan` time, before any resources are created. This makes feedback almost instant compared to waiting for an API error from AWS.

### When NOT to Use Modules

Modules are not always the right answer:

- **One-off resources.** If you have a single CloudFront distribution that is unique to your application, wrapping it in a module adds indirection with no reuse benefit.
- **Thin wrappers.** A module that wraps a single resource and passes through most arguments is worse than using the resource directly. You lose the ability to search documentation for the resource type.
- **Premature abstraction.** If you are building something for the first time, write it inline. Extract a module only after you have a second consumer or after the pattern is stable.
- **Cross-team modules with different needs.** If two teams need wildly different configurations, a shared module with 30 input variables and conditional logic everywhere is worse than two separate, simpler configurations.

### Example: Well-Structured Module

Here is a complete VPC module demonstrating inputs, outputs, and validation:

**`modules/vpc/variables.tf`**

```hcl
variable "name" {
  type        = string
  description = "Name prefix for all VPC resources"
}

variable "cidr_block" {
  type        = string
  description = "CIDR block for the VPC"

  validation {
    condition     = can(cidrhost(var.cidr_block, 0))
    error_message = "Must be a valid CIDR block."
  }
}

variable "availability_zones" {
  type        = list(string)
  description = "List of availability zones"

  validation {
    condition     = length(var.availability_zones) >= 2
    error_message = "At least two availability zones are required for high availability."
  }
}

variable "single_nat_gateway" {
  type        = bool
  description = "Use a single NAT gateway instead of one per AZ (saves cost in non-prod)"
  default     = false
}

variable "tags" {
  type        = map(string)
  description = "Additional tags for all resources"
  default     = {}
}
```

**`modules/vpc/main.tf`**

```hcl
locals {
  az_count        = length(var.availability_zones)
  nat_gateway_count = var.single_nat_gateway ? 1 : local.az_count
}

resource "aws_vpc" "this" {
  cidr_block           = var.cidr_block
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = merge(var.tags, {
    Name = var.name
  })
}

resource "aws_subnet" "public" {
  count = local.az_count

  vpc_id                  = aws_vpc.this.id
  cidr_block              = cidrsubnet(var.cidr_block, 8, count.index)
  availability_zone       = var.availability_zones[count.index]
  map_public_ip_on_launch = true

  tags = merge(var.tags, {
    Name = "${var.name}-public-${var.availability_zones[count.index]}"
    Tier = "public"
  })
}

resource "aws_subnet" "private" {
  count = local.az_count

  vpc_id            = aws_vpc.this.id
  cidr_block        = cidrsubnet(var.cidr_block, 8, count.index + local.az_count)
  availability_zone = var.availability_zones[count.index]

  tags = merge(var.tags, {
    Name = "${var.name}-private-${var.availability_zones[count.index]}"
    Tier = "private"
  })
}

resource "aws_internet_gateway" "this" {
  vpc_id = aws_vpc.this.id

  tags = merge(var.tags, {
    Name = "${var.name}-igw"
  })
}

resource "aws_eip" "nat" {
  count  = local.nat_gateway_count
  domain = "vpc"

  tags = merge(var.tags, {
    Name = "${var.name}-nat-eip-${count.index}"
  })
}

resource "aws_nat_gateway" "this" {
  count = local.nat_gateway_count

  allocation_id = aws_eip.nat[count.index].id
  subnet_id     = aws_subnet.public[count.index].id

  tags = merge(var.tags, {
    Name = "${var.name}-nat-${count.index}"
  })

  depends_on = [aws_internet_gateway.this]
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.this.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.this.id
  }

  tags = merge(var.tags, {
    Name = "${var.name}-public-rt"
  })
}

resource "aws_route_table_association" "public" {
  count = local.az_count

  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}

resource "aws_route_table" "private" {
  count = local.az_count

  vpc_id = aws_vpc.this.id

  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.this[var.single_nat_gateway ? 0 : count.index].id
  }

  tags = merge(var.tags, {
    Name = "${var.name}-private-rt-${count.index}"
  })
}

resource "aws_route_table_association" "private" {
  count = local.az_count

  subnet_id      = aws_subnet.private[count.index].id
  route_table_id = aws_route_table.private[count.index].id
}
```

**`modules/vpc/outputs.tf`**

```hcl
output "vpc_id" {
  description = "ID of the VPC"
  value       = aws_vpc.this.id
}

output "vpc_cidr_block" {
  description = "CIDR block of the VPC"
  value       = aws_vpc.this.cidr_block
}

output "public_subnet_ids" {
  description = "List of public subnet IDs"
  value       = aws_subnet.public[*].id
}

output "private_subnet_ids" {
  description = "List of private subnet IDs"
  value       = aws_subnet.private[*].id
}

output "nat_gateway_ips" {
  description = "List of NAT Gateway public IPs"
  value       = aws_eip.nat[*].public_ip
}
```

---

## 12. Module Sources

Terraform supports loading modules from many different sources. The `source` argument in a `module` block determines where Terraform fetches the module code.

### Local Paths

The simplest source is a relative path on disk:

```hcl
module "vpc" {
  source = "./modules/vpc"

  cidr_block         = "10.0.0.0/16"
  availability_zones = ["eu-central-1a", "eu-central-1b"]
}
```

Local modules are referenced directly from the filesystem. Changes take effect immediately on the next `terraform plan` -- there is no download step. This is ideal during development when you are iterating on both the module and the consumer.

> **Note:** Local module paths must begin with `./` or `../`. A bare path like `modules/vpc` will be interpreted as a Terraform Registry address, not a local path.

### Git Repos

You can source modules directly from Git repositories:

```hcl
module "vpc" {
  source = "git::https://github.com/your-org/terraform-modules.git//modules/vpc?ref=v2.3.0"

  cidr_block = "10.0.0.0/16"
}
```

The syntax breaks down as:
- `git::` -- the protocol prefix
- `https://github.com/your-org/terraform-modules.git` -- the repository URL
- `//modules/vpc` -- the subdirectory within the repo (double-slash separator)
- `?ref=v2.3.0` -- a Git ref (tag, branch, or commit SHA)

SSH syntax is also supported:

```hcl
module "vpc" {
  source = "git::ssh://git@github.com/your-org/terraform-modules.git//modules/vpc?ref=v2.3.0"
}
```

Or using the GitHub shorthand:

```hcl
module "vpc" {
  source = "github.com/your-org/terraform-modules//modules/vpc?ref=v2.3.0"
}
```

Pinning to a specific commit SHA provides the strongest guarantee of immutability:

```hcl
module "vpc" {
  source = "git::https://github.com/your-org/terraform-modules.git//modules/vpc?ref=abc1234def5678"
}
```

> **Note:** Always pin Git module sources to a tag or commit. Using `ref=main` means your infrastructure can change unpredictably when someone pushes to main. In production, this is unacceptable.

### Terraform Registry

The public Terraform Registry at `registry.terraform.io` hosts thousands of community modules:

```hcl
module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "5.5.1"

  name = "my-vpc"
  cidr = "10.0.0.0/16"

  azs             = ["eu-central-1a", "eu-central-1b", "eu-central-1c"]
  private_subnets = ["10.0.1.0/24", "10.0.2.0/24", "10.0.3.0/24"]
  public_subnets  = ["10.0.101.0/24", "10.0.102.0/24", "10.0.103.0/24"]

  enable_nat_gateway = true
  single_nat_gateway = true
}
```

Registry modules use a three-part address: `<namespace>/<name>/<provider>`. The `version` argument is mandatory for registry modules and supports the same constraint syntax as provider versions.

For private registries (Terraform Cloud/Enterprise or self-hosted):

```hcl
module "vpc" {
  source  = "app.terraform.io/your-org/vpc/aws"
  version = "2.1.0"

  cidr_block = "10.0.0.0/16"
}
```

### S3 and GCS as Module Sources

Terraform can fetch modules from cloud storage buckets:

```hcl
module "vpc" {
  source = "s3::https://my-terraform-modules.s3.eu-central-1.amazonaws.com/vpc/v2.3.0.zip"

  cidr_block = "10.0.0.0/16"
}
```

For Google Cloud Storage:

```hcl
module "vpc" {
  source = "gcs::https://www.googleapis.com/storage/v1/my-terraform-modules/vpc/v2.3.0.zip"

  cidr_block = "10.0.0.0/16"
}
```

> **Note:** S3/GCS sources require the module to be packaged as a zip or tar archive. This adds a build step that Git-based sources do not have. Use this approach only when Git is not an option (air-gapped environments, or when you want artifact-based versioning tied to a CI pipeline).

### Module Versioning Strategies

For **local modules**, versioning is implicit -- whatever code is in the directory at the time you run Terraform is what you get. This is fine during development but risky in production.

For **Git-sourced modules**, use semantic versioning tags:
- `v1.0.0` -- initial release
- `v1.1.0` -- backward-compatible addition (new optional variable)
- `v2.0.0` -- breaking change (renamed variable, removed output)

For **registry modules**, the `version` constraint locks the version:

```hcl
module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "~> 5.0"
}
```

### Tradeoff Table: Registry vs Git vs Local

| Factor | Local Path | Git Repository | Terraform Registry |
|---|---|---|---|
| **Setup effort** | None | Minimal (repo + tags) | Moderate (publish workflow) |
| **Versioning** | Implicit (filesystem) | Git tags / commit SHAs | Semantic version constraints |
| **Discoverability** | Poor (must know the path) | Moderate (repo search) | Excellent (search, docs, examples) |
| **Access control** | Filesystem permissions | Git repo permissions | Registry org/team policies |
| **Offline use** | Works offline | Requires initial clone | Requires initial download |
| **Cross-team sharing** | Difficult (monorepo only) | Good | Excellent |
| **CI/CD integration** | Simple | Moderate (auth for private repos) | Simple (token-based) |
| **Best for** | Development, monorepos | Multi-repo orgs, private modules | Widely shared, stable modules |

---

## 13. Module Testing

Untested modules are liabilities. A module that works today might break silently when someone adds a variable, changes a default, or upgrades a provider. Terraform has multiple testing approaches, ranging from lightweight syntax checks to full integration tests that deploy real infrastructure.

### `terraform test` (Native HCL Tests)

Starting with Terraform 1.6, you can write tests in HCL using `.tftest.hcl` files. These tests live alongside your module code and run with `terraform test`.

#### Test File Structure

Test files use the `.tftest.hcl` extension and are placed in a `tests/` directory within the module (or at the module root):

```
modules/vpc/
  main.tf
  variables.tf
  outputs.tf
  tests/
    basic.tftest.hcl
    single_nat.tftest.hcl
    validation.tftest.hcl
```

#### `run` Blocks

Each test file contains one or more `run` blocks. Each `run` block executes a Terraform command and optionally asserts conditions:

```hcl
run "creates_vpc_with_correct_cidr" {
  command = plan

  variables {
    name               = "test-vpc"
    cidr_block         = "10.0.0.0/16"
    availability_zones = ["eu-central-1a", "eu-central-1b"]
  }

  assert {
    condition     = aws_vpc.this.cidr_block == "10.0.0.0/16"
    error_message = "VPC CIDR block does not match input"
  }
}

run "creates_correct_number_of_subnets" {
  command = plan

  variables {
    name               = "test-vpc"
    cidr_block         = "10.0.0.0/16"
    availability_zones = ["eu-central-1a", "eu-central-1b", "eu-central-1c"]
  }

  assert {
    condition     = length(aws_subnet.public) == 3
    error_message = "Expected 3 public subnets"
  }

  assert {
    condition     = length(aws_subnet.private) == 3
    error_message = "Expected 3 private subnets"
  }
}
```

Using `command = plan` means Terraform generates a plan but does not apply it. This is fast and does not create real resources. Use `command = apply` when you need to verify actual resource creation (integration test).

#### `mock_provider` and `override_resource`

For unit-style tests that should never touch a real API, use `mock_provider`:

```hcl
mock_provider "aws" {}

run "validates_cidr_input" {
  command = plan

  variables {
    name               = "test-vpc"
    cidr_block         = "not-a-cidr"
    availability_zones = ["eu-central-1a", "eu-central-1b"]
  }

  expect_failures = [var.cidr_block]
}

run "validates_minimum_azs" {
  command = plan

  variables {
    name               = "test-vpc"
    cidr_block         = "10.0.0.0/16"
    availability_zones = ["eu-central-1a"]
  }

  expect_failures = [var.availability_zones]
}
```

The `mock_provider` block creates a fake AWS provider that returns synthetic values for all attributes. No credentials needed, no API calls made.

You can also override individual resources to control their behavior:

```hcl
mock_provider "aws" {}

override_resource {
  target = aws_vpc.this
  values = {
    id         = "vpc-mock12345"
    cidr_block = "10.0.0.0/16"
  }
}

run "outputs_correct_vpc_id" {
  command = plan

  variables {
    name               = "test-vpc"
    cidr_block         = "10.0.0.0/16"
    availability_zones = ["eu-central-1a", "eu-central-1b"]
  }

  assert {
    condition     = output.vpc_id == "vpc-mock12345"
    error_message = "VPC ID output does not match mocked value"
  }
}
```

### Terratest (Go-Based Testing)

Terratest is a Go library that lets you write integration tests deploying real infrastructure:

```go
package test

import (
	"testing"

	"github.com/gruntwork-io/terratest/modules/aws"
	"github.com/gruntwork-io/terratest/modules/terraform"
	"github.com/stretchr/testify/assert"
)

func TestVpcModule(t *testing.T) {
	t.Parallel()

	terraformOptions := terraform.WithDefaultRetryableErrors(t, &terraform.Options{
		TerraformDir: "../modules/vpc",
		Vars: map[string]interface{}{
			"name":               "terratest-vpc",
			"cidr_block":         "10.99.0.0/16",
			"availability_zones": []string{"eu-central-1a", "eu-central-1b"},
			"single_nat_gateway": true,
			"tags":               map[string]string{"ManagedBy": "terratest"},
		},
	})

	defer terraform.Destroy(t, terraformOptions)
	terraform.InitAndApply(t, terraformOptions)

	vpcID := terraform.Output(t, terraformOptions, "vpc_id")
	assert.NotEmpty(t, vpcID)

	publicSubnetIDs := terraform.OutputList(t, terraformOptions, "public_subnet_ids")
	assert.Len(t, publicSubnetIDs, 2)

	vpc := aws.GetVpcById(t, vpcID, "eu-central-1")
	assert.Equal(t, "10.99.0.0/16", vpc.CidrBlock)
}
```

Terratest creates real resources, validates them, and destroys them. Tests take minutes, not seconds, and require valid AWS credentials. Use Terratest for critical modules where you need confidence that real AWS behavior matches your expectations.

### kitchen-terraform

kitchen-terraform integrates Terraform with Test Kitchen (a Ruby-based test framework from the Chef ecosystem). It is less common than Terratest but can be useful if your team already uses Ruby:

```yaml
driver:
  name: terraform
  root_module_directory: modules/vpc
  variable_files:
    - test/fixtures/default.tfvars

provisioner:
  name: terraform

verifier:
  name: terraform
  systems:
    - name: vpc
      backend: aws
      controls:
        - vpc_exists
        - subnets_created
```

### Testing Pyramid for Infrastructure

Like application code, infrastructure tests form a pyramid:

| Level | Tool | Speed | Cost | Confidence |
|---|---|---|---|---|
| **Static analysis** | `terraform validate`, `tflint`, `checkov` | Seconds | Free | Low (syntax only) |
| **Unit tests (mocked)** | `terraform test` with `mock_provider` | Seconds | Free | Medium (logic validation) |
| **Plan tests** | `terraform test` with `command = plan` | 10-30s | Free | Medium-high (plan accuracy) |
| **Integration tests** | `terraform test` with `command = apply`, Terratest | Minutes | Real AWS costs | High |
| **End-to-end tests** | Full environment deploy + smoke tests | 10-30 min | Real AWS costs | Highest |

Write many static and unit tests. Write fewer but targeted integration tests. Run full end-to-end tests before major releases.

### Full Example: Native Test for a VPC Module

Here is a complete `.tftest.hcl` file covering validation, plan-time assertions, and integration:

**`modules/vpc/tests/complete.tftest.hcl`**

```hcl
mock_provider "aws" {
  alias = "mock"
}

variables {
  name               = "test-vpc"
  cidr_block         = "10.0.0.0/16"
  availability_zones = ["eu-central-1a", "eu-central-1b"]
  single_nat_gateway = false
  tags               = { Environment = "test" }
}

run "rejects_invalid_cidr" {
  command = plan

  providers = {
    aws = aws.mock
  }

  variables {
    cidr_block = "not-a-cidr"
  }

  expect_failures = [var.cidr_block]
}

run "rejects_single_az" {
  command = plan

  providers = {
    aws = aws.mock
  }

  variables {
    availability_zones = ["eu-central-1a"]
  }

  expect_failures = [var.availability_zones]
}

run "plan_creates_expected_resources" {
  command = plan

  providers = {
    aws = aws.mock
  }

  assert {
    condition     = length(aws_subnet.public) == 2
    error_message = "Expected 2 public subnets for 2 AZs"
  }

  assert {
    condition     = length(aws_subnet.private) == 2
    error_message = "Expected 2 private subnets for 2 AZs"
  }

  assert {
    condition     = length(aws_nat_gateway.this) == 2
    error_message = "Expected 2 NAT gateways when single_nat_gateway is false"
  }
}

run "single_nat_gateway_creates_one" {
  command = plan

  providers = {
    aws = aws.mock
  }

  variables {
    single_nat_gateway = true
  }

  assert {
    condition     = length(aws_nat_gateway.this) == 1
    error_message = "Expected 1 NAT gateway when single_nat_gateway is true"
  }
}

run "integration_deploy" {
  command = apply

  variables {
    name               = "tftest-integration"
    cidr_block         = "10.99.0.0/16"
    availability_zones = ["eu-central-1a", "eu-central-1b"]
    single_nat_gateway = true
    tags               = { Environment = "test", ManagedBy = "terraform-test" }
  }

  assert {
    condition     = output.vpc_id != ""
    error_message = "VPC ID output should not be empty"
  }

  assert {
    condition     = length(output.public_subnet_ids) == 2
    error_message = "Should output 2 public subnet IDs"
  }

  assert {
    condition     = length(output.private_subnet_ids) == 2
    error_message = "Should output 2 private subnet IDs"
  }

  assert {
    condition     = length(output.nat_gateway_ips) == 1
    error_message = "Should output 1 NAT gateway IP"
  }
}
```

Run the tests with:

```
terraform test
```

Or run specific tests:

```
terraform test -filter=tests/complete.tftest.hcl
```

---

# Part IV: Production Patterns & CI/CD

---

## 14. Lifecycle Meta-Argument Deep Dive

Every `resource` block in Terraform can include a `lifecycle` block that controls how Terraform creates, updates, and destroys that resource. These meta-arguments override Terraform's default behavior and are essential for production stability.

### `create_before_destroy`

By default, when Terraform needs to replace a resource (destroy and recreate), it destroys the old one first, then creates the new one. This causes downtime.

`create_before_destroy` reverses the order: Terraform creates the replacement first, then destroys the old resource:

```hcl
resource "aws_launch_template" "app" {
  name_prefix   = "app-"
  image_id      = var.ami_id
  instance_type = var.instance_type

  lifecycle {
    create_before_destroy = true
  }
}
```

This is critical for resources that other things depend on. If an Auto Scaling Group references this launch template and you change the AMI, `create_before_destroy` ensures the new template exists before the old one is removed.

A more impactful example with an RDS instance:

```hcl
resource "aws_db_instance" "main" {
  identifier     = "${var.environment}-app-db"
  engine         = "postgres"
  engine_version = "15.4"
  instance_class = var.db_instance_class
  allocated_storage = 100

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]

  lifecycle {
    create_before_destroy = true
  }
}
```

> **Note:** `create_before_destroy` does not work with resources that have globally unique identifiers that cannot coexist. For example, two S3 buckets cannot have the same name simultaneously. If the resource name is derived from a fixed value, you need `name_prefix` instead of `name` so the new resource gets a temporary unique name.

### `prevent_destroy`

`prevent_destroy` makes Terraform refuse to destroy a resource, even if you run `terraform destroy` or remove the resource from your configuration:

```hcl
resource "aws_s3_bucket" "data_lake" {
  bucket = "${var.project_name}-data-lake"

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_db_instance" "production" {
  identifier     = "prod-primary"
  engine         = "postgres"
  engine_version = "15.4"
  instance_class = "db.r6g.xlarge"

  deletion_protection = true

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_dynamodb_table" "core" {
  name         = "core-application-data"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "PK"
  range_key    = "SK"

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  lifecycle {
    prevent_destroy = true
  }
}
```

If someone accidentally removes the `aws_db_instance` block from the configuration, Terraform will throw an error instead of destroying the database:

```
Error: Instance cannot be destroyed
  on main.tf line 12:
  Resource aws_db_instance.production has lifecycle.prevent_destroy set,
  but the plan calls for this resource to be destroyed.
```

> **Note:** `prevent_destroy` is a safety net, not a security mechanism. Anyone who can edit the Terraform code can remove the `prevent_destroy` block. Combine it with `deletion_protection` on the AWS resource itself for defense in depth.

### `ignore_changes`

`ignore_changes` tells Terraform to ignore differences in specific attributes between your configuration and the real-world state. This is necessary when external systems modify resources outside of Terraform:

```hcl
resource "aws_ecs_service" "app" {
  name            = "app"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.app.arn
  desired_count   = 3

  lifecycle {
    ignore_changes = [desired_count, task_definition]
  }
}
```

In this example, an autoscaler adjusts `desired_count` and a deployment pipeline updates `task_definition`. Without `ignore_changes`, every `terraform apply` would reset both values back to what is in the configuration, undoing the autoscaler's work and rolling back deployments.

Another common pattern with Auto Scaling Groups:

```hcl
resource "aws_autoscaling_group" "app" {
  name                = "${var.environment}-app"
  min_size            = var.min_size
  max_size            = var.max_size
  desired_capacity    = var.desired_capacity
  vpc_zone_identifier = var.private_subnet_ids

  launch_template {
    id      = aws_launch_template.app.id
    version = "$Latest"
  }

  lifecycle {
    ignore_changes = [desired_capacity]
  }
}
```

You can also ignore all attributes (use sparingly):

```hcl
lifecycle {
  ignore_changes = all
}
```

> **Note:** `ignore_changes` should be used deliberately, not as a way to paper over configuration drift. Every use should have a documented reason. If you find yourself ignoring many attributes, you may be managing the resource with the wrong tool.

### `replace_triggered_by`

`replace_triggered_by` forces Terraform to replace a resource when another resource or attribute changes. This is useful when resources have implicit dependencies that Terraform cannot detect:

```hcl
resource "aws_instance" "app" {
  ami           = var.ami_id
  instance_type = var.instance_type
  subnet_id     = var.subnet_id
  user_data     = base64encode(templatefile("${path.module}/user_data.sh.tftpl", {
    config_version = var.config_version
  }))

  lifecycle {
    replace_triggered_by = [
      null_resource.config_change
    ]
  }
}

resource "null_resource" "config_change" {
  triggers = {
    config_hash = filesha256("${path.module}/app-config.json")
  }
}
```

When `app-config.json` changes, the `null_resource` is replaced, which triggers replacement of the EC2 instance. This ensures configuration changes result in fresh instances.

Another use case -- replacing an ECS service when the task definition is updated outside Terraform but you want Terraform to trigger a fresh deployment:

```hcl
resource "aws_ecs_service" "app" {
  name            = "app"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.app.arn
  desired_count   = 3

  lifecycle {
    replace_triggered_by = [
      aws_ecs_task_definition.app
    ]
  }
}
```

### Interaction with `count` and `for_each`

Lifecycle rules apply per-instance when used with `count` or `for_each`:

```hcl
resource "aws_instance" "app" {
  count = var.instance_count

  ami           = var.ami_id
  instance_type = var.instance_type
  subnet_id     = var.subnet_ids[count.index % length(var.subnet_ids)]

  lifecycle {
    create_before_destroy = true
  }
}
```

Each instance (`aws_instance.app[0]`, `aws_instance.app[1]`, etc.) independently follows the `create_before_destroy` rule. If only `app[1]` needs replacement, Terraform creates a new `app[1]` before destroying the old one, without touching `app[0]`.

With `for_each` and `prevent_destroy`:

```hcl
variable "critical_buckets" {
  type = map(object({
    versioning = bool
  }))
  default = {
    "audit-logs"  = { versioning = true }
    "backups"     = { versioning = true }
    "data-lake"   = { versioning = true }
  }
}

resource "aws_s3_bucket" "critical" {
  for_each = var.critical_buckets

  bucket = "${var.project_name}-${each.key}"

  lifecycle {
    prevent_destroy = true
  }
}
```

---

## 15. Provisioners

Provisioners execute scripts or commands on a local or remote machine as part of resource creation or destruction. They are Terraform's escape hatch for tasks that cannot be expressed declaratively.

### `local-exec`

`local-exec` runs a command on the machine where Terraform is executing:

```hcl
resource "aws_eks_cluster" "main" {
  name     = "${var.environment}-cluster"
  role_arn = aws_iam_role.eks.arn

  vpc_config {
    subnet_ids = var.private_subnet_ids
  }

  provisioner "local-exec" {
    command = "aws eks update-kubeconfig --name ${self.name} --region ${var.region}"
  }
}
```

After the EKS cluster is created, this updates your local kubeconfig so `kubectl` can connect to it.

A more complex example that runs a database migration after an RDS instance is available:

```hcl
resource "aws_db_instance" "main" {
  identifier     = "${var.environment}-app"
  engine         = "postgres"
  engine_version = "15.4"
  instance_class = "db.t3.medium"
  db_name        = "appdb"
  username       = var.db_username
  password       = var.db_password

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]

  provisioner "local-exec" {
    command     = "psql -h ${self.address} -U ${self.username} -d ${self.db_name} -f schema.sql"
    environment = {
      PGPASSWORD = var.db_password
    }
  }
}
```

You can also run on destroy:

```hcl
resource "aws_instance" "app" {
  ami           = var.ami_id
  instance_type = "t3.micro"
  subnet_id     = var.subnet_id

  provisioner "local-exec" {
    when    = destroy
    command = "python3 deregister_instance.py ${self.id}"
  }
}
```

### `remote-exec`

`remote-exec` runs commands on the remote resource (typically an EC2 instance) via SSH or WinRM:

```hcl
resource "aws_instance" "app" {
  ami           = var.ami_id
  instance_type = "t3.medium"
  subnet_id     = var.public_subnet_id
  key_name      = aws_key_pair.deploy.key_name

  vpc_security_group_ids = [aws_security_group.app.id]

  connection {
    type        = "ssh"
    user        = "ec2-user"
    private_key = file("~/.ssh/deploy_key")
    host        = self.public_ip
  }

  provisioner "remote-exec" {
    inline = [
      "sudo yum update -y",
      "sudo yum install -y docker",
      "sudo systemctl start docker",
      "sudo systemctl enable docker",
      "sudo usermod -aG docker ec2-user"
    ]
  }
}
```

### `file`

The `file` provisioner copies files or directories from the local machine to the remote instance:

```hcl
resource "aws_instance" "app" {
  ami           = var.ami_id
  instance_type = "t3.medium"
  subnet_id     = var.public_subnet_id
  key_name      = aws_key_pair.deploy.key_name

  vpc_security_group_ids = [aws_security_group.app.id]

  connection {
    type        = "ssh"
    user        = "ec2-user"
    private_key = file("~/.ssh/deploy_key")
    host        = self.public_ip
  }

  provisioner "file" {
    source      = "configs/app.conf"
    destination = "/home/ec2-user/app.conf"
  }

  provisioner "file" {
    source      = "scripts/"
    destination = "/home/ec2-user/scripts"
  }

  provisioner "remote-exec" {
    inline = [
      "chmod +x /home/ec2-user/scripts/*.sh",
      "/home/ec2-user/scripts/setup.sh"
    ]
  }
}
```

### `null_resource` and `terraform_data`

`null_resource` (from the `null` provider) and `terraform_data` (built-in since Terraform 1.4) let you run provisioners without attaching them to a real resource:

```hcl
resource "terraform_data" "db_migration" {
  triggers_replace = [
    var.migration_version
  ]

  provisioner "local-exec" {
    command     = "python3 run_migrations.py --host ${aws_db_instance.main.address} --version ${var.migration_version}"
    environment = {
      DB_PASSWORD = var.db_password
    }
  }
}
```

The `triggers_replace` argument causes the resource to be replaced (and the provisioner to re-run) whenever the trigger values change.

The older `null_resource` equivalent:

```hcl
resource "null_resource" "db_migration" {
  triggers = {
    migration_version = var.migration_version
  }

  provisioner "local-exec" {
    command = "python3 run_migrations.py --host ${aws_db_instance.main.address} --version ${var.migration_version}"
  }
}
```

> **Note:** `terraform_data` is preferred over `null_resource` because it requires no additional provider. The `null` provider exists solely for backward compatibility.

### Why to Avoid Provisioners

Provisioners have fundamental problems:

1. **Not declarative.** If a `remote-exec` fails halfway through, Terraform marks the resource as tainted. Re-running destroys and recreates the entire instance.
2. **Not in the plan.** `terraform plan` cannot show you what a provisioner will do. You lose the review-before-apply workflow.
3. **Fragile connections.** SSH can fail for many reasons: security groups not yet propagated, instance not yet booted, SSH daemon not started. Terraform has basic retry logic but it is not robust.
4. **Not idempotent by default.** Running `yum install -y docker` twice works. Running `initdb` twice does not. You must handle idempotency yourself.

Better alternatives:

| Instead of | Use |
|---|---|
| `remote-exec` to install software | Pre-baked AMIs (Packer) |
| `remote-exec` to configure instances | User data scripts, cloud-init |
| `local-exec` to run API calls | Dedicated Terraform resources or providers |
| `local-exec` for database migrations | CI/CD pipeline step after `terraform apply` |
| `file` to copy configs | S3 + instance profile + user data script |

### When Provisioners Are the Only Option

Sometimes there is no dedicated Terraform resource for what you need:

- Running a one-time initialization script against a newly created service that has no Terraform provider
- Registering a resource with an external system that has no API client or Terraform provider
- Running `aws eks update-kubeconfig` after creating an EKS cluster (though the `kubernetes` provider is usually better)

### Connection Blocks

Connection blocks configure how `remote-exec` and `file` connect to the remote host:

```hcl
connection {
  type        = "ssh"
  user        = "ec2-user"
  private_key = file("~/.ssh/deploy_key")
  host        = self.public_ip
  port        = 22
  timeout     = "5m"
}
```

For Windows instances:

```hcl
connection {
  type     = "winrm"
  user     = "Administrator"
  password = var.admin_password
  host     = self.public_ip
  port     = 5986
  https    = true
  insecure = true
  timeout  = "10m"
}
```

For instances in private subnets, use a bastion host:

```hcl
connection {
  type                = "ssh"
  user                = "ec2-user"
  private_key         = file("~/.ssh/deploy_key")
  host                = self.private_ip
  bastion_host        = var.bastion_public_ip
  bastion_user        = "ec2-user"
  bastion_private_key = file("~/.ssh/bastion_key")
  timeout             = "5m"
}
```

---

## 16. CI/CD Integration

Running Terraform from laptops does not scale. Multiple people applying at the same time create race conditions. Nobody reviews plans before apply. State locking helps but does not solve the workflow problem. CI/CD pipelines enforce a disciplined, reviewable, auditable workflow.

### GitHub Actions Workflow

This workflow runs `terraform plan` on pull requests and `terraform apply` on merge to main:

```yaml
name: Terraform

on:
  pull_request:
    branches: [main]
    paths:
      - 'infrastructure/**'
  push:
    branches: [main]
    paths:
      - 'infrastructure/**'

permissions:
  id-token: write
  contents: read
  pull-requests: write

env:
  TF_VERSION: "1.7.0"
  AWS_REGION: "eu-central-1"

jobs:
  plan:
    name: Terraform Plan
    runs-on: ubuntu-latest
    if: github.event_name == 'pull_request'
    defaults:
      run:
        working-directory: infrastructure

    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Configure AWS credentials
        uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: arn:aws:iam::123456789012:role/github-actions-terraform
          aws-region: ${{ env.AWS_REGION }}

      - name: Setup Terraform
        uses: hashicorp/setup-terraform@v3
        with:
          terraform_version: ${{ env.TF_VERSION }}

      - name: Terraform Init
        run: terraform init -input=false

      - name: Terraform Format Check
        run: terraform fmt -check -recursive

      - name: Terraform Validate
        run: terraform validate

      - name: Terraform Plan
        id: plan
        run: terraform plan -input=false -no-color -out=tfplan
        continue-on-error: true

      - name: Upload Plan Artifact
        uses: actions/upload-artifact@v4
        with:
          name: tfplan
          path: infrastructure/tfplan
          retention-days: 5

      - name: Post Plan to PR
        uses: actions/github-script@v7
        with:
          script: |
            const output = `#### Terraform Plan 📋
            \`\`\`
            ${{ steps.plan.outputs.stdout }}
            \`\`\`
            *Pushed by: @${{ github.actor }}*`;

            github.rest.issues.createComment({
              issue_number: context.issue.number,
              owner: context.repo.owner,
              repo: context.repo.repo,
              body: output
            })

      - name: Fail on Plan Error
        if: steps.plan.outcome == 'failure'
        run: exit 1

  apply:
    name: Terraform Apply
    runs-on: ubuntu-latest
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    defaults:
      run:
        working-directory: infrastructure

    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Configure AWS credentials
        uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: arn:aws:iam::123456789012:role/github-actions-terraform
          aws-region: ${{ env.AWS_REGION }}

      - name: Setup Terraform
        uses: hashicorp/setup-terraform@v3
        with:
          terraform_version: ${{ env.TF_VERSION }}

      - name: Terraform Init
        run: terraform init -input=false

      - name: Terraform Apply
        run: terraform apply -input=false -auto-approve
```

> **Note:** The workflow uses OIDC (`id-token: write`) to authenticate with AWS. This is more secure than storing AWS access keys as secrets. The IAM role trusts the GitHub Actions OIDC provider and limits which repositories can assume it.

### GitLab CI Pipeline

```yaml
image:
  name: hashicorp/terraform:1.7.0
  entrypoint: [""]

variables:
  TF_ROOT: "infrastructure"
  TF_STATE_NAME: "default"

cache:
  key: terraform
  paths:
    - ${TF_ROOT}/.terraform

stages:
  - validate
  - plan
  - apply

before_script:
  - cd ${TF_ROOT}
  - terraform init -input=false

validate:
  stage: validate
  script:
    - terraform fmt -check -recursive
    - terraform validate
  rules:
    - if: $CI_MERGE_REQUEST_IID
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH

plan:
  stage: plan
  script:
    - terraform plan -input=false -no-color -out=tfplan
  artifacts:
    paths:
      - ${TF_ROOT}/tfplan
    expire_in: 7 days
  rules:
    - if: $CI_MERGE_REQUEST_IID
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH

apply:
  stage: apply
  script:
    - terraform apply -input=false tfplan
  dependencies:
    - plan
  rules:
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
  when: manual
  environment:
    name: production
```

> **Note:** The GitLab pipeline uses `when: manual` on the apply stage. This means a human must click "Play" to apply, even after merge. This is a common pattern for production environments where you want an explicit approval gate.

### Atlantis Setup and Workflow

Atlantis is a self-hosted application that listens for GitHub/GitLab webhooks and runs Terraform plan/apply in response to pull request comments.

Install Atlantis and configure it with an `atlantis.yaml` at the repo root:

```yaml
version: 3
projects:
  - name: infrastructure-dev
    dir: infrastructure
    workspace: dev
    terraform_version: v1.7.0
    autoplan:
      when_modified:
        - "*.tf"
        - "*.tfvars"
        - "modules/**/*.tf"
      enabled: true
    apply_requirements:
      - approved
      - mergeable

  - name: infrastructure-prod
    dir: infrastructure
    workspace: prod
    terraform_version: v1.7.0
    autoplan:
      when_modified:
        - "*.tf"
        - "*.tfvars"
        - "modules/**/*.tf"
      enabled: true
    apply_requirements:
      - approved
      - mergeable

workflows:
  default:
    plan:
      steps:
        - init
        - plan
    apply:
      steps:
        - apply
```

The workflow is:

1. Developer opens a PR that modifies `.tf` files
2. Atlantis automatically runs `terraform plan` and posts the output as a PR comment
3. A reviewer approves the PR
4. Developer comments `atlantis apply` on the PR
5. Atlantis runs `terraform apply` and posts the result
6. Developer merges the PR

### Terraform Cloud / Enterprise

Terraform Cloud provides a hosted backend with built-in CI/CD:

```hcl
terraform {
  cloud {
    organization = "your-org"

    workspaces {
      name = "infrastructure-prod"
    }
  }
}
```

Terraform Cloud handles state storage, locking, plan/apply execution, RBAC, policy enforcement (Sentinel/OPA), and cost estimation. The VCS integration triggers plans on PRs and applies on merge, similar to the GitHub Actions approach but fully managed.

### Plan Artifact Storage and Security

Plan files contain sensitive data (resource IDs, connection strings, computed attributes). Handle them carefully:

- **Never log plan files to CI output in JSON format.** The human-readable text format is safer.
- **Store plan artifacts with short retention.** 5-7 days is sufficient.
- **Encrypt plan artifacts at rest.** GitHub Actions and GitLab CI encrypt artifacts by default.
- **Use the saved plan for apply.** Running `terraform plan -out=tfplan` and then `terraform apply tfplan` ensures what was reviewed is exactly what gets applied. Never run `terraform apply` without a saved plan in CI.

### Approval Workflows

For production environments, add explicit approval gates:

- **GitHub Actions:** Use environments with required reviewers. The `apply` job references an environment that requires approval before running.
- **GitLab CI:** Use `when: manual` on the apply stage.
- **Atlantis:** Use `apply_requirements: [approved, mergeable]` to require PR approval before `atlantis apply` works.
- **Terraform Cloud:** Configure "Confirm & Apply" to require manual confirmation after plan.

### Drift Detection in CI

Infrastructure drift happens when someone changes resources outside Terraform (console, CLI, another tool). Detect it with a scheduled plan:

```yaml
name: Drift Detection

on:
  schedule:
    - cron: '0 8 * * 1-5'

jobs:
  detect-drift:
    name: Detect Infrastructure Drift
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: infrastructure

    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Configure AWS credentials
        uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: arn:aws:iam::123456789012:role/github-actions-terraform
          aws-region: eu-central-1

      - name: Setup Terraform
        uses: hashicorp/setup-terraform@v3
        with:
          terraform_version: "1.7.0"

      - name: Terraform Init
        run: terraform init -input=false

      - name: Terraform Plan (Drift Check)
        id: plan
        run: terraform plan -input=false -detailed-exitcode -no-color
        continue-on-error: true

      - name: Notify on Drift
        if: steps.plan.outputs.exitcode == '2'
        uses: slackapi/slack-github-action@v1
        with:
          payload: |
            {
              "text": "Infrastructure drift detected! Review the Terraform plan output."
            }
        env:
          SLACK_WEBHOOK_URL: ${{ secrets.SLACK_DRIFT_WEBHOOK }}
```

The `-detailed-exitcode` flag makes `terraform plan` return exit code 2 when there are changes (drift), exit code 0 when there are no changes, and exit code 1 on errors.

### Tradeoff Table: Atlantis vs TF Cloud vs GitHub Actions

| Factor | Atlantis | Terraform Cloud | GitHub Actions |
|---|---|---|---|
| **Hosting** | Self-hosted (your infra) | SaaS (HashiCorp) | SaaS (GitHub) |
| **Cost** | Free (open source) + compute costs | Free tier, then paid per user | Free tier, then per-minute |
| **State management** | External (S3, etc.) | Built-in | External (S3, etc.) |
| **Plan visibility** | PR comments | Web UI + PR status | PR comments (via scripting) |
| **Locking** | Built-in (per-project) | Built-in (per-workspace) | Must use backend locking |
| **RBAC** | Limited (PR-based) | Granular teams/roles | Repository permissions |
| **Policy as code** | OPA (plugin) | Sentinel, OPA | Custom steps |
| **Secret management** | Server environment | Built-in variables | GitHub Secrets |
| **Setup effort** | High (deploy + maintain server) | Low (SaaS) | Medium (write workflows) |
| **Multi-repo support** | Excellent | Excellent | Per-repo workflows |
| **Customizability** | High (custom workflows) | Medium (run tasks) | Highest (arbitrary steps) |
| **Best for** | Teams wanting full control | Teams wanting managed solution | Teams already on GitHub |

---

## 17. Multi-Environment Strategies

Almost every real project has multiple environments: development, staging, production. The question is how to structure Terraform to handle this without duplicating code or risking cross-environment contamination.

### Workspaces Approach

Terraform workspaces let you maintain multiple state files from the same configuration:

```hcl
resource "aws_s3_bucket" "app" {
  bucket = "${var.project_name}-${terraform.workspace}-assets"
}

resource "aws_instance" "app" {
  ami           = var.ami_id
  instance_type = terraform.workspace == "prod" ? "t3.large" : "t3.micro"
  subnet_id     = var.subnet_id

  tags = {
    Environment = terraform.workspace
  }
}
```

Usage:

```
terraform workspace new dev
terraform workspace new staging
terraform workspace new prod

terraform workspace select dev
terraform plan -var-file="environments/dev.tfvars"

terraform workspace select prod
terraform plan -var-file="environments/prod.tfvars"
```

> **Note:** CLI workspaces (not to be confused with Terraform Cloud workspaces) are controversial. The configuration is identical across environments, which seems DRY but means you cannot have a different set of resources in dev vs prod. You also cannot see which workspace is selected without running `terraform workspace show`, which leads to people accidentally applying to the wrong environment.

### Directory-Per-Environment Approach

Each environment gets its own directory with its own state:

```
infrastructure/
  modules/
    vpc/
    ecs/
    rds/
  environments/
    dev/
      main.tf
      variables.tf
      terraform.tfvars
      backend.tf
    staging/
      main.tf
      variables.tf
      terraform.tfvars
      backend.tf
    prod/
      main.tf
      variables.tf
      terraform.tfvars
      backend.tf
```

Each environment's `main.tf` calls the same modules but can vary inputs:

**`environments/dev/main.tf`**

```hcl
terraform {
  backend "s3" {
    bucket         = "myproject-terraform-state"
    key            = "dev/terraform.tfstate"
    region         = "eu-central-1"
    dynamodb_table = "terraform-locks"
    encrypt        = true
  }
}

provider "aws" {
  region = "eu-central-1"
  default_tags {
    tags = {
      Environment = "dev"
      ManagedBy   = "terraform"
    }
  }
}

module "vpc" {
  source = "../../modules/vpc"

  name               = "dev"
  cidr_block         = "10.0.0.0/16"
  availability_zones = ["eu-central-1a", "eu-central-1b"]
  single_nat_gateway = true
}

module "ecs" {
  source = "../../modules/ecs"

  cluster_name       = "dev"
  vpc_id             = module.vpc.vpc_id
  private_subnet_ids = module.vpc.private_subnet_ids
  instance_type      = "t3.small"
  min_size           = 1
  max_size           = 2
}
```

**`environments/prod/main.tf`**

```hcl
terraform {
  backend "s3" {
    bucket         = "myproject-terraform-state"
    key            = "prod/terraform.tfstate"
    region         = "eu-central-1"
    dynamodb_table = "terraform-locks"
    encrypt        = true
  }
}

provider "aws" {
  region = "eu-central-1"
  default_tags {
    tags = {
      Environment = "prod"
      ManagedBy   = "terraform"
    }
  }
}

module "vpc" {
  source = "../../modules/vpc"

  name               = "prod"
  cidr_block         = "10.1.0.0/16"
  availability_zones = ["eu-central-1a", "eu-central-1b", "eu-central-1c"]
  single_nat_gateway = false
}

module "ecs" {
  source = "../../modules/ecs"

  cluster_name       = "prod"
  vpc_id             = module.vpc.vpc_id
  private_subnet_ids = module.vpc.private_subnet_ids
  instance_type      = "m5.large"
  min_size           = 3
  max_size           = 10
}
```

This is the most widely recommended approach. Each environment is completely independent. You can add resources to staging without touching prod. You can apply dev without any risk to prod. The tradeoff is some code duplication in the `main.tf` files.

### Terragrunt Approach

Terragrunt is a thin wrapper around Terraform that reduces duplication in the directory-per-environment approach:

```
infrastructure/
  terragrunt.hcl
  modules/
    vpc/
    ecs/
  environments/
    dev/
      terragrunt.hcl
      vpc/
        terragrunt.hcl
      ecs/
        terragrunt.hcl
    prod/
      terragrunt.hcl
      vpc/
        terragrunt.hcl
      ecs/
        terragrunt.hcl
```

**`infrastructure/terragrunt.hcl`** (root)

```hcl
remote_state {
  backend = "s3"
  generate = {
    path      = "backend.tf"
    if_exists = "overwrite"
  }
  config = {
    bucket         = "myproject-terraform-state"
    key            = "${path_relative_to_include()}/terraform.tfstate"
    region         = "eu-central-1"
    encrypt        = true
    dynamodb_table = "terraform-locks"
  }
}

generate "provider" {
  path      = "provider.tf"
  if_exists = "overwrite"
  contents  = <<EOF
provider "aws" {
  region = "eu-central-1"
}
EOF
}
```

**`environments/dev/terragrunt.hcl`**

```hcl
include "root" {
  path = find_in_parent_folders()
}

inputs = {
  environment = "dev"
}
```

**`environments/dev/vpc/terragrunt.hcl`**

```hcl
include "root" {
  path = find_in_parent_folders()
}

terraform {
  source = "../../../modules/vpc"
}

inputs = {
  name               = "dev"
  cidr_block         = "10.0.0.0/16"
  availability_zones = ["eu-central-1a", "eu-central-1b"]
  single_nat_gateway = true
}
```

**`environments/prod/vpc/terragrunt.hcl`**

```hcl
include "root" {
  path = find_in_parent_folders()
}

terraform {
  source = "../../../modules/vpc"
}

inputs = {
  name               = "prod"
  cidr_block         = "10.1.0.0/16"
  availability_zones = ["eu-central-1a", "eu-central-1b", "eu-central-1c"]
  single_nat_gateway = false
}
```

Terragrunt generates backend configuration and provider blocks automatically, eliminating the most repetitive parts of the directory-per-environment approach.

### `.tfvars` Files Per Environment

The simplest approach uses a single configuration directory with separate variable files:

```
infrastructure/
  main.tf
  variables.tf
  outputs.tf
  environments/
    dev.tfvars
    staging.tfvars
    prod.tfvars
```

**`environments/dev.tfvars`**

```hcl
environment        = "dev"
cidr_block         = "10.0.0.0/16"
instance_type      = "t3.micro"
min_size           = 1
max_size            = 2
single_nat_gateway = true
```

**`environments/prod.tfvars`**

```hcl
environment        = "prod"
cidr_block         = "10.1.0.0/16"
instance_type      = "m5.large"
min_size           = 3
max_size           = 10
single_nat_gateway = false
```

Usage:

```
terraform plan -var-file="environments/dev.tfvars"
terraform plan -var-file="environments/prod.tfvars"
```

This works well for small projects but becomes problematic as environments diverge.

### Variable Precedence Order

Terraform resolves variable values in this order (later sources override earlier ones):

1. **Default value** in the `variable` block definition
2. **`terraform.tfvars`** file (auto-loaded if present)
3. **`*.auto.tfvars`** files (auto-loaded, alphabetical order)
4. **`-var-file`** flag (in order specified)
5. **`TF_VAR_*` environment variables**
6. **`-var`** flag (in order specified)

Example showing precedence:

```hcl
variable "instance_type" {
  type    = string
  default = "t3.micro"
}
```

If `terraform.tfvars` contains `instance_type = "t3.small"`, and you run:

```
TF_VAR_instance_type=t3.medium terraform plan -var-file="prod.tfvars" -var="instance_type=t3.large"
```

And `prod.tfvars` contains `instance_type = "m5.large"`, the final value is `t3.large` because `-var` has the highest precedence.

### `terraform.tfvars` vs `-var-file` vs Environment Variables vs `-var`

| Method | Use case | Pros | Cons |
|---|---|---|---|
| `terraform.tfvars` | Defaults for the directory | Auto-loaded, no flags needed | Only one per directory |
| `*.auto.tfvars` | Shared defaults | Auto-loaded, supports multiple files | Implicit loading can surprise |
| `-var-file` | Environment-specific values | Explicit, clear which file is used | Must remember the flag |
| `TF_VAR_*` env vars | CI/CD secrets, dynamic values | No files needed, works with secrets | Invisible (not in code review) |
| `-var` | One-off overrides, debugging | Highest precedence, immediate | Not reproducible, easy to forget |

### Tradeoff Matrix: All Multi-Environment Approaches

| Factor | Workspaces | Directory-per-env | Terragrunt | `.tfvars` files |
|---|---|---|---|---|
| **Code duplication** | None | Moderate (`main.tf` per env) | Minimal (`terragrunt.hcl` per env) | None |
| **State isolation** | Separate state per workspace | Separate state per directory | Separate state per directory | Single state (dangerous) or workspace-based |
| **Risk of cross-env contamination** | High (wrong workspace selected) | Very low (separate directories) | Very low (separate directories) | High (wrong var-file) |
| **Ability to differ between envs** | Limited (same resources) | Full (different `main.tf`) | Full (different inputs) | Limited (same resources) |
| **Learning curve** | Low | Low | Medium (Terragrunt syntax) | Low |
| **Tooling required** | Terraform only | Terraform only | Terraform + Terragrunt | Terraform only |
| **CI/CD complexity** | Medium (must select workspace) | Low (cd to directory) | Medium (terragrunt commands) | Medium (must pass var-file) |
| **Scalability** | Poor (> 5 envs gets confusing) | Good | Excellent | Poor |
| **Best for** | Ephemeral/identical environments | Most production setups | Large orgs, many environments | Small projects, few resources |

### Full Example Directory Structures

**Directory-per-environment (recommended for most teams):**

```
project/
  infrastructure/
    modules/
      vpc/
        main.tf
        variables.tf
        outputs.tf
      ecs/
        main.tf
        variables.tf
        outputs.tf
      rds/
        main.tf
        variables.tf
        outputs.tf
    environments/
      dev/
        main.tf
        variables.tf
        outputs.tf
        terraform.tfvars
        backend.tf
      staging/
        main.tf
        variables.tf
        outputs.tf
        terraform.tfvars
        backend.tf
      prod/
        main.tf
        variables.tf
        outputs.tf
        terraform.tfvars
        backend.tf
```

**Terragrunt (recommended for large organizations):**

```
project/
  infrastructure/
    terragrunt.hcl
    modules/
      vpc/
        main.tf
        variables.tf
        outputs.tf
      ecs/
        main.tf
        variables.tf
        outputs.tf
    environments/
      dev/
        terragrunt.hcl
        vpc/
          terragrunt.hcl
        ecs/
          terragrunt.hcl
        rds/
          terragrunt.hcl
      staging/
        terragrunt.hcl
        vpc/
          terragrunt.hcl
        ecs/
          terragrunt.hcl
        rds/
          terragrunt.hcl
      prod/
        terragrunt.hcl
        vpc/
          terragrunt.hcl
        ecs/
          terragrunt.hcl
        rds/
          terragrunt.hcl
```

---

## 18. Multi-Account & Multi-Region

Production AWS environments almost always span multiple accounts (security isolation) and often multiple regions (latency, compliance, disaster recovery). Terraform handles both through provider aliases and `assume_role` configuration.

### Provider Aliases

A provider alias lets you configure the same provider multiple times with different settings:

```hcl
provider "aws" {
  region = "eu-central-1"
}

provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
}

resource "aws_s3_bucket" "primary" {
  bucket = "${var.project_name}-data-eu"
}

resource "aws_s3_bucket" "replica" {
  provider = aws.us_east_1

  bucket = "${var.project_name}-data-us"
}
```

Resources use the default provider (no alias) unless you specify `provider = aws.<alias>`.

For ACM certificates used by CloudFront (which requires `us-east-1`):

```hcl
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
}

resource "aws_acm_certificate" "cdn" {
  provider = aws.us_east_1

  domain_name       = "cdn.example.com"
  validation_method = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_cloudfront_distribution" "cdn" {
  viewer_certificate {
    acm_certificate_arn = aws_acm_certificate.cdn.arn
    ssl_support_method  = "sni-only"
  }

  enabled             = true
  default_root_object = "index.html"

  origin {
    domain_name = aws_s3_bucket.primary.bucket_regional_domain_name
    origin_id   = "s3"

    s3_origin_config {
      origin_access_identity = aws_cloudfront_origin_access_identity.oai.cloudfront_access_identity_path
    }
  }

  default_cache_behavior {
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    target_origin_id       = "s3"
    viewer_protocol_policy = "redirect-to-https"

    forwarded_values {
      query_string = false
      cookies {
        forward = "none"
      }
    }
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }
}
```

### `assume_role` in Provider Config

To manage resources in a different AWS account, configure the provider to assume a role in that account:

```hcl
provider "aws" {
  region = "eu-central-1"
}

provider "aws" {
  alias  = "staging"
  region = "eu-central-1"

  assume_role {
    role_arn     = "arn:aws:iam::222222222222:role/TerraformRole"
    session_name = "terraform-staging"
    external_id  = "terraform-staging-access"
  }
}

provider "aws" {
  alias  = "production"
  region = "eu-central-1"

  assume_role {
    role_arn     = "arn:aws:iam::333333333333:role/TerraformRole"
    session_name = "terraform-production"
    external_id  = "terraform-production-access"
  }
}
```

Now you can create resources in any account:

```hcl
resource "aws_s3_bucket" "staging_data" {
  provider = aws.staging

  bucket = "staging-application-data"
}

resource "aws_s3_bucket" "prod_data" {
  provider = aws.production

  bucket = "prod-application-data"
}
```

### Cross-Account Resource Access

Many AWS services need cross-account IAM policies. Here is a pattern for allowing a Lambda in Account A to read from an S3 bucket in Account B:

```hcl
provider "aws" {
  alias  = "account_a"
  region = "eu-central-1"

  assume_role {
    role_arn = "arn:aws:iam::111111111111:role/TerraformRole"
  }
}

provider "aws" {
  alias  = "account_b"
  region = "eu-central-1"

  assume_role {
    role_arn = "arn:aws:iam::222222222222:role/TerraformRole"
  }
}

resource "aws_s3_bucket" "shared_data" {
  provider = aws.account_b

  bucket = "shared-data-bucket"
}

resource "aws_s3_bucket_policy" "cross_account" {
  provider = aws.account_b

  bucket = aws_s3_bucket.shared_data.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AllowCrossAccountRead"
        Effect    = "Allow"
        Principal = {
          AWS = aws_iam_role.lambda_role.arn
        }
        Action = [
          "s3:GetObject",
          "s3:ListBucket"
        ]
        Resource = [
          aws_s3_bucket.shared_data.arn,
          "${aws_s3_bucket.shared_data.arn}/*"
        ]
      }
    ]
  })
}

resource "aws_iam_role" "lambda_role" {
  provider = aws.account_a

  name = "lambda-cross-account-reader"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "lambda.amazonaws.com"
        }
        Action = "sts:AssumeRole"
      }
    ]
  })
}

resource "aws_iam_role_policy" "lambda_s3_access" {
  provider = aws.account_a

  name = "s3-cross-account-access"
  role = aws_iam_role.lambda_role.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "s3:GetObject",
          "s3:ListBucket"
        ]
        Resource = [
          aws_s3_bucket.shared_data.arn,
          "${aws_s3_bucket.shared_data.arn}/*"
        ]
      }
    ]
  })
}
```

### AWS Organizations Integration

For organizations with many accounts, use `aws_organizations_account` data sources to dynamically look up account IDs:

```hcl
data "aws_organizations_organization" "current" {}

data "aws_organizations_organizational_unit_descendant_accounts" "workloads" {
  parent_id = "ou-abc1-23456789"
}

locals {
  workload_account_ids = [for account in data.aws_organizations_organizational_unit_descendant_accounts.workloads.accounts : account.id]
}

resource "aws_s3_bucket_policy" "shared" {
  bucket = aws_s3_bucket.shared.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AllowOrgAccounts"
        Effect    = "Allow"
        Principal = "*"
        Action    = ["s3:GetObject"]
        Resource  = "${aws_s3_bucket.shared.arn}/*"
        Condition = {
          StringEquals = {
            "aws:PrincipalOrgID" = data.aws_organizations_organization.current.id
          }
        }
      }
    ]
  })
}
```

> **Note:** Using `aws:PrincipalOrgID` in bucket policies is much more maintainable than listing individual account IDs. Any new account added to the organization automatically gets access. This is a best practice for organization-wide shared resources.

### Hub-and-Spoke Patterns

In a hub-and-spoke model, a central "hub" account (often called "shared services" or "networking") hosts common infrastructure, and "spoke" accounts contain workloads:

```hcl
provider "aws" {
  alias  = "hub"
  region = "eu-central-1"

  assume_role {
    role_arn = "arn:aws:iam::100000000000:role/TerraformRole"
  }
}

provider "aws" {
  alias  = "spoke_dev"
  region = "eu-central-1"

  assume_role {
    role_arn = "arn:aws:iam::200000000000:role/TerraformRole"
  }
}

provider "aws" {
  alias  = "spoke_prod"
  region = "eu-central-1"

  assume_role {
    role_arn = "arn:aws:iam::300000000000:role/TerraformRole"
  }
}

resource "aws_vpc" "hub" {
  provider = aws.hub

  cidr_block           = "10.0.0.0/16"
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = {
    Name = "hub-vpc"
  }
}

resource "aws_vpc" "spoke_dev" {
  provider = aws.spoke_dev

  cidr_block           = "10.1.0.0/16"
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = {
    Name = "spoke-dev-vpc"
  }
}

resource "aws_vpc" "spoke_prod" {
  provider = aws.spoke_prod

  cidr_block           = "10.2.0.0/16"
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = {
    Name = "spoke-prod-vpc"
  }
}

resource "aws_vpc_peering_connection" "hub_to_dev" {
  provider = aws.hub

  vpc_id        = aws_vpc.hub.id
  peer_vpc_id   = aws_vpc.spoke_dev.id
  peer_owner_id = "200000000000"
  auto_accept   = false

  tags = {
    Name = "hub-to-dev"
  }
}

resource "aws_vpc_peering_connection_accepter" "dev_accept" {
  provider = aws.spoke_dev

  vpc_peering_connection_id = aws_vpc_peering_connection.hub_to_dev.id
  auto_accept               = true

  tags = {
    Name = "hub-to-dev"
  }
}

resource "aws_vpc_peering_connection" "hub_to_prod" {
  provider = aws.hub

  vpc_id        = aws_vpc.hub.id
  peer_vpc_id   = aws_vpc.spoke_prod.id
  peer_owner_id = "300000000000"
  auto_accept   = false

  tags = {
    Name = "hub-to-prod"
  }
}

resource "aws_vpc_peering_connection_accepter" "prod_accept" {
  provider = aws.spoke_prod

  vpc_peering_connection_id = aws_vpc_peering_connection.hub_to_prod.id
  auto_accept               = true

  tags = {
    Name = "hub-to-prod"
  }
}
```

> **Note:** For organizations with more than a handful of accounts, consider AWS Transit Gateway instead of VPC peering. Transit Gateway acts as a central router and scales to thousands of VPCs without the N-squared peering problem. Terraform manages Transit Gateway attachments cleanly.

### Region-Aware Modules

Build modules that accept a provider so the caller controls which region (and account) the module deploys into:

```hcl
variable "providers" {
  description = "Map of region to provider configuration"
  type        = map(any)
  default     = {}
}

variable "regions" {
  type = list(object({
    name       = string
    cidr_block = string
    azs        = list(string)
  }))
}
```

A simpler pattern passes the provider explicitly at the module call site:

```hcl
provider "aws" {
  alias  = "eu"
  region = "eu-central-1"
}

provider "aws" {
  alias  = "us"
  region = "us-east-1"
}

module "vpc_eu" {
  source = "./modules/vpc"

  providers = {
    aws = aws.eu
  }

  name               = "app-eu"
  cidr_block         = "10.0.0.0/16"
  availability_zones = ["eu-central-1a", "eu-central-1b", "eu-central-1c"]
}

module "vpc_us" {
  source = "./modules/vpc"

  providers = {
    aws = aws.us
  }

  name               = "app-us"
  cidr_block         = "10.1.0.0/16"
  availability_zones = ["us-east-1a", "us-east-1b", "us-east-1c"]
}
```

The module itself does not need to know about regions. It uses the default `aws` provider, which the caller maps to whichever alias they choose.

### Full Example: Multi-Account S3 Replication

Cross-region, cross-account S3 replication with all necessary IAM roles:

```hcl
provider "aws" {
  alias  = "source"
  region = "eu-central-1"

  assume_role {
    role_arn = "arn:aws:iam::111111111111:role/TerraformRole"
  }
}

provider "aws" {
  alias  = "destination"
  region = "us-east-1"

  assume_role {
    role_arn = "arn:aws:iam::222222222222:role/TerraformRole"
  }
}

resource "aws_s3_bucket" "source" {
  provider = aws.source
  bucket   = "myapp-data-eu-source"
}

resource "aws_s3_bucket_versioning" "source" {
  provider = aws.source
  bucket   = aws_s3_bucket.source.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket" "destination" {
  provider = aws.destination
  bucket   = "myapp-data-us-replica"
}

resource "aws_s3_bucket_versioning" "destination" {
  provider = aws.destination
  bucket   = aws_s3_bucket.destination.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_iam_role" "replication" {
  provider = aws.source
  name     = "s3-replication-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "s3.amazonaws.com"
        }
        Action = "sts:AssumeRole"
      }
    ]
  })
}

resource "aws_iam_role_policy" "replication" {
  provider = aws.source
  name     = "s3-replication-policy"
  role     = aws_iam_role.replication.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "s3:GetReplicationConfiguration",
          "s3:ListBucket"
        ]
        Resource = aws_s3_bucket.source.arn
      },
      {
        Effect = "Allow"
        Action = [
          "s3:GetObjectVersionForReplication",
          "s3:GetObjectVersionAcl",
          "s3:GetObjectVersionTagging"
        ]
        Resource = "${aws_s3_bucket.source.arn}/*"
      },
      {
        Effect = "Allow"
        Action = [
          "s3:ReplicateObject",
          "s3:ReplicateDelete",
          "s3:ReplicateTags"
        ]
        Resource = "${aws_s3_bucket.destination.arn}/*"
      }
    ]
  })
}

resource "aws_s3_bucket_replication_configuration" "source_to_dest" {
  provider = aws.source

  role   = aws_iam_role.replication.arn
  bucket = aws_s3_bucket.source.id

  rule {
    id     = "replicate-all"
    status = "Enabled"

    destination {
      bucket        = aws_s3_bucket.destination.arn
      storage_class = "STANDARD_IA"

      account = "222222222222"

      access_control_translation {
        owner = "Destination"
      }
    }
  }

  depends_on = [
    aws_s3_bucket_versioning.source,
    aws_s3_bucket_versioning.destination
  ]
}

resource "aws_s3_bucket_policy" "destination_allow_replication" {
  provider = aws.destination
  bucket   = aws_s3_bucket.destination.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "AllowReplicationFromSource"
        Effect = "Allow"
        Principal = {
          AWS = aws_iam_role.replication.arn
        }
        Action = [
          "s3:ReplicateObject",
          "s3:ReplicateDelete",
          "s3:ReplicateTags",
          "s3:ObjectOwnerOverrideToBucketOwner"
        ]
        Resource = "${aws_s3_bucket.destination.arn}/*"
      }
    ]
  })
}
```

### Full Example: Cross-Account IAM Roles

A common pattern where a central "tools" account needs to deploy into workload accounts:

```hcl
provider "aws" {
  alias  = "tools"
  region = "eu-central-1"

  assume_role {
    role_arn = "arn:aws:iam::100000000000:role/TerraformRole"
  }
}

provider "aws" {
  alias  = "workload"
  region = "eu-central-1"

  assume_role {
    role_arn = "arn:aws:iam::200000000000:role/TerraformRole"
  }
}

resource "aws_iam_role" "deployer" {
  provider = aws.tools
  name     = "cross-account-deployer"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "codebuild.amazonaws.com"
        }
        Action = "sts:AssumeRole"
      }
    ]
  })
}

resource "aws_iam_role_policy" "deployer_assume" {
  provider = aws.tools
  name     = "assume-workload-role"
  role     = aws_iam_role.deployer.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "sts:AssumeRole"
        Resource = aws_iam_role.deployment_target.arn
      }
    ]
  })
}

resource "aws_iam_role" "deployment_target" {
  provider = aws.workload
  name     = "deployment-target"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          AWS = aws_iam_role.deployer.arn
        }
        Action = "sts:AssumeRole"
        Condition = {
          StringEquals = {
            "sts:ExternalId" = "deploy-to-workload"
          }
        }
      }
    ]
  })
}

resource "aws_iam_role_policy" "deployment_target_permissions" {
  provider = aws.workload
  name     = "deployment-permissions"
  role     = aws_iam_role.deployment_target.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "ecs:UpdateService",
          "ecs:DescribeServices",
          "ecs:RegisterTaskDefinition",
          "ecs:DeregisterTaskDefinition",
          "ecs:DescribeTaskDefinition",
          "ecr:GetAuthorizationToken",
          "ecr:BatchCheckLayerAvailability",
          "ecr:GetDownloadUrlForLayer",
          "ecr:BatchGetImage",
          "logs:CreateLogGroup",
          "logs:CreateLogStream",
          "logs:PutLogEvents",
          "iam:PassRole"
        ]
        Resource = "*"
      }
    ]
  })
}
```

> **Note:** Always use `sts:ExternalId` conditions on cross-account assume-role policies. This prevents the "confused deputy" problem where a compromised service in one account could assume roles in another account. The external ID acts as a shared secret between the trusting and trusted accounts.# Part V: Security & Compliance

---

## 19. Secrets Management

Secrets are the most dangerous thing in your Terraform codebase. A leaked database password, an exposed API key, or a committed AWS credential can compromise your entire infrastructure in minutes. Terraform makes it easy to manage infrastructure, but it also makes it easy to accidentally store secrets in plaintext -- in state files, in version control, or in CI logs. This section covers every major approach to handling secrets properly.

### Sensitive Variables

Terraform has a built-in mechanism to mark variables as sensitive. When you set `sensitive = true`, Terraform redacts the value from CLI output and from `terraform plan` / `terraform apply` displays:

```hcl
variable "database_password" {
  type      = string
  sensitive = true
}

resource "aws_db_instance" "main" {
  engine               = "postgres"
  engine_version       = "15.4"
  instance_class       = "db.t3.micro"
  allocated_storage    = 20
  db_name              = "appdb"
  username             = "admin"
  password             = var.database_password
  skip_final_snapshot  = true
}
```

When you run `terraform plan`, instead of showing the actual password, Terraform displays `(sensitive value)`. This prevents accidental exposure in CI logs and terminal output.

> **Note:** Marking a variable as `sensitive` does NOT prevent it from being stored in the Terraform state file. The state file will still contain the plaintext value. This is a display-only protection. You must encrypt your state file at rest (S3 backend with SSE, for example) and restrict access to it.

### Sensitive Outputs

If an output references a sensitive value, you must also mark the output as sensitive. Terraform will refuse to display it otherwise:

```hcl
output "database_connection_string" {
  value     = "postgresql://admin:${var.database_password}@${aws_db_instance.main.endpoint}/appdb"
  sensitive = true
}

output "database_endpoint" {
  value = aws_db_instance.main.endpoint
}
```

The first output is redacted in CLI output. The second is displayed normally because it contains no sensitive data. If you forget to mark an output as sensitive but it references a sensitive variable, Terraform will throw an error and refuse to plan.

### SOPS Integration for Encrypting tfvars

Mozilla SOPS encrypts files in place, leaving keys visible but encrypting values. This lets you commit encrypted secrets to version control safely. The workflow is:

1. Create a plaintext `.tfvars` file.
2. Encrypt it with SOPS.
3. Commit the encrypted file.
4. Decrypt at plan/apply time.

First, create a `.sops.yaml` configuration at the repo root:

```yaml
creation_rules:
  - path_regex: \.enc\.tfvars$
    kms: "arn:aws:kms:us-east-1:111122223333:key/abcd1234-ab12-cd34-ef56-abcdef123456"
```

Encrypt a tfvars file:

```bash
sops --encrypt secrets.tfvars > secrets.enc.tfvars
```

Your `secrets.enc.tfvars` now contains encrypted values that are safe to commit. To use them with Terraform:

```bash
sops --decrypt secrets.enc.tfvars > secrets.tfvars
terraform apply -var-file=secrets.tfvars
rm secrets.tfvars
```

Or in a single pipeline step:

```bash
sops --decrypt secrets.enc.tfvars | terraform apply -var-file=/dev/stdin
```

You can also use the `sops` Terraform provider to decrypt inline:

```hcl
terraform {
  required_providers {
    sops = {
      source  = "carlpett/sops"
      version = "~> 1.0"
    }
  }
}

provider "sops" {}

data "sops_file" "secrets" {
  source_file = "secrets.enc.json"
}

resource "aws_db_instance" "main" {
  engine               = "postgres"
  engine_version       = "15.4"
  instance_class       = "db.t3.micro"
  allocated_storage    = 20
  db_name              = "appdb"
  username             = "admin"
  password             = data.sops_file.secrets.data["database_password"]
  skip_final_snapshot  = true
}
```

### AWS Secrets Manager Data Source

AWS Secrets Manager is a fully managed service for storing and rotating secrets. You can create secrets through the console or CLI and then reference them in Terraform using a data source. This is the "never-in-state" approach -- the secret value exists in Secrets Manager, and Terraform reads it at plan/apply time without storing the creation of the secret itself:

```hcl
data "aws_secretsmanager_secret" "db_creds" {
  name = "prod/database/credentials"
}

data "aws_secretsmanager_secret_version" "db_creds" {
  secret_id = data.aws_secretsmanager_secret.db_creds.id
}

locals {
  db_creds = jsondecode(data.aws_secretsmanager_secret_version.db_creds.secret_string)
}

resource "aws_db_instance" "main" {
  engine               = "postgres"
  engine_version       = "15.4"
  instance_class       = "db.t3.micro"
  allocated_storage    = 20
  db_name              = "appdb"
  username             = local.db_creds["username"]
  password             = local.db_creds["password"]
  skip_final_snapshot  = true
}
```

If you also want Terraform to manage the secret resource itself (creating the secret, but not the secret value):

```hcl
resource "aws_secretsmanager_secret" "db_creds" {
  name                    = "prod/database/credentials"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_rotation" "db_creds" {
  secret_id           = aws_secretsmanager_secret.db_creds.id
  rotation_lambda_arn = aws_lambda_function.secret_rotator.arn

  rotation_rules {
    automatically_after_days = 30
  }
}
```

> **Note:** When you use a data source to read a secret, the secret value still ends up in the Terraform state. The advantage is that you are not managing the secret lifecycle through Terraform -- someone or something else creates and rotates the secret. But the state file will contain the value after a plan/apply.

### AWS SSM Parameter Store Data Source

SSM Parameter Store is simpler and cheaper than Secrets Manager. It supports `String`, `StringList`, and `SecureString` (encrypted with KMS) parameter types:

```hcl
data "aws_ssm_parameter" "db_password" {
  name            = "/prod/database/password"
  with_decryption = true
}

data "aws_ssm_parameter" "api_key" {
  name            = "/prod/api/external-key"
  with_decryption = true
}

resource "aws_db_instance" "main" {
  engine               = "postgres"
  engine_version       = "15.4"
  instance_class       = "db.t3.micro"
  allocated_storage    = 20
  db_name              = "appdb"
  username             = "admin"
  password             = data.aws_ssm_parameter.db_password.value
  skip_final_snapshot  = true
}

resource "aws_lambda_function" "api" {
  function_name = "api-handler"
  runtime       = "nodejs20.x"
  handler       = "index.handler"
  role          = aws_iam_role.lambda_role.arn
  filename      = "lambda.zip"

  environment {
    variables = {
      API_KEY = data.aws_ssm_parameter.api_key.value
    }
  }
}
```

To create SSM parameters with Terraform (useful for non-secret configuration that you want to manage as code):

```hcl
resource "aws_ssm_parameter" "app_config" {
  name  = "/prod/app/feature-flags"
  type  = "String"
  value = jsonencode({
    enable_new_ui    = true
    max_upload_size  = 104857600
  })
}

resource "aws_ssm_parameter" "db_password" {
  name   = "/prod/database/password"
  type   = "SecureString"
  value  = var.database_password
  key_id = aws_kms_key.secrets.arn
}
```

### HashiCorp Vault Provider

Vault is a dedicated secrets management platform. It provides dynamic secrets (short-lived credentials generated on demand), encryption as a service, and fine-grained access control. The Terraform Vault provider lets you read secrets from Vault during plan/apply:

```hcl
terraform {
  required_providers {
    vault = {
      source  = "hashicorp/vault"
      version = "~> 4.0"
    }
  }
}

provider "vault" {
  address = "https://vault.internal.company.com:8200"
}

data "vault_generic_secret" "db_creds" {
  path = "secret/data/prod/database"
}

resource "aws_db_instance" "main" {
  engine               = "postgres"
  engine_version       = "15.4"
  instance_class       = "db.t3.micro"
  allocated_storage    = 20
  db_name              = "appdb"
  username             = data.vault_generic_secret.db_creds.data["username"]
  password             = data.vault_generic_secret.db_creds.data["password"]
  skip_final_snapshot  = true
}
```

For dynamic AWS credentials (Vault generates temporary IAM credentials on the fly):

```hcl
data "vault_aws_access_credentials" "deploy" {
  backend = "aws"
  role    = "terraform-deploy"
  type    = "sts"
}

provider "aws" {
  region     = "us-east-1"
  access_key = data.vault_aws_access_credentials.deploy.access_key
  secret_key = data.vault_aws_access_credentials.deploy.secret_key
  token      = data.vault_aws_access_credentials.deploy.security_token
}
```

This is the gold standard for CI/CD: no long-lived AWS credentials anywhere. Vault generates temporary credentials that expire after the Terraform run completes.

### .tfvars and .gitignore Best Practices

Never commit plaintext secret files. Your `.gitignore` should include:

```
*.tfvars
!example.tfvars
!terraform.tfvars.example
.terraform/
*.tfstate
*.tfstate.backup
*.tfplan
```

Create a template file that documents what variables are expected without containing real values:

```hcl
database_password = "REPLACE_ME"
api_key           = "REPLACE_ME"
```

Name this file `terraform.tfvars.example` or `example.tfvars` and commit it. The actual `terraform.tfvars` stays out of version control.

### Environment Variables for Secrets

Terraform reads environment variables prefixed with `TF_VAR_` and maps them to input variables. This is the simplest approach for CI/CD:

```bash
export TF_VAR_database_password="supersecretpassword"
export TF_VAR_api_key="ak_live_abcdef123456"
terraform apply
```

In a CI pipeline (GitHub Actions example):

```yaml
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: hashicorp/setup-terraform@v3
      - name: Terraform Apply
        env:
          TF_VAR_database_password: ${{ secrets.DB_PASSWORD }}
          TF_VAR_api_key: ${{ secrets.API_KEY }}
        run: |
          terraform init
          terraform apply -auto-approve
```

The variables in your Terraform code do not need any special configuration -- they just need to exist:

```hcl
variable "database_password" {
  type      = string
  sensitive = true
}

variable "api_key" {
  type      = string
  sensitive = true
}
```

### Never-in-State Strategies

The most secure approach is to ensure secrets never pass through Terraform at all. Instead of Terraform setting the database password, you let the database service generate it, or you use an external process:

Strategy 1: Let AWS generate and manage the password:

```hcl
resource "aws_rds_cluster" "main" {
  cluster_identifier      = "prod-cluster"
  engine                  = "aurora-postgresql"
  engine_version          = "15.4"
  master_username         = "admin"
  manage_master_user_password = true
  database_name           = "appdb"
}
```

With `manage_master_user_password = true`, AWS generates the password automatically and stores it in Secrets Manager. The password never appears in your Terraform code or state.

Strategy 2: Use `ignore_changes` and set the password out-of-band:

```hcl
resource "aws_db_instance" "main" {
  engine               = "postgres"
  engine_version       = "15.4"
  instance_class       = "db.t3.micro"
  allocated_storage    = 20
  db_name              = "appdb"
  username             = "admin"
  password             = "initial-password-change-me"
  skip_final_snapshot  = true

  lifecycle {
    ignore_changes = [password]
  }
}
```

After the initial creation, immediately change the password through the AWS CLI or console. The `ignore_changes` directive tells Terraform to never try to manage that attribute again. The state file will contain the stale initial password, not the real one.

Strategy 3: Use only data sources for secrets -- never create secret resources through Terraform:

```hcl
data "aws_secretsmanager_secret_version" "db_creds" {
  secret_id = "prod/database/credentials"
}

locals {
  db_creds = jsondecode(data.aws_secretsmanager_secret_version.db_creds.secret_string)
}
```

The secret is created and rotated entirely outside of Terraform. Terraform only reads it.

### Tradeoff Table: Secrets Management Approaches

| Approach | Cost | Rotation | Complexity | Secret in State? | Best For |
|---|---|---|---|---|---|
| `sensitive = true` variable | Free | Manual | Low | Yes | Small teams, simple setups |
| Environment variables (`TF_VAR_`) | Free | Manual | Low | Yes | CI/CD pipelines |
| SOPS encrypted tfvars | Free | Manual | Medium | Yes | Teams wanting encrypted VCS |
| AWS SSM Parameter Store | Free tier generous | Manual or custom Lambda | Low | Yes (via data source) | AWS-native, config + secrets |
| AWS Secrets Manager | $0.40/secret/month | Built-in auto-rotation | Medium | Yes (via data source) | Production databases, API keys |
| HashiCorp Vault | Self-hosted or $$$  | Dynamic (automatic) | High | Yes (via data source) | Enterprise, multi-cloud, dynamic secrets |
| `manage_master_user_password` | Secrets Manager pricing | AWS-managed | Low | No | RDS/Aurora password management |
| `ignore_changes` + out-of-band | Free | Manual | Medium | Stale value only | Legacy systems, one-time setup |

> **Note:** Every approach that uses a data source to read a secret will still place that secret value in the Terraform state file. The "never-in-state" label specifically means Terraform never *creates* or *manages* the secret resource. True "never touches state" requires approaches like `manage_master_user_password` or keeping secrets entirely outside Terraform's reach.

---

## 20. Security Scanning

Writing Terraform code is only half the battle. The other half is making sure that code does not create insecure infrastructure. A misconfigured S3 bucket, an overly permissive security group, or an unencrypted database can be caught automatically before it ever reaches production. This section covers every major tool and how to wire them together.

### tfsec

tfsec is a static analysis tool specifically designed for Terraform. It scans your HCL files and flags security issues against a library of hundreds of built-in rules.

Installation:

```bash
brew install tfsec
```

Basic usage:

```bash
tfsec .
```

tfsec will scan all `.tf` files in the current directory and output findings with severity levels (CRITICAL, HIGH, MEDIUM, LOW). Each finding includes the rule ID, a description, and a link to documentation.

Configuration via `.tfsec.yml` (place in your Terraform root):

```yaml
severity_overrides:
  aws-s3-enable-bucket-logging: LOW
  aws-ec2-no-public-ingress-sgr: CRITICAL

exclude:
  - aws-s3-enable-versioning

minimum_severity: MEDIUM
```

Inline ignores for specific resources:

```hcl
resource "aws_security_group_rule" "allow_http" {
  type              = "ingress"
  from_port         = 80
  to_port           = 80
  protocol          = "tcp"
  cidr_blocks       = ["0.0.0.0/0"] #tfsec:ignore:aws-ec2-no-public-ingress-sgr
  security_group_id = aws_security_group.alb.id
}
```

Custom check example (`.tfsec/custom_checks.json`):

```json
{
  "checks": [
    {
      "code": "CUS001",
      "description": "S3 buckets must have a Name tag",
      "impact": "Resources without names are hard to identify",
      "resolution": "Add a Name tag to the bucket",
      "requiredTypes": ["resource"],
      "requiredLabels": ["aws_s3_bucket"],
      "severity": "MEDIUM",
      "matchSpec": {
        "name": "tags",
        "action": "contains",
        "value": "Name"
      }
    }
  ]
}
```

### checkov

checkov is a broader IaC scanning tool from Bridgecrew (now Palo Alto). It supports Terraform, CloudFormation, Kubernetes manifests, Dockerfiles, and more. It has over 1000 built-in policies.

Installation:

```bash
pip install checkov
```

Basic usage:

```bash
checkov -d .
checkov -f main.tf
checkov -d . --framework terraform
```

Output filtering:

```bash
checkov -d . --check CKV_AWS_18,CKV_AWS_19
checkov -d . --skip-check CKV_AWS_18
checkov -d . --compact
checkov -d . -o json > checkov-results.json
```

Custom policy in Python (`custom_policies/s3_naming.py`):

```python
from checkov.terraform.checks.resource.base_resource_check import BaseResourceCheck
from checkov.common.models.enums import CheckResult, CheckCategories

class S3NamingConvention(BaseResourceCheck):
    def __init__(self):
        name = "Ensure S3 bucket follows naming convention"
        id = "CKV_CUSTOM_1"
        supported_resources = ["aws_s3_bucket"]
        categories = [CheckCategories.CONVENTION]
        super().__init__(name=name, id=id, categories=categories, supported_resources=supported_resources)

    def scan_resource_conf(self, conf):
        bucket_name = conf.get("bucket", [""])[0]
        if bucket_name.startswith("prod-") or bucket_name.startswith("staging-"):
            return CheckResult.PASSED
        return CheckResult.FAILED

check = S3NamingConvention()
```

Run with custom policies:

```bash
checkov -d . --external-checks-dir ./custom_policies
```

Inline suppression in Terraform:

```hcl
resource "aws_s3_bucket" "public_assets" {
  #checkov:skip=CKV_AWS_18:This bucket intentionally serves public assets
  bucket = "prod-public-assets"
}
```

### Trivy for IaC Scanning

Trivy (from Aqua Security) is best known for container image scanning, but it also scans Terraform, CloudFormation, and Kubernetes manifests.

Installation:

```bash
brew install trivy
```

Usage:

```bash
trivy config .
trivy config --severity HIGH,CRITICAL .
trivy config --format json --output trivy-results.json .
```

Trivy uses the same Rego policy engine as OPA, so you can write custom rules. It also has built-in checks aligned with CIS benchmarks and AWS best practices.

Configuration via `trivy.yaml`:

```yaml
severity:
  - HIGH
  - CRITICAL
scan:
  skip-dirs:
    - modules/deprecated
    - test/fixtures
```

### Sentinel (HashiCorp Policy as Code)

Sentinel is HashiCorp's enterprise policy-as-code framework. It is deeply integrated with Terraform Cloud and Terraform Enterprise. Sentinel policies run between the plan and apply stages, and they can enforce or advise.

A Sentinel policy that requires all S3 buckets to have encryption:

```python
import "tfplan/v2" as tfplan

s3_buckets = filter tfplan.resource_changes as _, rc {
    rc.type is "aws_s3_bucket" and
    (rc.change.actions contains "create" or rc.change.actions contains "update")
}

require_encryption = rule {
    all s3_buckets as _, bucket {
        bucket.change.after.server_side_encryption_configuration is not null
    }
}

main = rule {
    require_encryption
}
```

A Sentinel policy that enforces tagging:

```python
import "tfplan/v2" as tfplan

required_tags = ["Environment", "Team", "CostCenter"]

all_resources = filter tfplan.resource_changes as _, rc {
    rc.change.actions contains "create" or rc.change.actions contains "update"
}

taggable_resources = filter all_resources as _, rc {
    rc.change.after.tags is not null
}

has_required_tags = rule {
    all taggable_resources as _, resource {
        all required_tags as tag {
            resource.change.after.tags contains tag
        }
    }
}

main = rule {
    has_required_tags
}
```

Sentinel policies are organized into policy sets with enforcement levels:

| Level | Behavior |
|---|---|
| `advisory` | Warns but does not block apply |
| `soft-mandatory` | Blocks apply, but authorized users can override |
| `hard-mandatory` | Blocks apply, no override possible |

### OPA / Conftest

Open Policy Agent (OPA) with Conftest is the open-source alternative to Sentinel. You write policies in Rego and evaluate them against Terraform plan JSON output.

Generate a plan JSON:

```bash
terraform plan -out=tfplan.binary
terraform show -json tfplan.binary > tfplan.json
```

A Conftest policy (`policy/s3.rego`):

```rego
package main

deny[msg] {
    resource := input.resource_changes[_]
    resource.type == "aws_s3_bucket"
    actions := resource.change.actions
    actions[_] == "create"
    not resource.change.after.tags.Environment
    msg := sprintf("S3 bucket '%s' must have an Environment tag", [resource.name])
}

deny[msg] {
    resource := input.resource_changes[_]
    resource.type == "aws_security_group_rule"
    resource.change.after.type == "ingress"
    resource.change.after.cidr_blocks[_] == "0.0.0.0/0"
    resource.change.after.from_port == 22
    msg := sprintf("Security group rule '%s' allows SSH from the internet", [resource.name])
}
```

Run it:

```bash
conftest test tfplan.json
```

### Pre-commit Hooks Setup

Pre-commit hooks catch issues before code is even committed. The `.pre-commit-config.yaml` file defines which hooks run:

```yaml
repos:
  - repo: https://github.com/antonbabenko/pre-commit-terraform
    rev: v1.96.1
    hooks:
      - id: terraform_fmt
      - id: terraform_validate
      - id: terraform_tflint
        args:
          - --args=--config=__GIT_WORKING_DIR__/.tflint.hcl
      - id: terraform_tfsec
        args:
          - --args=--minimum-severity=HIGH
      - id: terraform_checkov
        args:
          - --args=--quiet
          - --args=--compact

  - repo: https://github.com/pre-commit/pre-commit-hooks
    rev: v4.6.0
    hooks:
      - id: check-merge-conflict
      - id: detect-private-key
      - id: end-of-file-fixer
      - id: trailing-whitespace

  - repo: https://github.com/gitleaks/gitleaks
    rev: v8.18.4
    hooks:
      - id: gitleaks
```

Install and run:

```bash
pip install pre-commit
pre-commit install
pre-commit run --all-files
```

### Integrating Scanners in CI Pipelines

A complete GitHub Actions workflow that runs all scanners:

```yaml
name: Terraform Security Scan

on:
  pull_request:
    paths:
      - "**.tf"
      - "**.tfvars"

jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Setup Terraform
        uses: hashicorp/setup-terraform@v3

      - name: Terraform Init
        run: terraform init -backend=false

      - name: Terraform Validate
        run: terraform validate

      - name: Terraform Format Check
        run: terraform fmt -check -recursive

      - name: tfsec
        uses: aquasecurity/tfsec-action@v1.0.3
        with:
          soft_fail: false
          additional_args: --minimum-severity HIGH

      - name: checkov
        uses: bridgecrewio/checkov-action@v12
        with:
          directory: .
          framework: terraform
          quiet: true
          compact: true
          skip_check: CKV_AWS_18

      - name: Trivy IaC Scan
        uses: aquasecurity/trivy-action@master
        with:
          scan-type: config
          scan-ref: .
          severity: HIGH,CRITICAL
          exit-code: 1

      - name: Conftest
        run: |
          terraform plan -out=tfplan.binary
          terraform show -json tfplan.binary > tfplan.json
          conftest test tfplan.json --policy policy/
```

### Common Findings and How to Fix Them

Here are the most frequent security scanner findings and their Terraform fixes:

**1. S3 bucket without encryption:**

```hcl
resource "aws_s3_bucket_server_side_encryption_configuration" "main" {
  bucket = aws_s3_bucket.main.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.main.arn
    }
    bucket_key_enabled = true
  }
}
```

**2. S3 bucket with public access:**

```hcl
resource "aws_s3_bucket_public_access_block" "main" {
  bucket                  = aws_s3_bucket.main.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
```

**3. Security group allowing ingress from 0.0.0.0/0:**

```hcl
resource "aws_security_group_rule" "ssh" {
  type                     = "ingress"
  from_port                = 22
  to_port                  = 22
  protocol                 = "tcp"
  source_security_group_id = aws_security_group.bastion.id
  security_group_id        = aws_security_group.app.id
}
```

**4. RDS instance without encryption:**

```hcl
resource "aws_db_instance" "main" {
  engine               = "postgres"
  engine_version       = "15.4"
  instance_class       = "db.t3.micro"
  allocated_storage    = 20
  storage_encrypted    = true
  kms_key_id           = aws_kms_key.rds.arn
  skip_final_snapshot  = true
}
```

**5. CloudTrail without log file validation:**

```hcl
resource "aws_cloudtrail" "main" {
  name                       = "org-trail"
  s3_bucket_name             = aws_s3_bucket.cloudtrail.id
  enable_log_file_validation = true
  is_multi_region_trail      = true
  enable_logging             = true

  event_selector {
    read_write_type           = "All"
    include_management_events = true
  }
}
```

**6. EBS volume without encryption:**

```hcl
resource "aws_ebs_encryption_by_default" "enabled" {
  enabled = true
}

resource "aws_ebs_default_kms_key" "main" {
  key_arn = aws_kms_key.ebs.arn
}
```

**7. ALB without HTTPS redirect:**

```hcl
resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate.main.arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.main.arn
  }
}
```

**8. Lambda function without X-Ray tracing:**

```hcl
resource "aws_lambda_function" "main" {
  function_name = "api-handler"
  runtime       = "nodejs20.x"
  handler       = "index.handler"
  role          = aws_iam_role.lambda.arn
  filename      = "lambda.zip"

  tracing_config {
    mode = "Active"
  }
}
```

**9. CloudWatch log group without encryption:**

```hcl
resource "aws_cloudwatch_log_group" "app" {
  name              = "/app/production"
  retention_in_days = 90
  kms_key_id        = aws_kms_key.logs.arn
}
```

**10. ECR repository without image scanning:**

```hcl
resource "aws_ecr_repository" "app" {
  name                 = "app"
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  encryption_configuration {
    encryption_type = "KMS"
    kms_key         = aws_kms_key.ecr.arn
  }
}
```

**11. IAM policy with wildcard actions:**

```hcl
data "aws_iam_policy_document" "lambda" {
  statement {
    effect = "Allow"
    actions = [
      "s3:GetObject",
      "s3:PutObject",
    ]
    resources = [
      "${aws_s3_bucket.uploads.arn}/*",
    ]
  }

  statement {
    effect = "Allow"
    actions = [
      "s3:ListBucket",
    ]
    resources = [
      aws_s3_bucket.uploads.arn,
    ]
  }
}
```

---

## 21. IAM Deep Dive

IAM is the most important and most misunderstood AWS service. Every single API call to AWS is evaluated by IAM. Understanding how policy evaluation works is essential for writing secure Terraform configurations.

### Policy Evaluation Logic

AWS IAM uses a specific evaluation algorithm for every API request. The core rule is: **everything is denied by default, and an explicit deny always wins over any allow.**

The full evaluation order:

1. **Explicit deny check.** If any applicable policy contains an explicit `"Effect": "Deny"` that matches the request, the request is denied. Full stop. No amount of allows can override an explicit deny.

2. **Organization SCPs.** If the account is in an AWS Organization, Service Control Policies are evaluated. SCPs are a ceiling -- they define the maximum possible permissions. If the SCP does not allow the action, the request is denied even if the identity has an allow policy.

3. **Resource-based policies.** If the resource has a resource-based policy (like an S3 bucket policy) that allows the request, AND the caller is in the same account, the request is allowed -- even without an identity-based policy. Cross-account access requires both the resource-based policy and identity-based policy to allow the action.

4. **Permission boundaries.** If the IAM entity has a permission boundary, the action must be allowed by both the permission boundary AND an identity-based policy. The boundary is another ceiling.

5. **Session policies.** If the request comes from an assumed role with session policies, the session policy further constrains what is allowed.

6. **Identity-based policies.** The user/role's attached policies (managed and inline) are evaluated. If any allow statement matches, the request is allowed. If no statement matches, the request is denied (implicit deny).

### The Full Evaluation Flow (Text Diagram)

```
Request arrives
    │
    ▼
Is there an EXPLICIT DENY in any policy?
    │
    ├── YES → DENIED (game over)
    │
    ▼ NO
Is there an SCP? Does it ALLOW the action?
    │
    ├── SCP exists but does NOT allow → DENIED
    │
    ▼ SCP allows (or no SCP)
Is there a resource-based policy that ALLOWs?
    │
    ├── YES (same account) → ALLOWED
    │
    ▼ NO (or cross-account)
Is there a permission boundary?
    │
    ├── YES → Does boundary ALLOW? ──┐
    │                                 │
    │         NO → DENIED             │
    │                                 │
    │         YES ─────────────────── ▼
    │
    ▼ (no boundary)
Is there a session policy?
    │
    ├── YES → Does session policy ALLOW? ──┐
    │                                       │
    │           NO → DENIED                 │
    │                                       │
    │           YES ─────────────────────── ▼
    │
    ▼ (no session policy)
Do identity-based policies ALLOW the action?
    │
    ├── YES → ALLOWED
    │
    ▼ NO
DENIED (implicit deny)
```

### Resource-Based Policies vs Identity-Based Policies

**Identity-based policies** are attached to IAM users, groups, or roles. They say "this entity can do X to resource Y."

**Resource-based policies** are attached to resources (S3 buckets, SQS queues, KMS keys, Lambda functions). They say "entity Z can do X to this resource."

The critical difference is cross-account behavior. For same-account access, either type of policy granting access is sufficient. For cross-account access, both sides must allow the action.

Identity-based policy on a role:

```hcl
data "aws_iam_policy_document" "cross_account_s3" {
  statement {
    effect = "Allow"
    actions = [
      "s3:GetObject",
      "s3:ListBucket",
    ]
    resources = [
      "arn:aws:s3:::other-account-bucket",
      "arn:aws:s3:::other-account-bucket/*",
    ]
  }
}

resource "aws_iam_role_policy" "cross_account_s3" {
  name   = "cross-account-s3-access"
  role   = aws_iam_role.app.id
  policy = data.aws_iam_policy_document.cross_account_s3.json
}
```

Resource-based policy on the S3 bucket (in the other account):

```hcl
data "aws_iam_policy_document" "bucket_policy" {
  statement {
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::111122223333:role/app-role"]
    }
    actions = [
      "s3:GetObject",
      "s3:ListBucket",
    ]
    resources = [
      aws_s3_bucket.shared.arn,
      "${aws_s3_bucket.shared.arn}/*",
    ]
  }
}

resource "aws_s3_bucket_policy" "shared" {
  bucket = aws_s3_bucket.shared.id
  policy = data.aws_iam_policy_document.bucket_policy.json
}
```

Both policies must be in place for cross-account access to work.

### Permission Boundaries

A permission boundary is an IAM policy that sets the maximum permissions an entity can have. It does not grant permissions -- it limits them. This is useful when you want to delegate IAM administration: you allow developers to create roles, but only roles that stay within the boundary.

```hcl
data "aws_iam_policy_document" "boundary" {
  statement {
    effect = "Allow"
    actions = [
      "s3:*",
      "dynamodb:*",
      "lambda:*",
      "logs:*",
      "cloudwatch:*",
      "sqs:*",
      "sns:*",
    ]
    resources = ["*"]
  }

  statement {
    effect = "Deny"
    actions = [
      "iam:*",
      "organizations:*",
      "ec2:*",
      "rds:*",
    ]
    resources = ["*"]
  }
}

resource "aws_iam_policy" "boundary" {
  name   = "developer-boundary"
  policy = data.aws_iam_policy_document.boundary.json
}

resource "aws_iam_role" "developer" {
  name                 = "developer-role"
  permissions_boundary = aws_iam_policy.boundary.arn

  assume_role_policy = data.aws_iam_policy_document.developer_assume.json
}
```

Now, even if someone attaches `AdministratorAccess` to this role, it still cannot perform IAM, Organizations, EC2, or RDS operations.

To allow developers to create roles that are also constrained by the boundary:

```hcl
data "aws_iam_policy_document" "developer_policy" {
  statement {
    effect = "Allow"
    actions = [
      "iam:CreateRole",
      "iam:AttachRolePolicy",
      "iam:PutRolePolicy",
      "iam:DeleteRole",
      "iam:DetachRolePolicy",
      "iam:DeleteRolePolicy",
    ]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "iam:PermissionsBoundary"
      values   = [aws_iam_policy.boundary.arn]
    }
  }

  statement {
    effect = "Allow"
    actions = [
      "iam:PassRole",
    ]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["lambda.amazonaws.com"]
    }
  }
}
```

This ensures that any role a developer creates must also have the same permission boundary attached.

### Service Control Policies (SCPs)

SCPs are attached to AWS Organization OUs or accounts. They define the ceiling of what any principal in that account can do. SCPs do not grant permissions -- they only restrict.

```hcl
resource "aws_organizations_policy" "deny_regions" {
  name        = "deny-unapproved-regions"
  type        = "SERVICE_CONTROL_POLICY"

  content = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "DenyUnapprovedRegions"
        Effect    = "Deny"
        Action    = "*"
        Resource  = "*"
        Condition = {
          StringNotEquals = {
            "aws:RequestedRegion" = ["us-east-1", "us-west-2", "eu-west-1"]
          }
        }
      }
    ]
  })
}

resource "aws_organizations_policy_attachment" "deny_regions" {
  policy_id = aws_organizations_policy.deny_regions.id
  target_id = aws_organizations_organizational_unit.workloads.id
}
```

An SCP that prevents anyone from leaving the organization or disabling CloudTrail:

```hcl
resource "aws_organizations_policy" "guardrails" {
  name = "account-guardrails"
  type = "SERVICE_CONTROL_POLICY"

  content = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "DenyLeaveOrg"
        Effect = "Deny"
        Action = [
          "organizations:LeaveOrganization",
        ]
        Resource = "*"
      },
      {
        Sid    = "DenyCloudTrailModification"
        Effect = "Deny"
        Action = [
          "cloudtrail:StopLogging",
          "cloudtrail:DeleteTrail",
          "cloudtrail:UpdateTrail",
        ]
        Resource = "*"
        Condition = {
          StringNotLike = {
            "aws:PrincipalArn" = "arn:aws:iam::*:role/OrganizationAdmin"
          }
        }
      }
    ]
  })
}
```

### Session Policies

Session policies are passed when assuming a role. They further restrict the session beyond what the role's policies allow. This is useful when you want to give temporary, scoped-down access:

```bash
aws sts assume-role \
  --role-arn arn:aws:iam::111122223333:role/deploy \
  --role-session-name "limited-session" \
  --policy '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"s3:GetObject","Resource":"arn:aws:s3:::my-bucket/*"}]}'
```

In Terraform, you can configure a provider with an assumed role:

```hcl
provider "aws" {
  region = "us-east-1"
  assume_role {
    role_arn     = "arn:aws:iam::111122223333:role/deploy"
    session_name = "terraform-deploy"
    policy       = data.aws_iam_policy_document.session_scope.json
  }
}

data "aws_iam_policy_document" "session_scope" {
  statement {
    effect = "Allow"
    actions = [
      "s3:*",
      "dynamodb:*",
      "lambda:*",
    ]
    resources = ["*"]
  }
}
```

### IAM Policy Simulator Usage

The IAM Policy Simulator lets you test whether a specific action would be allowed or denied for a given principal, without actually performing the action. Use it to validate your Terraform-created policies:

```bash
aws iam simulate-principal-policy \
  --policy-source-arn arn:aws:iam::111122223333:role/app-role \
  --action-names s3:GetObject s3:PutObject s3:DeleteObject \
  --resource-arns "arn:aws:s3:::my-bucket/*"
```

You can also use the simulator from Terraform to validate policies as part of your CI pipeline:

```bash
#!/bin/bash
ROLE_ARN=$(terraform output -raw app_role_arn)

RESULT=$(aws iam simulate-principal-policy \
  --policy-source-arn "$ROLE_ARN" \
  --action-names "s3:DeleteBucket" \
  --resource-arns "arn:aws:s3:::production-data" \
  --query 'EvaluationResults[0].EvalDecision' \
  --output text)

if [ "$RESULT" != "implicitDeny" ] && [ "$RESULT" != "explicitDeny" ]; then
  echo "FAIL: Role can delete production bucket!"
  exit 1
fi
echo "PASS: Role cannot delete production bucket."
```

### Least-Privilege Iteration Workflow

Achieving least-privilege is an iterative process. Here is a practical workflow:

1. **Start with broad permissions** during development using managed policies.
2. **Enable CloudTrail and IAM Access Analyzer.**
3. **Deploy and operate** the application for a representative period (1-2 weeks).
4. **Generate a policy** from Access Analyzer based on actual usage.
5. **Replace the broad policy** with the generated one.
6. **Test thoroughly** in staging before applying to production.

Using Terraform with IAM Access Analyzer:

```hcl
resource "aws_accessanalyzer_analyzer" "main" {
  analyzer_name = "org-analyzer"
  type          = "ORGANIZATION"
}
```

After the analyzer has collected data, generate a policy via the CLI:

```bash
aws accessanalyzer generate-policy \
  --policy-generation-details '{"principalArn":"arn:aws:iam::111122223333:role/app-role"}' \
  --cloud-trail-details '{
    "trails": [{"cloudTrailArn":"arn:aws:cloudtrail:us-east-1:111122223333:trail/main","allRegions":true}],
    "startTime":"2025-01-01T00:00:00Z",
    "endTime":"2025-01-15T00:00:00Z"
  }'
```

### Full Terraform Examples: Policies, Roles, and Permission Boundaries

A complete example creating a Lambda execution role with least-privilege:

```hcl
data "aws_iam_policy_document" "lambda_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

data "aws_iam_policy_document" "lambda_exec" {
  statement {
    effect = "Allow"
    actions = [
      "logs:CreateLogGroup",
      "logs:CreateLogStream",
      "logs:PutLogEvents",
    ]
    resources = [
      "arn:aws:logs:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:log-group:/aws/lambda/${var.function_name}:*",
    ]
  }

  statement {
    effect = "Allow"
    actions = [
      "s3:GetObject",
      "s3:PutObject",
    ]
    resources = [
      "${aws_s3_bucket.uploads.arn}/*",
    ]
  }

  statement {
    effect = "Allow"
    actions = [
      "dynamodb:GetItem",
      "dynamodb:PutItem",
      "dynamodb:Query",
    ]
    resources = [
      aws_dynamodb_table.main.arn,
      "${aws_dynamodb_table.main.arn}/index/*",
    ]
  }

  statement {
    effect = "Allow"
    actions = [
      "secretsmanager:GetSecretValue",
    ]
    resources = [
      aws_secretsmanager_secret.api_key.arn,
    ]
  }
}

data "aws_region" "current" {}
data "aws_caller_identity" "current" {}

resource "aws_iam_role" "lambda" {
  name               = "${var.function_name}-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy" "lambda" {
  name   = "${var.function_name}-policy"
  role   = aws_iam_role.lambda.id
  policy = data.aws_iam_policy_document.lambda_exec.json
}
```

### Common IAM Patterns

**Cross-account access (assume role):**

```hcl
data "aws_iam_policy_document" "cross_account_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::444455556666:root"]
    }
    condition {
      test     = "StringEquals"
      variable = "sts:ExternalId"
      values   = [var.external_id]
    }
  }
}

resource "aws_iam_role" "cross_account" {
  name               = "cross-account-deploy"
  assume_role_policy = data.aws_iam_policy_document.cross_account_assume.json
}
```

**Service-linked role:**

```hcl
resource "aws_iam_service_linked_role" "es" {
  aws_service_name = "es.amazonaws.com"
  description      = "Service-linked role for OpenSearch"
}
```

> **Note:** Service-linked roles are pre-defined by AWS services. You cannot customize their policies. You only create them -- AWS manages the policy. Many services create their service-linked role automatically on first use.

**OIDC federation (GitHub Actions to AWS):**

```hcl
data "tls_certificate" "github" {
  url = "https://token.actions.githubusercontent.com"
}

resource "aws_iam_openid_connect_provider" "github" {
  url             = "https://token.actions.githubusercontent.com"
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = [data.tls_certificate.github.certificates[0].sha1_fingerprint]
}

data "aws_iam_policy_document" "github_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringLike"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:my-org/my-repo:ref:refs/heads/main"]
    }
  }
}

resource "aws_iam_role" "github_actions" {
  name               = "github-actions-deploy"
  assume_role_policy = data.aws_iam_policy_document.github_assume.json
}

resource "aws_iam_role_policy_attachment" "github_actions" {
  role       = aws_iam_role.github_actions.name
  policy_arn = aws_iam_policy.deploy.arn
}
```

This eliminates the need for long-lived AWS credentials in GitHub Actions. The workflow assumes the role using OIDC federation:

```yaml
jobs:
  deploy:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
      contents: read
    steps:
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: arn:aws:iam::111122223333:role/github-actions-deploy
          aws-region: us-east-1
      - uses: actions/checkout@v4
      - run: terraform init && terraform apply -auto-approve
```

---

## 22. Drift Detection & Remediation

Drift happens when the actual state of your infrastructure diverges from what Terraform thinks it should be. It is one of the most common operational problems in IaC-managed environments, and if left unchecked, it erodes confidence in your entire Terraform codebase.

### What Causes Drift

Drift has several common sources:

- **Manual console changes.** Someone "quickly" fixes a security group rule or changes an instance type through the AWS console. The change works, but Terraform does not know about it.
- **Other tools.** AWS CLI scripts, CloudFormation stacks, or SDKs modifying the same resources Terraform manages.
- **Auto-scaling and AWS-managed changes.** Auto Scaling groups change instance counts. AWS patches RDS instances. Certificate renewals update ARNs. ECS services replace tasks.
- **Terraform itself.** If two Terraform workspaces or state files manage overlapping resources, they will fight each other.
- **AWS service defaults.** Some AWS services add default tags, modify configurations, or create associated resources automatically.

### Using terraform plan for Detection

The simplest drift detection is running `terraform plan` with no changes to your code. If the plan shows changes, something has drifted:

```bash
terraform plan -detailed-exitcode
```

Exit codes:
- `0` -- No changes. Infrastructure matches configuration.
- `1` -- Error.
- `2` -- Changes detected. Something has drifted.

This is the foundation of automated drift detection. A CI job that runs `terraform plan -detailed-exitcode` and alerts on exit code 2 catches drift reliably.

### terraform apply -refresh-only

The old `terraform refresh` command (now deprecated) updated the state file to match real-world infrastructure without making any changes. The modern equivalent is:

```bash
terraform apply -refresh-only
```

This tells Terraform: "Do not change any infrastructure. Just update the state file to reflect what actually exists." This is useful when you know drift has occurred and you want to accept the real-world state as the new truth.

```bash
terraform apply -refresh-only -auto-approve
```

> **Note:** Running `refresh-only` is a deliberate decision to accept drift. Only do this when you have confirmed that the real-world state is correct and your Terraform code is what needs updating (or you plan to update your code next). If you refresh state and then run `terraform apply`, Terraform will try to revert infrastructure back to what your code says -- which may undo the manual changes someone needed.

### Automated Drift Detection with Terraform Cloud

Terraform Cloud (and Enterprise) has built-in drift detection. When enabled, it periodically runs a speculative plan and checks for differences:

```hcl
resource "tfe_workspace" "app" {
  name              = "app-production"
  organization      = "my-org"
  assessments_enabled = true
}
```

When Terraform Cloud detects drift, it shows the differences in the UI and can send notifications via Slack, email, or webhooks.

Configuration is done in the workspace settings. The key settings:

| Setting | Description |
|---|---|
| Health Assessments | Enable/disable drift detection |
| Assessment Frequency | How often to check (default: every 24 hours) |
| Notifications | Where to send alerts when drift is detected |

### driftctl

driftctl (from Snyk) is an open-source tool that compares your Terraform state against actual cloud resources. Unlike `terraform plan`, driftctl can detect unmanaged resources -- things that exist in AWS but are not in any Terraform state file.

Installation:

```bash
brew install driftctl
```

Usage:

```bash
driftctl scan
driftctl scan --from tfstate://terraform.tfstate
driftctl scan --from tfstate+s3://my-bucket/terraform.tfstate
```

driftctl reports three categories:

- **Changed:** Resources that exist in both state and AWS but have different attributes.
- **Missing:** Resources in the Terraform state that no longer exist in AWS.
- **Unmanaged:** Resources in AWS that are not in any Terraform state.

To filter by resource type:

```bash
driftctl scan --filter "Type=='aws_s3_bucket'"
driftctl scan --filter "Type=='aws_security_group'"
```

Generate a `.driftignore` file to exclude known unmanaged resources (AWS-created defaults, etc.):

```
*
!aws_s3_bucket
!aws_security_group
!aws_iam_role
!aws_lambda_function
```

Or exclude specific resources:

```
aws_iam_role.aws-service-role/*
aws_security_group.default
```

### Remediation Strategies

When you detect drift, you have three options:

**Option 1: Apply to revert drift.** Run `terraform apply` to force infrastructure back to what your code says. This is the default and most common approach:

```bash
terraform plan
terraform apply
```

**Option 2: Import to adopt drift.** If the manual change was correct and you want to keep it, update your Terraform code to match the real world, then verify with a plan:

```bash
terraform plan
```

If the plan still shows differences because a resource was created outside Terraform:

```bash
terraform import aws_security_group.new_sg sg-0123456789abcdef0
```

Then add the corresponding resource block to your code:

```hcl
resource "aws_security_group" "new_sg" {
  name        = "manually-created-sg"
  description = "Security group created manually, now managed by Terraform"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port       = 443
    to_port         = 443
    protocol        = "tcp"
    cidr_blocks     = ["10.0.0.0/8"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
```

Using the newer `import` block (Terraform 1.5+):

```hcl
import {
  to = aws_security_group.new_sg
  id = "sg-0123456789abcdef0"
}

resource "aws_security_group" "new_sg" {
  name        = "manually-created-sg"
  description = "Security group created manually, now managed by Terraform"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port       = 443
    to_port         = 443
    protocol        = "tcp"
    cidr_blocks     = ["10.0.0.0/8"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
```

**Option 3: Remove from state.** If a resource should no longer be managed by Terraform (it was moved to another workspace, or it should be managed manually going forward):

```bash
terraform state rm aws_security_group.old_sg
```

Or with the `removed` block (Terraform 1.7+):

```hcl
removed {
  from = aws_security_group.old_sg

  lifecycle {
    destroy = false
  }
}
```

### When to Accept Drift vs When to Fix It

| Scenario | Action | Reason |
|---|---|---|
| Someone changed a security group in the console | Fix (apply) | Security configuration must match code |
| Auto Scaling changed the desired count | Accept (refresh-only) | ASG is supposed to manage instance count |
| AWS added default tags to resources | Update code + refresh | Keep code and state aligned |
| Someone created a new resource outside Terraform | Import | Bring it under IaC management |
| A resource was deleted outside Terraform | Either recreate (apply) or remove from state | Depends on whether the resource is still needed |
| ECS task definition revision changed | Accept | ECS manages task revisions during deployments |
| RDS minor version changed by maintenance | Update code | Keep code reflecting reality |

> **Note:** The key principle is: **Terraform code should always reflect the intended state of your infrastructure.** If drift reveals that the real world is correct and your code is wrong, update your code. If drift reveals that someone made an unauthorized change, revert with `terraform apply`.

### Setting Up Scheduled Drift Detection

A GitHub Actions workflow that checks for drift on a schedule:

```yaml
name: Drift Detection

on:
  schedule:
    - cron: "0 8 * * *"
  workflow_dispatch:

jobs:
  detect-drift:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
      contents: read
      issues: write
    steps:
      - uses: actions/checkout@v4

      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: arn:aws:iam::111122223333:role/drift-detector
          aws-region: us-east-1

      - uses: hashicorp/setup-terraform@v3

      - name: Terraform Init
        run: terraform init

      - name: Check for Drift
        id: plan
        run: |
          terraform plan -detailed-exitcode -out=drift.tfplan 2>&1 | tee plan-output.txt
          echo "exitcode=$?" >> "$GITHUB_OUTPUT"
        continue-on-error: true

      - name: Create Issue on Drift
        if: steps.plan.outputs.exitcode == '2'
        uses: actions/github-script@v7
        with:
          script: |
            const fs = require('fs');
            const planOutput = fs.readFileSync('plan-output.txt', 'utf8');
            const truncated = planOutput.length > 60000
              ? planOutput.substring(0, 60000) + '\n... (truncated)'
              : planOutput;
            await github.rest.issues.create({
              owner: context.repo.owner,
              repo: context.repo.repo,
              title: `Infrastructure Drift Detected - ${new Date().toISOString().split('T')[0]}`,
              body: `## Drift Detection Report\n\nDrift was detected in the infrastructure.\n\n<details>\n<summary>Terraform Plan Output</summary>\n\n\`\`\`\n${truncated}\n\`\`\`\n\n</details>\n\nPlease review and remediate.`,
              labels: ['drift', 'infrastructure']
            });
```

### Full Workflow Example

Here is a complete drift detection and remediation workflow combining multiple tools:

**Step 1: Scheduled detection (runs daily)**

```bash
#!/bin/bash
set -euo pipefail

WORKSPACE="production"
SLACK_WEBHOOK="${SLACK_WEBHOOK_URL}"

cd "/opt/terraform/${WORKSPACE}"

terraform init -input=false > /dev/null 2>&1

PLAN_OUTPUT=$(terraform plan -detailed-exitcode -no-color 2>&1) || true
EXIT_CODE=$?

if [ "$EXIT_CODE" -eq 2 ]; then
  DRIFT_SUMMARY=$(echo "$PLAN_OUTPUT" | grep -E "^  [~+\-]" | head -20)

  curl -s -X POST "$SLACK_WEBHOOK" \
    -H 'Content-type: application/json' \
    -d "{
      \"text\": \"Drift detected in ${WORKSPACE}\",
      \"blocks\": [
        {
          \"type\": \"section\",
          \"text\": {
            \"type\": \"mrkdwn\",
            \"text\": \"*Infrastructure Drift Detected*\nWorkspace: \`${WORKSPACE}\`\n\`\`\`${DRIFT_SUMMARY}\`\`\`\"
          }
        }
      ]
    }"
fi
```

**Step 2: Investigate the drift**

```bash
terraform plan -no-color > drift-report.txt

terraform show -json | jq '.values.root_module.resources[] | select(.name == "drifted_resource") | .values'
```

**Step 3: Decide on remediation**

If the drift should be reverted:

```bash
terraform apply
```

If the drift should be accepted and code updated:

```bash
terraform apply -refresh-only -auto-approve

terraform plan
```

At this point, `terraform plan` might show that Terraform wants to change things back. Update your `.tf` files to match the refreshed state, then verify:

```bash
terraform plan
```

The plan should show "No changes" once your code matches reality.

**Step 4: Prevent future drift**

Add a `lifecycle` block to resources that are known to drift due to external processes:

```hcl
resource "aws_autoscaling_group" "app" {
  name                = "app-asg"
  min_size            = 1
  max_size            = 10
  desired_capacity    = 2
  vpc_zone_identifier = aws_subnet.private[*].id

  launch_template {
    id      = aws_launch_template.app.id
    version = "$Latest"
  }

  lifecycle {
    ignore_changes = [desired_capacity]
  }
}

resource "aws_ecs_service" "app" {
  name            = "app"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.app.arn
  desired_count   = 2

  lifecycle {
    ignore_changes = [task_definition, desired_count]
  }
}
```

> **Note:** Use `ignore_changes` sparingly and deliberately. Every ignored attribute is an attribute that can drift silently. Document why each ignore is needed. A good practice is to add a note in your code review explaining the rationale -- for example, "ECS deployment pipeline updates task_definition outside Terraform" or "ASG scaling policies manage desired_capacity."

Lock down console access and enforce a policy that all changes go through Terraform. The best drift prevention is cultural: teams that commit to making all changes through code have almost no drift. Teams that allow "quick fixes" in the console will fight drift forever.
# Part VI: AWS Architecture Patterns

---

## 23. Networking Patterns

Networking is the foundation of every AWS deployment. A poorly designed VPC creates security holes, makes debugging painful, and leads to runaway NAT Gateway bills. This section covers how to build production-grade networks with Terraform and the tradeoffs between different connectivity options.

### Public/Private/Isolated Subnet Design

A well-architected VPC uses three tiers of subnets:

- **Public subnets** have a route to an Internet Gateway. Resources here get public IP addresses and can communicate directly with the internet. Use these for load balancers, bastion hosts, and NAT Gateways.
- **Private subnets** route outbound internet traffic through a NAT Gateway or NAT instance. Resources here can reach the internet (to pull packages, call external APIs) but are not directly reachable from the internet. Use these for application servers, ECS tasks, and Lambda functions that need internet access.
- **Isolated subnets** have no route to the internet at all. Resources here can only communicate within the VPC or through VPC endpoints. Use these for databases, ElastiCache clusters, and anything that should never touch the public internet.

This separation is not optional for production workloads. Putting a database in a public subnet "because it's easier" is a security incident waiting to happen.

### Full Terraform Example: Production-Grade 3-Tier VPC

This is a complete, production-ready VPC spanning 3 availability zones with all three subnet tiers:

```hcl
variable "vpc_cidr" {
  type    = string
  default = "10.0.0.0/16"
}

variable "environment" {
  type    = string
  default = "prod"
}

variable "project_name" {
  type    = string
  default = "myapp"
}

data "aws_availability_zones" "available" {
  state = "available"
}

locals {
  azs = slice(data.aws_availability_zones.available.names, 0, 3)

  public_subnets   = ["10.0.1.0/24", "10.0.2.0/24", "10.0.3.0/24"]
  private_subnets  = ["10.0.11.0/24", "10.0.12.0/24", "10.0.13.0/24"]
  isolated_subnets = ["10.0.21.0/24", "10.0.22.0/24", "10.0.23.0/24"]
}

resource "aws_vpc" "main" {
  cidr_block           = var.vpc_cidr
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = {
    Name = "${var.project_name}-${var.environment}"
  }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${var.project_name}-${var.environment}-igw"
  }
}

resource "aws_subnet" "public" {
  count                   = 3
  vpc_id                  = aws_vpc.main.id
  cidr_block              = local.public_subnets[count.index]
  availability_zone       = local.azs[count.index]
  map_public_ip_on_launch = true

  tags = {
    Name = "${var.project_name}-${var.environment}-public-${local.azs[count.index]}"
    Tier = "public"
  }
}

resource "aws_subnet" "private" {
  count             = 3
  vpc_id            = aws_vpc.main.id
  cidr_block        = local.private_subnets[count.index]
  availability_zone = local.azs[count.index]

  tags = {
    Name = "${var.project_name}-${var.environment}-private-${local.azs[count.index]}"
    Tier = "private"
  }
}

resource "aws_subnet" "isolated" {
  count             = 3
  vpc_id            = aws_vpc.main.id
  cidr_block        = local.isolated_subnets[count.index]
  availability_zone = local.azs[count.index]

  tags = {
    Name = "${var.project_name}-${var.environment}-isolated-${local.azs[count.index]}"
    Tier = "isolated"
  }
}

resource "aws_eip" "nat" {
  count  = 3
  domain = "vpc"

  tags = {
    Name = "${var.project_name}-${var.environment}-nat-${local.azs[count.index]}"
  }
}

resource "aws_nat_gateway" "main" {
  count         = 3
  allocation_id = aws_eip.nat[count.index].id
  subnet_id     = aws_subnet.public[count.index].id

  tags = {
    Name = "${var.project_name}-${var.environment}-nat-${local.azs[count.index]}"
  }

  depends_on = [aws_internet_gateway.main]
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }

  tags = {
    Name = "${var.project_name}-${var.environment}-public"
  }
}

resource "aws_route_table_association" "public" {
  count          = 3
  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}

resource "aws_route_table" "private" {
  count  = 3
  vpc_id = aws_vpc.main.id

  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.main[count.index].id
  }

  tags = {
    Name = "${var.project_name}-${var.environment}-private-${local.azs[count.index]}"
  }
}

resource "aws_route_table_association" "private" {
  count          = 3
  subnet_id      = aws_subnet.private[count.index].id
  route_table_id = aws_route_table.private[count.index].id
}

resource "aws_route_table" "isolated" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${var.project_name}-${var.environment}-isolated"
  }
}

resource "aws_route_table_association" "isolated" {
  count          = 3
  subnet_id      = aws_subnet.isolated[count.index].id
  route_table_id = aws_route_table.isolated.id
}
```

Notice that each private subnet gets its own NAT Gateway and route table. This is critical for high availability -- if one AZ goes down, the other private subnets continue to function. The isolated route table has no routes to the internet at all. The only way resources in isolated subnets can reach AWS services is through VPC endpoints.

> **Note:** Running 3 NAT Gateways costs roughly $100/month before data processing charges. For non-production environments, you can use a single NAT Gateway to save money, accepting the AZ-failure risk. See the cost optimization section for details.

### NAT Gateways vs NAT Instances vs VPC Endpoints

When resources in private subnets need to reach the internet or AWS services, you have three options. Each has dramatically different cost, performance, and operational characteristics.

**NAT Gateway** is the managed AWS service:

```hcl
resource "aws_nat_gateway" "main" {
  allocation_id = aws_eip.nat.id
  subnet_id     = aws_subnet.public[0].id

  tags = {
    Name = "${var.project_name}-nat"
  }
}
```

**NAT Instance** is a self-managed EC2 instance running NAT software:

```hcl
data "aws_ami" "nat" {
  most_recent = true
  owners      = ["amazon"]

  filter {
    name   = "name"
    values = ["amzn-ami-vpc-nat-*"]
  }

  filter {
    name   = "architecture"
    values = ["x86_64"]
  }
}

resource "aws_instance" "nat" {
  ami                    = data.aws_ami.nat.id
  instance_type          = "t3.micro"
  subnet_id              = aws_subnet.public[0].id
  source_dest_check      = false
  vpc_security_group_ids = [aws_security_group.nat.id]

  tags = {
    Name = "${var.project_name}-nat-instance"
  }
}

resource "aws_security_group" "nat" {
  name_prefix = "${var.project_name}-nat-"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = [var.vpc_cidr]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
```

**VPC Endpoint** (Gateway type) avoids NAT entirely for supported AWS services:

```hcl
resource "aws_vpc_endpoint" "s3" {
  vpc_id       = aws_vpc.main.id
  service_name = "com.amazonaws.${data.aws_region.current.name}.s3"

  route_table_ids = aws_route_table.private[*].id

  tags = {
    Name = "${var.project_name}-s3-endpoint"
  }
}

resource "aws_vpc_endpoint" "dynamodb" {
  vpc_id       = aws_vpc.main.id
  service_name = "com.amazonaws.${data.aws_region.current.name}.dynamodb"

  route_table_ids = aws_route_table.private[*].id

  tags = {
    Name = "${var.project_name}-dynamodb-endpoint"
  }
}

data "aws_region" "current" {}
```

| Criteria | NAT Gateway | NAT Instance | VPC Endpoint (Gateway) |
|---|---|---|---|
| **Hourly cost** | ~$0.045/hr ($32/mo) | From $0.0042/hr (t3.nano, ~$3/mo) | Free |
| **Data processing** | $0.045/GB | None (standard EC2 network) | Free |
| **Bandwidth** | Up to 100 Gbps | Limited by instance type | Service-native |
| **Availability** | Managed, AZ-resilient | You manage failover | Highly available |
| **Maintenance** | None | Patching, monitoring, failover | None |
| **Supported targets** | Any internet destination | Any internet destination | S3 and DynamoDB only (Gateway type) |
| **Best for** | Production workloads needing internet | Dev/test with light traffic | AWS service access without internet |

> **Note:** Gateway VPC endpoints (S3, DynamoDB) are free. Interface VPC endpoints (all other services) cost ~$0.01/hr per AZ plus $0.01/GB. Even with that cost, interface endpoints are often cheaper than NAT Gateway data processing charges for high-volume AWS API traffic.

### Transit Gateway: Multi-VPC Connectivity

Transit Gateway is a regional hub that connects VPCs, VPN connections, and Direct Connect gateways through a single centralized router. It replaces the mesh of VPC peering connections that becomes unmanageable beyond a few VPCs.

```hcl
resource "aws_ec2_transit_gateway" "main" {
  description                     = "Main transit gateway"
  default_route_table_association = "enable"
  default_route_table_propagation = "enable"
  dns_support                     = "enable"
  auto_accept_shared_attachments  = "disable"

  tags = {
    Name = "${var.project_name}-tgw"
  }
}

resource "aws_ec2_transit_gateway_vpc_attachment" "vpc_a" {
  transit_gateway_id = aws_ec2_transit_gateway.main.id
  vpc_id             = aws_vpc.vpc_a.id
  subnet_ids         = aws_subnet.vpc_a_private[*].id

  transit_gateway_default_route_table_association = true
  transit_gateway_default_route_table_propagation = true

  tags = {
    Name = "vpc-a-attachment"
  }
}

resource "aws_ec2_transit_gateway_vpc_attachment" "vpc_b" {
  transit_gateway_id = aws_ec2_transit_gateway.main.id
  vpc_id             = aws_vpc.vpc_b.id
  subnet_ids         = aws_subnet.vpc_b_private[*].id

  transit_gateway_default_route_table_association = true
  transit_gateway_default_route_table_propagation = true

  tags = {
    Name = "vpc-b-attachment"
  }
}

resource "aws_route" "vpc_a_to_tgw" {
  count                  = length(aws_route_table.vpc_a_private)
  route_table_id         = aws_route_table.vpc_a_private[count.index].id
  destination_cidr_block = "10.1.0.0/16"
  transit_gateway_id     = aws_ec2_transit_gateway.main.id
}

resource "aws_route" "vpc_b_to_tgw" {
  count                  = length(aws_route_table.vpc_b_private)
  route_table_id         = aws_route_table.vpc_b_private[count.index].id
  destination_cidr_block = "10.0.0.0/16"
  transit_gateway_id     = aws_ec2_transit_gateway.main.id
}
```

Transit Gateway charges $0.05/hr per attachment (~$36/mo per VPC) plus $0.02/GB of data processed. For two VPCs, VPC peering is cheaper. For three or more, Transit Gateway wins on simplicity and often on cost when you factor in operational overhead.

### VPC Peering: Setup and Limitations

VPC peering creates a direct, private network connection between two VPCs. Traffic stays on the AWS backbone and never touches the internet.

```hcl
resource "aws_vpc_peering_connection" "ab" {
  vpc_id      = aws_vpc.vpc_a.id
  peer_vpc_id = aws_vpc.vpc_b.id
  auto_accept = true

  accepter {
    allow_remote_vpc_dns_resolution = true
  }

  requester {
    allow_remote_vpc_dns_resolution = true
  }

  tags = {
    Name = "vpc-a-to-vpc-b"
  }
}

resource "aws_route" "a_to_b" {
  route_table_id            = aws_route_table.vpc_a_private.id
  destination_cidr_block    = aws_vpc.vpc_b.cidr_block
  vpc_peering_connection_id = aws_vpc_peering_connection.ab.id
}

resource "aws_route" "b_to_a" {
  route_table_id            = aws_route_table.vpc_b_private.id
  destination_cidr_block    = aws_vpc.vpc_a.cidr_block
  vpc_peering_connection_id = aws_vpc_peering_connection.ab.id
}
```

VPC peering limitations to know:

- **No transitive routing.** If VPC A peers with VPC B and VPC B peers with VPC C, A cannot reach C through B. You must create a direct peering between A and C.
- **No overlapping CIDRs.** The VPC CIDR ranges must not overlap.
- **No edge routing.** You cannot route through a peering connection to access a VPN, Direct Connect, or internet gateway in the peer VPC.
- **Cross-region peering** works but has higher latency and inter-region data transfer charges.

For cross-account peering, set `auto_accept = false` and create a separate `aws_vpc_peering_connection_accepter` resource in the peer account.

### AWS PrivateLink: Accessing Services Privately

PrivateLink lets you access services through private IP addresses within your VPC, as if the service were running inside your network. It uses Interface VPC endpoints, which create elastic network interfaces in your subnets.

```hcl
resource "aws_vpc_endpoint" "secretsmanager" {
  vpc_id              = aws_vpc.main.id
  service_name        = "com.amazonaws.${data.aws_region.current.name}.secretsmanager"
  vpc_endpoint_type   = "Interface"
  private_dns_enabled = true

  subnet_ids         = aws_subnet.private[*].id
  security_group_ids = [aws_security_group.vpc_endpoints.id]

  tags = {
    Name = "${var.project_name}-secretsmanager-endpoint"
  }
}

resource "aws_vpc_endpoint" "ecr_api" {
  vpc_id              = aws_vpc.main.id
  service_name        = "com.amazonaws.${data.aws_region.current.name}.ecr.api"
  vpc_endpoint_type   = "Interface"
  private_dns_enabled = true

  subnet_ids         = aws_subnet.private[*].id
  security_group_ids = [aws_security_group.vpc_endpoints.id]

  tags = {
    Name = "${var.project_name}-ecr-api-endpoint"
  }
}

resource "aws_vpc_endpoint" "ecr_dkr" {
  vpc_id              = aws_vpc.main.id
  service_name        = "com.amazonaws.${data.aws_region.current.name}.ecr.dkr"
  vpc_endpoint_type   = "Interface"
  private_dns_enabled = true

  subnet_ids         = aws_subnet.private[*].id
  security_group_ids = [aws_security_group.vpc_endpoints.id]

  tags = {
    Name = "${var.project_name}-ecr-dkr-endpoint"
  }
}

resource "aws_security_group" "vpc_endpoints" {
  name_prefix = "${var.project_name}-vpc-endpoints-"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = [var.vpc_cidr]
  }

  tags = {
    Name = "${var.project_name}-vpc-endpoints"
  }
}
```

With `private_dns_enabled = true`, the standard AWS SDK endpoint (e.g., `secretsmanager.eu-central-1.amazonaws.com`) resolves to the private ENI address inside your VPC. Your application code does not change at all -- it just transparently uses the private path.

> **Note:** For ECS Fargate tasks in private subnets pulling images from ECR, you need three endpoints: `ecr.api`, `ecr.dkr`, and the S3 gateway endpoint (ECR stores image layers in S3). Without all three, image pulls will fail or route through NAT Gateway.

### Network ACLs vs Security Groups

Both filter traffic, but they work differently and serve different purposes.

**Security Groups** are stateful firewalls attached to individual resources (ENIs). If you allow inbound traffic on port 443, the response traffic is automatically allowed regardless of outbound rules. They operate at the instance level.

```hcl
resource "aws_security_group" "web" {
  name_prefix = "${var.project_name}-web-"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port       = 443
    to_port         = 443
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${var.project_name}-web"
  }
}
```

**Network ACLs** are stateless firewalls at the subnet level. You must explicitly allow both inbound and outbound traffic, including ephemeral port ranges for return traffic. Rules are evaluated in order by rule number, and the first match wins.

```hcl
resource "aws_network_acl" "private" {
  vpc_id     = aws_vpc.main.id
  subnet_ids = aws_subnet.private[*].id

  ingress {
    rule_no    = 100
    protocol   = "tcp"
    action     = "allow"
    cidr_block = var.vpc_cidr
    from_port  = 443
    to_port    = 443
  }

  ingress {
    rule_no    = 200
    protocol   = "tcp"
    action     = "allow"
    cidr_block = "0.0.0.0/0"
    from_port  = 1024
    to_port    = 65535
  }

  egress {
    rule_no    = 100
    protocol   = "tcp"
    action     = "allow"
    cidr_block = "0.0.0.0/0"
    from_port  = 443
    to_port    = 443
  }

  egress {
    rule_no    = 200
    protocol   = "tcp"
    action     = "allow"
    cidr_block = var.vpc_cidr
    from_port  = 1024
    to_port    = 65535
  }

  tags = {
    Name = "${var.project_name}-private-nacl"
  }
}
```

| Criteria | Security Groups | Network ACLs |
|---|---|---|
| **Level** | Instance (ENI) | Subnet |
| **Statefulness** | Stateful (return traffic automatic) | Stateless (must allow return traffic) |
| **Rule logic** | All rules evaluated, allow-only | Rules evaluated by number, allow + deny |
| **Default** | Deny all inbound, allow all outbound | Allow all inbound and outbound |
| **Use case** | Primary access control for resources | Subnet-level guardrails, blocking known bad IPs |
| **Manageability** | Easy -- reference other SGs by ID | Hard -- ephemeral ports, rule ordering |

> **Note:** In practice, security groups do 95% of the work. Use NACLs only for broad subnet-level deny rules (blocking known malicious CIDRs, preventing accidental exposure) or to satisfy compliance requirements. Do not try to replicate your security group logic in NACLs -- it is painful and error-prone.

### Hub-and-Spoke VPC Design Pattern

The hub-and-spoke (or star) topology uses a central "hub" VPC for shared services (DNS, monitoring, VPN termination, NAT) and "spoke" VPCs for individual workloads. Transit Gateway connects them all.

```hcl
resource "aws_ec2_transit_gateway" "hub" {
  description                     = "Hub transit gateway"
  default_route_table_association = "disable"
  default_route_table_propagation = "disable"

  tags = {
    Name = "${var.project_name}-hub-tgw"
  }
}

resource "aws_ec2_transit_gateway_route_table" "shared" {
  transit_gateway_id = aws_ec2_transit_gateway.hub.id

  tags = {
    Name = "shared-services"
  }
}

resource "aws_ec2_transit_gateway_route_table" "spoke" {
  transit_gateway_id = aws_ec2_transit_gateway.hub.id

  tags = {
    Name = "spoke-isolation"
  }
}

resource "aws_ec2_transit_gateway_vpc_attachment" "hub" {
  transit_gateway_id = aws_ec2_transit_gateway.hub.id
  vpc_id             = aws_vpc.hub.id
  subnet_ids         = aws_subnet.hub_private[*].id

  tags = {
    Name = "hub-attachment"
  }
}

resource "aws_ec2_transit_gateway_route_table_association" "hub" {
  transit_gateway_attachment_id  = aws_ec2_transit_gateway_vpc_attachment.hub.id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.shared.id
}

resource "aws_ec2_transit_gateway_route_table_propagation" "hub_to_spokes" {
  transit_gateway_attachment_id  = aws_ec2_transit_gateway_vpc_attachment.hub.id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.spoke.id
}

resource "aws_ec2_transit_gateway_vpc_attachment" "spoke" {
  for_each = var.spoke_vpcs

  transit_gateway_id = aws_ec2_transit_gateway.hub.id
  vpc_id             = each.value.vpc_id
  subnet_ids         = each.value.subnet_ids

  tags = {
    Name = "${each.key}-attachment"
  }
}

resource "aws_ec2_transit_gateway_route_table_association" "spoke" {
  for_each = var.spoke_vpcs

  transit_gateway_attachment_id  = aws_ec2_transit_gateway_vpc_attachment.spoke[each.key].id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.spoke.id
}

resource "aws_ec2_transit_gateway_route_table_propagation" "spoke_to_hub" {
  for_each = var.spoke_vpcs

  transit_gateway_attachment_id  = aws_ec2_transit_gateway_vpc_attachment.spoke[each.key].id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.shared.id
}
```

The key insight is using two route tables. The `shared` route table has all spoke routes propagated to it, so the hub can reach any spoke. The `spoke` route table only has the hub route propagated, so spokes can reach the hub but not each other directly. This isolation is critical for multi-tenant environments or when different teams own different spokes.

### Connectivity Options Comparison

| Option | Max connections | Cost/month (base) | Data transfer | Transitive routing | Cross-account | Best for |
|---|---|---|---|---|---|---|
| **VPC Peering** | 125 per VPC | Free | Standard inter-AZ/region | No | Yes | 2-3 VPCs, simple connectivity |
| **Transit Gateway** | 5,000 attachments | $36/attachment | $0.02/GB | Yes | Yes (RAM sharing) | 4+ VPCs, hub-and-spoke |
| **PrivateLink** | N/A | $7.50/AZ/endpoint + $0.01/GB | Per-GB processing | N/A | Yes | Service-to-service, SaaS access |
| **VPN over TGW** | 5,000 | $36/attachment + VPN costs | $0.02/GB | Yes | Yes | Hybrid cloud |

---

## 24. Serverless Patterns

Serverless on AWS is dominated by Lambda, API Gateway, and Step Functions. The Terraform configurations for these services are verbose but follow repeatable patterns. This section covers the patterns you actually need in production, including the non-obvious ones that only matter at scale.

### Lambda Cold Starts and Mitigation Strategies

A cold start happens when AWS must create a new execution environment for your Lambda function. This involves downloading your code, starting the runtime, and running your initialization code. Cold starts add 100ms-10s of latency depending on the runtime, package size, and VPC configuration.

**Provisioned Concurrency** keeps a specified number of execution environments warm and initialized at all times:

```hcl
resource "aws_lambda_function" "api" {
  function_name    = "${var.project_name}-api"
  runtime          = "nodejs20.x"
  handler          = "index.handler"
  filename         = data.archive_file.api.output_path
  source_code_hash = data.archive_file.api.output_base64sha256
  role             = aws_iam_role.lambda.arn
  memory_size      = 256
  timeout          = 30

  publish = true

  vpc_config {
    subnet_ids         = aws_subnet.private[*].id
    security_group_ids = [aws_security_group.lambda.id]
  }
}

resource "aws_lambda_alias" "live" {
  name             = "live"
  function_name    = aws_lambda_function.api.function_name
  function_version = aws_lambda_function.api.version
}

resource "aws_lambda_provisioned_concurrency_config" "api" {
  function_name                  = aws_lambda_function.api.function_name
  qualifier                      = aws_lambda_alias.live.name
  provisioned_concurrent_executions = 10
}
```

> **Note:** Provisioned concurrency is billed whether the functions are invoked or not. At $0.0000041667/GB-second, keeping 10 instances of a 256MB function warm costs roughly $26/month. Use it only for latency-sensitive endpoints with predictable traffic patterns.

**Scheduled warm-up with auto-scaling** combines provisioned concurrency with time-based scaling:

```hcl
resource "aws_appautoscaling_target" "lambda" {
  max_capacity       = 50
  min_capacity       = 5
  resource_id        = "function:${aws_lambda_function.api.function_name}:${aws_lambda_alias.live.name}"
  scalable_dimension = "lambda:function:ProvisionedConcurrency"
  service_namespace  = "lambda"
}

resource "aws_appautoscaling_scheduled_action" "morning_scale_up" {
  name               = "morning-scale-up"
  service_namespace  = aws_appautoscaling_target.lambda.service_namespace
  resource_id        = aws_appautoscaling_target.lambda.resource_id
  scalable_dimension = aws_appautoscaling_target.lambda.scalable_dimension

  schedule = "cron(0 7 ? * MON-FRI *)"

  scalable_target_action {
    min_capacity = 20
    max_capacity = 50
  }
}

resource "aws_appautoscaling_scheduled_action" "evening_scale_down" {
  name               = "evening-scale-down"
  service_namespace  = aws_appautoscaling_target.lambda.service_namespace
  resource_id        = aws_appautoscaling_target.lambda.resource_id
  scalable_dimension = aws_appautoscaling_target.lambda.scalable_dimension

  schedule = "cron(0 21 ? * MON-FRI *)"

  scalable_target_action {
    min_capacity = 5
    max_capacity = 50
  }
}

resource "aws_appautoscaling_policy" "lambda_utilization" {
  name               = "lambda-utilization"
  service_namespace  = aws_appautoscaling_target.lambda.service_namespace
  resource_id        = aws_appautoscaling_target.lambda.resource_id
  scalable_dimension = aws_appautoscaling_target.lambda.scalable_dimension
  policy_type        = "TargetTrackingScaling"

  target_tracking_scaling_policy_configuration {
    target_value = 0.7

    predefined_metric_specification {
      predefined_metric_type = "LambdaProvisionedConcurrencyUtilization"
    }
  }
}
```

This configuration keeps 5 instances warm overnight, scales to 20 for business hours, and uses target tracking to automatically adjust based on actual utilization. The 0.7 target means auto-scaling kicks in when 70% of provisioned instances are in use.

**SnapStart** (Java only) takes a snapshot of the initialized execution environment and restores it instead of cold-starting. Configure it via the `snap_start` block:

```hcl
resource "aws_lambda_function" "java_api" {
  function_name    = "${var.project_name}-java-api"
  runtime          = "java21"
  handler          = "com.example.Handler::handleRequest"
  filename         = "${path.module}/target/app.jar"
  source_code_hash = filebase64sha256("${path.module}/target/app.jar")
  role             = aws_iam_role.lambda.arn
  memory_size      = 512
  timeout          = 30

  publish = true

  snap_start {
    apply_on = "PublishedVersions"
  }
}
```

> **Note:** SnapStart reduces Java cold starts from 5-10 seconds to under 200ms. It is free but only works with published versions (not $LATEST). Your code must handle the fact that the snapshot may be restored minutes, hours, or days after initialization -- avoid caching time-sensitive data during init.

### API Gateway: REST API (v1) vs HTTP API (v2)

AWS offers two flavors of API Gateway. REST API came first and has more features. HTTP API is newer, cheaper, and faster for common use cases.

**REST API (v1):**

```hcl
resource "aws_api_gateway_rest_api" "main" {
  name = "${var.project_name}-rest-api"

  endpoint_configuration {
    types = ["REGIONAL"]
  }
}

resource "aws_api_gateway_resource" "items" {
  rest_api_id = aws_api_gateway_rest_api.main.id
  parent_id   = aws_api_gateway_rest_api.main.root_resource_id
  path_part   = "items"
}

resource "aws_api_gateway_method" "get_items" {
  rest_api_id   = aws_api_gateway_rest_api.main.id
  resource_id   = aws_api_gateway_resource.items.id
  http_method   = "GET"
  authorization = "COGNITO_USER_POOLS"
  authorizer_id = aws_api_gateway_authorizer.cognito.id
}

resource "aws_api_gateway_integration" "get_items" {
  rest_api_id             = aws_api_gateway_rest_api.main.id
  resource_id             = aws_api_gateway_resource.items.id
  http_method             = aws_api_gateway_method.get_items.http_method
  type                    = "AWS_PROXY"
  integration_http_method = "POST"
  uri                     = aws_lambda_function.api.invoke_arn
}

resource "aws_api_gateway_authorizer" "cognito" {
  name          = "cognito"
  rest_api_id   = aws_api_gateway_rest_api.main.id
  type          = "COGNITO_USER_POOLS"
  provider_arns = [aws_cognito_user_pool.main.arn]
}

resource "aws_api_gateway_deployment" "main" {
  rest_api_id = aws_api_gateway_rest_api.main.id

  triggers = {
    redeployment = sha256(jsonencode([
      aws_api_gateway_resource.items,
      aws_api_gateway_method.get_items,
      aws_api_gateway_integration.get_items,
    ]))
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_api_gateway_stage" "prod" {
  rest_api_id   = aws_api_gateway_rest_api.main.id
  deployment_id = aws_api_gateway_deployment.main.id
  stage_name    = "prod"

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.api_gateway.arn
  }
}

resource "aws_api_gateway_method_settings" "all" {
  rest_api_id = aws_api_gateway_rest_api.main.id
  stage_name  = aws_api_gateway_stage.prod.stage_name
  method_path = "*/*"

  settings {
    throttling_burst_limit = 100
    throttling_rate_limit  = 50
    metrics_enabled        = true
    logging_level          = "INFO"
  }
}
```

**HTTP API (v2):**

```hcl
resource "aws_apigatewayv2_api" "main" {
  name          = "${var.project_name}-http-api"
  protocol_type = "HTTP"

  cors_configuration {
    allow_origins = ["https://${var.domain_name}"]
    allow_methods = ["GET", "POST", "PUT", "DELETE", "OPTIONS"]
    allow_headers = ["Content-Type", "Authorization"]
    max_age       = 3600
  }
}

resource "aws_apigatewayv2_stage" "prod" {
  api_id      = aws_apigatewayv2_api.main.id
  name        = "prod"
  auto_deploy = true

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.api_gateway.arn
    format = jsonencode({
      requestId      = "$context.requestId"
      ip             = "$context.identity.sourceIp"
      requestTime    = "$context.requestTime"
      httpMethod     = "$context.httpMethod"
      routeKey       = "$context.routeKey"
      status         = "$context.status"
      protocol       = "$context.protocol"
      responseLength = "$context.responseLength"
      integrationError = "$context.integrationErrorMessage"
    })
  }

  default_route_settings {
    throttling_burst_limit = 100
    throttling_rate_limit  = 50
  }
}

resource "aws_apigatewayv2_integration" "lambda" {
  api_id                 = aws_apigatewayv2_api.main.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.api.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "get_items" {
  api_id    = aws_apigatewayv2_api.main.id
  route_key = "GET /items"
  target    = "integrations/${aws_apigatewayv2_integration.lambda.id}"

  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.cognito.id
}

resource "aws_apigatewayv2_authorizer" "cognito" {
  api_id           = aws_apigatewayv2_api.main.id
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]
  name             = "cognito"

  jwt_configuration {
    audience = [aws_cognito_user_pool_client.main.id]
    issuer   = "https://${aws_cognito_user_pool.main.endpoint}"
  }
}
```

Notice how much less Terraform the HTTP API requires. No separate resource/method/integration chain -- just routes and integrations directly.

| Feature | REST API (v1) | HTTP API (v2) |
|---|---|---|
| **Cost per million requests** | $3.50 | $1.00 |
| **Latency** | ~10ms overhead | ~5ms overhead |
| **Payload format** | 1.0 | 1.0 or 2.0 (simpler event) |
| **AWS WAF** | Yes | No |
| **API keys / usage plans** | Yes | No |
| **Request validation** | Yes (models + validators) | No (validate in Lambda) |
| **Resource policies** | Yes | No |
| **Caching** | Built-in (per stage) | No (use CloudFront or DynamoDB) |
| **Cognito authorizer** | Native | JWT authorizer |
| **Lambda authorizer** | Request + Token types | Request type (v2 payload) |
| **WebSocket** | No (separate WebSocket API) | No (separate WebSocket API) |
| **CORS** | Manual (per method/OPTIONS) | Built-in configuration |
| **Auto deploy** | No (manual deployments) | Yes |
| **Best for** | Complex APIs needing WAF, caching, API keys | Simple APIs, cost-sensitive, low-latency |

> **Note:** Start with HTTP API unless you need WAF integration, request validation, or API key management. You can always migrate later, and the 70% cost savings is significant at scale.

### Lambda@Edge vs CloudFront Functions

Both run code at CloudFront edge locations, but they serve different purposes.

**CloudFront Functions** run in the CloudFront distribution itself. They handle lightweight request/response manipulation with sub-millisecond execution times:

```hcl
resource "aws_cloudfront_function" "url_rewrite" {
  name    = "${var.project_name}-url-rewrite"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = file("${path.module}/functions/url-rewrite.js")
}

resource "aws_cloudfront_distribution" "main" {
  origin {
    domain_name = aws_s3_bucket.static.bucket_regional_domain_name
    origin_id   = "s3-static"

    s3_origin_config {
      origin_access_identity = aws_cloudfront_origin_access_identity.main.cloudfront_access_identity_path
    }
  }

  enabled             = true
  default_root_object = "index.html"

  default_cache_behavior {
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    target_origin_id       = "s3-static"
    viewer_protocol_policy = "redirect-to-https"

    forwarded_values {
      query_string = false
      cookies {
        forward = "none"
      }
    }

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.url_rewrite.arn
    }
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}
```

**Lambda@Edge** runs full Lambda functions at edge locations. Use it for heavier processing like authentication, A/B testing, or dynamic origin selection:

```hcl
resource "aws_lambda_function" "edge_auth" {
  provider         = aws.us_east_1
  function_name    = "${var.project_name}-edge-auth"
  runtime          = "nodejs20.x"
  handler          = "index.handler"
  filename         = data.archive_file.edge_auth.output_path
  source_code_hash = data.archive_file.edge_auth.output_base64sha256
  role             = aws_iam_role.edge_lambda.arn
  memory_size      = 128
  timeout          = 5

  publish = true
}

resource "aws_iam_role" "edge_lambda" {
  name = "${var.project_name}-edge-lambda"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action = "sts:AssumeRole"
      Effect = "Allow"
      Principal = {
        Service = [
          "lambda.amazonaws.com",
          "edgelambda.amazonaws.com"
        ]
      }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "edge_lambda_basic" {
  role       = aws_iam_role.edge_lambda.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}
```

> **Note:** Lambda@Edge functions MUST be deployed in us-east-1. CloudFront replicates them to edge locations globally. Use a provider alias for this.

| Feature | CloudFront Functions | Lambda@Edge |
|---|---|---|
| **Runtime** | JavaScript (cloudfront-js-2.0) | Node.js, Python |
| **Max execution time** | 1ms | 5s (viewer) / 30s (origin) |
| **Max memory** | 2 MB | 128-3008 MB |
| **Max package size** | 10 KB | 1 MB (viewer) / 50 MB (origin) |
| **Network access** | No | Yes |
| **File system access** | No | Yes (/tmp) |
| **Request body access** | No | Yes |
| **Triggers** | viewer-request, viewer-response | viewer-request, viewer-response, origin-request, origin-response |
| **Cost per million** | $0.10 | $0.60 + duration |
| **Deploy region** | Global (automatic) | us-east-1 (replicated) |
| **Best for** | URL rewrites, header manipulation, simple redirects | Auth, A/B testing, dynamic origin selection, SEO |

### Event Source Mappings

Lambda can poll event sources like SQS, DynamoDB Streams, and Kinesis. Terraform manages these with `aws_lambda_event_source_mapping`.

**SQS trigger:**

```hcl
resource "aws_sqs_queue" "tasks" {
  name                       = "${var.project_name}-tasks"
  visibility_timeout_seconds = 300
  message_retention_seconds  = 1209600
  receive_wait_time_seconds  = 20

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.tasks_dlq.arn
    maxReceiveCount     = 3
  })
}

resource "aws_sqs_queue" "tasks_dlq" {
  name                      = "${var.project_name}-tasks-dlq"
  message_retention_seconds = 1209600
}

resource "aws_lambda_event_source_mapping" "sqs_tasks" {
  event_source_arn                   = aws_sqs_queue.tasks.arn
  function_name                      = aws_lambda_function.task_processor.arn
  batch_size                         = 10
  maximum_batching_window_in_seconds = 5
  function_response_types            = ["ReportBatchItemFailures"]

  scaling_config {
    maximum_concurrency = 50
  }
}
```

> **Note:** Always set `function_response_types = ["ReportBatchItemFailures"]` for SQS triggers. Without it, a single failed message causes the entire batch to be retried. With it, your function can report which specific messages failed, and only those are retried.

**DynamoDB Streams trigger:**

```hcl
resource "aws_dynamodb_table" "orders" {
  name         = "${var.project_name}-orders"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "orderId"

  attribute {
    name = "orderId"
    type = "S"
  }

  stream_enabled   = true
  stream_view_type = "NEW_AND_OLD_IMAGES"
}

resource "aws_lambda_event_source_mapping" "dynamodb_orders" {
  event_source_arn  = aws_dynamodb_table.orders.stream_arn
  function_name     = aws_lambda_function.order_processor.arn
  starting_position = "LATEST"
  batch_size        = 100

  maximum_batching_window_in_seconds = 10
  maximum_retry_attempts             = 3
  maximum_record_age_in_seconds      = 86400
  bisect_batch_on_function_error     = true
  parallelization_factor             = 5

  destination_config {
    on_failure {
      destination_arn = aws_sqs_queue.stream_failures.arn
    }
  }

  filter_criteria {
    filter {
      pattern = jsonencode({
        eventName = ["INSERT", "MODIFY"]
        dynamodb = {
          NewImage = {
            status = {
              S = ["CONFIRMED"]
            }
          }
        }
      })
    }
  }
}
```

The `filter_criteria` block is critical for DynamoDB Streams. Without it, your Lambda is invoked for every single change to the table, including deletions and updates to fields you do not care about. Filtering happens on the Lambda service side before invocation, so you do not pay for filtered-out records.

**Kinesis trigger:**

```hcl
resource "aws_kinesis_stream" "events" {
  name             = "${var.project_name}-events"
  shard_count      = 2
  retention_period = 168

  stream_mode_details {
    stream_mode = "PROVISIONED"
  }
}

resource "aws_lambda_event_source_mapping" "kinesis_events" {
  event_source_arn  = aws_kinesis_stream.events.arn
  function_name     = aws_lambda_function.event_processor.arn
  starting_position = "LATEST"
  batch_size        = 500

  maximum_batching_window_in_seconds = 15
  maximum_retry_attempts             = 5
  maximum_record_age_in_seconds      = 604800
  bisect_batch_on_function_error     = true
  parallelization_factor             = 10

  destination_config {
    on_failure {
      destination_arn = aws_sqs_queue.kinesis_failures.arn
    }
  }
}
```

### Async Invocation with DLQs and Lambda Destinations

When Lambda is invoked asynchronously (from SNS, S3 events, EventBridge), failed invocations are retried twice by default. After exhausting retries, you need to capture the failure.

**DLQ approach** (older pattern, still widely used):

```hcl
resource "aws_lambda_function" "image_processor" {
  function_name    = "${var.project_name}-image-processor"
  runtime          = "nodejs20.x"
  handler          = "index.handler"
  filename         = data.archive_file.image_processor.output_path
  source_code_hash = data.archive_file.image_processor.output_base64sha256
  role             = aws_iam_role.image_processor.arn
  memory_size      = 1024
  timeout          = 300

  dead_letter_config {
    target_arn = aws_sqs_queue.image_processor_dlq.arn
  }
}

resource "aws_lambda_function_event_invoke_config" "image_processor" {
  function_name                = aws_lambda_function.image_processor.function_name
  maximum_retry_attempts       = 1
  maximum_event_age_in_seconds = 3600
}

resource "aws_sqs_queue" "image_processor_dlq" {
  name                      = "${var.project_name}-image-processor-dlq"
  message_retention_seconds = 1209600
}
```

**Lambda Destinations** (newer, more flexible -- captures both success and failure):

```hcl
resource "aws_lambda_function_event_invoke_config" "processor" {
  function_name                = aws_lambda_function.processor.function_name
  maximum_retry_attempts       = 2
  maximum_event_age_in_seconds = 21600

  destination_config {
    on_success {
      destination = aws_sqs_queue.processing_results.arn
    }

    on_failure {
      destination = aws_sqs_queue.processing_failures.arn
    }
  }
}

resource "aws_sqs_queue" "processing_results" {
  name = "${var.project_name}-processing-results"
}

resource "aws_sqs_queue" "processing_failures" {
  name                      = "${var.project_name}-processing-failures"
  message_retention_seconds = 1209600
}
```

Lambda Destinations send more context than DLQs. The destination payload includes the original event, the function response (for success) or error message (for failure), and metadata about the invocation. DLQs only send the original event. Destinations can also target Lambda functions, SNS topics, and EventBridge event buses -- not just SQS.

### Step Functions for Orchestration

Step Functions coordinate multiple Lambda functions (and other AWS services) into workflows. Use them when your logic involves branching, retries, waiting, parallel execution, or human approval steps.

```hcl
resource "aws_sfn_state_machine" "order_processing" {
  name     = "${var.project_name}-order-processing"
  role_arn = aws_iam_role.step_functions.arn
  type     = "STANDARD"

  definition = jsonencode({
    StartAt = "ValidateOrder"
    States = {
      ValidateOrder = {
        Type     = "Task"
        Resource = "arn:aws:states:::lambda:invoke"
        Parameters = {
          FunctionName = aws_lambda_function.validate_order.arn
          "Payload.$"  = "$"
        }
        ResultPath = "$.validation"
        Next       = "CheckValidation"
        Retry = [{
          ErrorEquals     = ["States.TaskFailed"]
          IntervalSeconds = 2
          MaxAttempts     = 3
          BackoffRate     = 2.0
        }]
        Catch = [{
          ErrorEquals = ["States.ALL"]
          Next        = "HandleError"
          ResultPath  = "$.error"
        }]
      }
      CheckValidation = {
        Type = "Choice"
        Choices = [{
          Variable     = "$.validation.Payload.isValid"
          BooleanEquals = true
          Next         = "ProcessPayment"
        }]
        Default = "RejectOrder"
      }
      ProcessPayment = {
        Type     = "Task"
        Resource = "arn:aws:states:::lambda:invoke"
        Parameters = {
          FunctionName = aws_lambda_function.process_payment.arn
          "Payload.$"  = "$"
        }
        ResultPath = "$.payment"
        Next       = "ParallelFulfillment"
      }
      ParallelFulfillment = {
        Type = "Parallel"
        Branches = [
          {
            StartAt = "UpdateInventory"
            States = {
              UpdateInventory = {
                Type     = "Task"
                Resource = "arn:aws:states:::lambda:invoke"
                Parameters = {
                  FunctionName = aws_lambda_function.update_inventory.arn
                  "Payload.$"  = "$"
                }
                End = true
              }
            }
          },
          {
            StartAt = "SendConfirmation"
            States = {
              SendConfirmation = {
                Type     = "Task"
                Resource = "arn:aws:states:::sns:publish"
                Parameters = {
                  TopicArn   = aws_sns_topic.order_notifications.arn
                  "Message.$" = "States.Format('Order {} confirmed', $.orderId)"
                }
                End = true
              }
            }
          }
        ]
        Next = "OrderComplete"
      }
      OrderComplete = {
        Type = "Succeed"
      }
      RejectOrder = {
        Type  = "Fail"
        Error = "OrderRejected"
        Cause = "Order validation failed"
      }
      HandleError = {
        Type     = "Task"
        Resource = "arn:aws:states:::lambda:invoke"
        Parameters = {
          FunctionName = aws_lambda_function.handle_error.arn
          "Payload.$"  = "$"
        }
        Next = "OrderFailed"
      }
      OrderFailed = {
        Type  = "Fail"
        Error = "ProcessingFailed"
        Cause = "An error occurred during order processing"
      }
    }
  })

  logging_configuration {
    log_destination        = "${aws_cloudwatch_log_group.step_functions.arn}:*"
    include_execution_data = true
    level                  = "ERROR"
  }
}

resource "aws_iam_role" "step_functions" {
  name = "${var.project_name}-step-functions"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action = "sts:AssumeRole"
      Effect = "Allow"
      Principal = {
        Service = "states.amazonaws.com"
      }
    }]
  })
}

resource "aws_iam_role_policy" "step_functions" {
  name = "step-functions-policy"
  role = aws_iam_role.step_functions.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = "lambda:InvokeFunction"
        Resource = [
          aws_lambda_function.validate_order.arn,
          aws_lambda_function.process_payment.arn,
          aws_lambda_function.update_inventory.arn,
          aws_lambda_function.handle_error.arn,
        ]
      },
      {
        Effect   = "Allow"
        Action   = "sns:Publish"
        Resource = aws_sns_topic.order_notifications.arn
      },
      {
        Effect = "Allow"
        Action = [
          "logs:CreateLogDelivery",
          "logs:GetLogDelivery",
          "logs:UpdateLogDelivery",
          "logs:DeleteLogDelivery",
          "logs:ListLogDeliveries",
          "logs:PutResourcePolicy",
          "logs:DescribeResourcePolicies",
          "logs:DescribeLogGroups"
        ]
        Resource = "*"
      }
    ]
  })
}

resource "aws_cloudwatch_log_group" "step_functions" {
  name              = "/aws/states/${var.project_name}-order-processing"
  retention_in_days = 30
}
```

> **Note:** Step Functions come in two types: Standard (long-running, exactly-once, up to 1 year) and Express (short-lived, at-least-once, up to 5 minutes). Standard costs $0.025 per 1,000 state transitions. Express costs based on invocations and duration, similar to Lambda. For high-volume, short workflows (like real-time data processing), Express is dramatically cheaper.

---

## 25. Container Patterns

Containers on AWS means ECS or EKS, with Fargate or EC2 as the compute layer. The right choice depends on your team's expertise, workload requirements, and how much infrastructure you want to manage.

### ECS vs EKS Decision Framework

**ECS** is AWS-native container orchestration. It is simpler, tightly integrated with AWS services, and has no control plane cost. **EKS** runs Kubernetes, giving you portability and access to the Kubernetes ecosystem at the cost of complexity and $0.10/hr for the control plane.

| Factor | ECS | EKS |
|---|---|---|
| **Control plane cost** | Free | $0.10/hr ($72/mo) |
| **Learning curve** | Low (AWS-native concepts) | High (Kubernetes knowledge required) |
| **Ecosystem** | AWS-specific | Kubernetes ecosystem (Helm, Istio, ArgoCD, etc.) |
| **Portability** | AWS-only | Multi-cloud possible |
| **Service mesh** | App Mesh (limited) | Istio, Linkerd, Consul |
| **Deployment tools** | CodeDeploy, native rolling | kubectl, Helm, ArgoCD, Flux |
| **Auto-scaling** | Application Auto Scaling | HPA, VPA, Karpenter, KEDA |
| **Logging/monitoring** | CloudWatch native | Prometheus + Grafana or CloudWatch |
| **Terraform complexity** | Moderate | High (EKS + add-ons + IRSA) |
| **Best for** | Teams already on AWS, simpler workloads | Teams with Kubernetes expertise, multi-cloud strategy |

> **Note:** If you are asking "should I use Kubernetes?", the answer is almost certainly no. ECS solves the same problems with far less operational overhead. Choose EKS only if you have existing Kubernetes expertise or a concrete need for Kubernetes-specific features.

### Fargate vs EC2 Launch Type

| Factor | Fargate | EC2 |
|---|---|---|
| **Pricing model** | Per vCPU-second + per GB-second | EC2 instance pricing |
| **Cost at scale** | 20-40% more expensive | Cheaper with Reserved/Spot instances |
| **Server management** | None | Patching, AMI updates, scaling groups |
| **GPU support** | No | Yes |
| **Startup time** | 30-60 seconds | Instant (if capacity available) |
| **Max resources per task** | 4 vCPU, 30 GB | Instance limits |
| **Persistent storage** | EFS only | EBS, EFS, instance store |
| **Daemon tasks** | No | Yes |
| **Privileged mode** | No | Yes |
| **Best for** | Variable workloads, small teams | Stable workloads, GPU, cost optimization |

### ECS Service Discovery (Cloud Map)

Service discovery lets ECS services find each other by DNS name without a load balancer in between. This is essential for microservices communicating internally.

```hcl
resource "aws_service_discovery_private_dns_namespace" "main" {
  name = "${var.project_name}.local"
  vpc  = aws_vpc.main.id
}

resource "aws_service_discovery_service" "backend" {
  name = "backend"

  dns_config {
    namespace_id = aws_service_discovery_private_dns_namespace.main.id

    dns_records {
      ttl  = 10
      type = "A"
    }

    routing_policy = "MULTIVALUE"
  }

  health_check_custom_config {
    failure_threshold = 1
  }
}

resource "aws_ecs_service" "backend" {
  name            = "backend"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.backend.arn
  desired_count   = 3
  launch_type     = "FARGATE"

  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.backend.id]
  }

  service_registries {
    registry_arn = aws_service_discovery_service.backend.arn
  }
}
```

After this, other services can reach the backend at `backend.myapp.local`. Each healthy task registers its private IP in the DNS record. When a task stops, its IP is deregistered.

### Load Balancing: ALB vs NLB

| Feature | ALB (Application) | NLB (Network) |
|---|---|---|
| **Layer** | 7 (HTTP/HTTPS) | 4 (TCP/UDP/TLS) |
| **Protocols** | HTTP, HTTPS, gRPC, WebSocket | TCP, UDP, TLS |
| **Path/host routing** | Yes | No |
| **Static IP** | No (use Global Accelerator) | Yes (one per AZ) |
| **Latency** | ~ms | ~microseconds |
| **Source IP preservation** | Via X-Forwarded-For header | Native |
| **SSL termination** | Yes | Yes (TLS listener) |
| **Health checks** | HTTP/HTTPS with path | TCP, HTTP, HTTPS |
| **Cost** | ~$0.0225/hr + LCU | ~$0.0225/hr + NLCU |
| **Best for** | Web apps, REST APIs, gRPC | TCP services, extreme performance, static IPs |

### Auto-Scaling Strategies

**Target tracking** adjusts capacity to keep a metric near a target value. This is the most common and recommended approach:

```hcl
resource "aws_appautoscaling_target" "ecs" {
  max_capacity       = 20
  min_capacity       = 2
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.web.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}

resource "aws_appautoscaling_policy" "cpu" {
  name               = "cpu-target-tracking"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.ecs.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs.scalable_dimension
  service_namespace  = aws_appautoscaling_target.ecs.service_namespace

  target_tracking_scaling_policy_configuration {
    target_value       = 60.0
    scale_in_cooldown  = 300
    scale_out_cooldown = 60

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

resource "aws_appautoscaling_policy" "memory" {
  name               = "memory-target-tracking"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.ecs.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs.scalable_dimension
  service_namespace  = aws_appautoscaling_target.ecs.service_namespace

  target_tracking_scaling_policy_configuration {
    target_value       = 70.0
    scale_in_cooldown  = 300
    scale_out_cooldown = 60

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageMemoryUtilization"
    }
  }
}

resource "aws_appautoscaling_policy" "alb_requests" {
  name               = "alb-request-tracking"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.ecs.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs.scalable_dimension
  service_namespace  = aws_appautoscaling_target.ecs.service_namespace

  target_tracking_scaling_policy_configuration {
    target_value       = 1000
    scale_in_cooldown  = 300
    scale_out_cooldown = 60

    predefined_metric_specification {
      predefined_metric_type = "ALBRequestCountPerTarget"
      resource_label         = "${aws_alb.main.arn_suffix}/${aws_alb_target_group.web.arn_suffix}"
    }
  }
}
```

> **Note:** You can use multiple target tracking policies on the same resource. Auto Scaling uses the policy that yields the highest capacity. This means if CPU is low but request count is high, the request-based policy will scale out. Configure `scale_out_cooldown` lower than `scale_in_cooldown` to respond quickly to spikes while avoiding flapping on scale-in.

**Step scaling** uses CloudWatch alarms to trigger specific scaling actions. Use this when you need fine-grained control over how much to scale at different thresholds:

```hcl
resource "aws_appautoscaling_policy" "step_scale_out" {
  name               = "step-scale-out"
  policy_type        = "StepScaling"
  resource_id        = aws_appautoscaling_target.ecs.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs.scalable_dimension
  service_namespace  = aws_appautoscaling_target.ecs.service_namespace

  step_scaling_policy_configuration {
    adjustment_type         = "ChangeInCapacity"
    cooldown                = 60
    metric_aggregation_type = "Average"

    step_adjustment {
      metric_interval_lower_bound = 0
      metric_interval_upper_bound = 20
      scaling_adjustment          = 2
    }

    step_adjustment {
      metric_interval_lower_bound = 20
      scaling_adjustment          = 5
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "high_cpu" {
  alarm_name          = "${var.project_name}-high-cpu"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "CPUUtilization"
  namespace           = "AWS/ECS"
  period              = 60
  statistic           = "Average"
  threshold           = 60
  alarm_actions       = [aws_appautoscaling_policy.step_scale_out.arn]

  dimensions = {
    ClusterName = aws_ecs_cluster.main.name
    ServiceName = aws_ecs_service.web.name
  }
}
```

**Scheduled scaling** adjusts capacity on a time-based schedule. Use this for predictable traffic patterns:

```hcl
resource "aws_appautoscaling_scheduled_action" "weekday_scale_up" {
  name               = "weekday-scale-up"
  service_namespace  = aws_appautoscaling_target.ecs.service_namespace
  resource_id        = aws_appautoscaling_target.ecs.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs.scalable_dimension

  schedule = "cron(0 8 ? * MON-FRI *)"

  scalable_target_action {
    min_capacity = 5
    max_capacity = 20
  }
}

resource "aws_appautoscaling_scheduled_action" "weekend_scale_down" {
  name               = "weekend-scale-down"
  service_namespace  = aws_appautoscaling_target.ecs.service_namespace
  resource_id        = aws_appautoscaling_target.ecs.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs.scalable_dimension

  schedule = "cron(0 20 ? * FRI *)"

  scalable_target_action {
    min_capacity = 2
    max_capacity = 10
  }
}
```

### Blue-Green Deployments with CodeDeploy

Blue-green deployments route traffic from the old (blue) version to the new (green) version with instant rollback capability. AWS CodeDeploy manages this for ECS services.

```hcl
resource "aws_ecs_service" "web" {
  name            = "web"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.web.arn
  desired_count   = 3
  launch_type     = "FARGATE"

  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.web.id]
  }

  load_balancer {
    target_group_arn = aws_alb_target_group.blue.arn
    container_name   = "web"
    container_port   = 8080
  }

  deployment_controller {
    type = "CODE_DEPLOY"
  }

  lifecycle {
    ignore_changes = [task_definition, load_balancer]
  }
}

resource "aws_alb_target_group" "blue" {
  name        = "${var.project_name}-blue"
  port        = 8080
  protocol    = "HTTP"
  vpc_id      = aws_vpc.main.id
  target_type = "ip"

  health_check {
    path                = "/health"
    healthy_threshold   = 2
    unhealthy_threshold = 5
    timeout             = 10
    interval            = 15
    matcher             = "200"
  }
}

resource "aws_alb_target_group" "green" {
  name        = "${var.project_name}-green"
  port        = 8080
  protocol    = "HTTP"
  vpc_id      = aws_vpc.main.id
  target_type = "ip"

  health_check {
    path                = "/health"
    healthy_threshold   = 2
    unhealthy_threshold = 5
    timeout             = 10
    interval            = 15
    matcher             = "200"
  }
}

resource "aws_alb_listener" "prod" {
  load_balancer_arn = aws_alb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate.main.arn

  default_action {
    type             = "forward"
    target_group_arn = aws_alb_target_group.blue.arn
  }

  lifecycle {
    ignore_changes = [default_action]
  }
}

resource "aws_alb_listener" "test" {
  load_balancer_arn = aws_alb.main.arn
  port              = 8443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate.main.arn

  default_action {
    type             = "forward"
    target_group_arn = aws_alb_target_group.green.arn
  }

  lifecycle {
    ignore_changes = [default_action]
  }
}

resource "aws_codedeploy_app" "web" {
  compute_platform = "ECS"
  name             = "${var.project_name}-web"
}

resource "aws_codedeploy_deployment_group" "web" {
  app_name               = aws_codedeploy_app.web.name
  deployment_group_name  = "web"
  deployment_config_name = "CodeDeployDefault.ECSLinear10PercentEvery1Minutes"
  service_role_arn       = aws_iam_role.codedeploy.arn

  auto_rollback_configuration {
    enabled = true
    events  = ["DEPLOYMENT_FAILURE"]
  }

  blue_green_deployment_config {
    deployment_ready_option {
      action_on_timeout = "CONTINUE_DEPLOYMENT"
    }

    terminate_blue_instances_on_deployment_success {
      action                           = "TERMINATE"
      termination_wait_time_in_minutes = 15
    }
  }

  deployment_style {
    deployment_option = "WITH_TRAFFIC_CONTROL"
    deployment_type   = "BLUE_GREEN"
  }

  ecs_service {
    cluster_name = aws_ecs_cluster.main.name
    service_name = aws_ecs_service.web.name
  }

  load_balancer_info {
    target_group_pair_info {
      prod_traffic_route {
        listener_arns = [aws_alb_listener.prod.arn]
      }

      test_traffic_route {
        listener_arns = [aws_alb_listener.test.arn]
      }

      target_group {
        name = aws_alb_target_group.blue.name
      }

      target_group {
        name = aws_alb_target_group.green.name
      }
    }
  }
}

resource "aws_iam_role" "codedeploy" {
  name = "${var.project_name}-codedeploy"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action = "sts:AssumeRole"
      Effect = "Allow"
      Principal = {
        Service = "codedeploy.amazonaws.com"
      }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "codedeploy" {
  role       = aws_iam_role.codedeploy.name
  policy_arn = "arn:aws:iam::aws:policy/AWSCodeDeployRoleForECS"
}
```

The `lifecycle { ignore_changes }` blocks are critical. Once CodeDeploy takes over managing the task definition and target group bindings, Terraform must stop trying to manage them. Without these ignores, every `terraform apply` would fight with CodeDeploy.

The `CodeDeployDefault.ECSLinear10PercentEvery1Minutes` deployment config shifts 10% of traffic every minute. Other options include `ECSAllAtOnce` (instant switch) and `ECSCanary10Percent5Minutes` (10% for 5 minutes, then 100%).

### ECS Exec for Debugging

ECS Exec lets you start an interactive shell inside a running container, similar to `docker exec` or `kubectl exec`. It uses AWS Systems Manager Session Manager under the hood.

```hcl
resource "aws_ecs_cluster" "main" {
  name = "${var.project_name}-cluster"

  configuration {
    execute_command_configuration {
      logging = "OVERRIDE"

      log_configuration {
        cloud_watch_log_group_name = aws_cloudwatch_log_group.ecs_exec.arn
      }
    }
  }
}

resource "aws_cloudwatch_log_group" "ecs_exec" {
  name              = "/ecs/${var.project_name}/exec"
  retention_in_days = 7
}

resource "aws_ecs_service" "web" {
  name            = "web"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.web.arn
  desired_count   = 3
  launch_type     = "FARGATE"

  enable_execute_command = true

  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.web.id]
  }

  load_balancer {
    target_group_arn = aws_alb_target_group.web.arn
    container_name   = "web"
    container_port   = 8080
  }
}
```

The task execution role needs SSM permissions:

```hcl
resource "aws_iam_role_policy" "ecs_exec" {
  name = "ecs-exec"
  role = aws_iam_role.task_role.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "ssmmessages:CreateControlChannel",
          "ssmmessages:CreateDataChannel",
          "ssmmessages:OpenControlChannel",
          "ssmmessages:OpenDataChannel"
        ]
        Resource = "*"
      },
      {
        Effect = "Allow"
        Action = [
          "logs:CreateLogStream",
          "logs:DescribeLogGroups",
          "logs:DescribeLogStreams",
          "logs:PutLogEvents"
        ]
        Resource = "*"
      }
    ]
  })
}
```

> **Note:** ECS Exec requires the SSM agent, which is included in Fargate platform version 1.4.0+. For EC2 launch type, install the SSM agent in your container or on the host. Remember that ECS Exec requires outbound HTTPS (443) to SSM endpoints -- if you are in a private subnet, you need either NAT or VPC endpoints for `ssmmessages`.

### Full Terraform Example: Production ECS Fargate Service

This is a complete, production-ready ECS Fargate setup with ALB, auto-scaling, and service discovery:

```hcl
resource "aws_ecs_cluster" "main" {
  name = "${var.project_name}-cluster"

  setting {
    name  = "containerInsights"
    value = "enabled"
  }

  configuration {
    execute_command_configuration {
      logging = "OVERRIDE"
      log_configuration {
        cloud_watch_log_group_name = aws_cloudwatch_log_group.ecs_exec.arn
      }
    }
  }
}

resource "aws_ecs_cluster_capacity_providers" "main" {
  cluster_name       = aws_ecs_cluster.main.name
  capacity_providers = ["FARGATE", "FARGATE_SPOT"]

  default_capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = 1
    base              = 2
  }

  default_capacity_provider_strategy {
    capacity_provider = "FARGATE_SPOT"
    weight            = 3
  }
}

resource "aws_ecs_task_definition" "web" {
  family                   = "${var.project_name}-web"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.task_execution.arn
  task_role_arn            = aws_iam_role.task_role.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  container_definitions = jsonencode([
    {
      name      = "web"
      image     = "${aws_ecr_repository.web.repository_url}:latest"
      essential = true

      portMappings = [{
        containerPort = 8080
        protocol      = "tcp"
      }]

      environment = [
        { name = "PORT", value = "8080" },
        { name = "NODE_ENV", value = "production" },
        { name = "AWS_REGION", value = var.region },
      ]

      secrets = [
        {
          name      = "DATABASE_URL"
          valueFrom = aws_secretsmanager_secret.db_url.arn
        }
      ]

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.web.name
          "awslogs-region"        = var.region
          "awslogs-stream-prefix" = "web"
        }
      }

      healthCheck = {
        command     = ["CMD-SHELL", "curl -f http://localhost:8080/health || exit 1"]
        interval    = 15
        timeout     = 5
        retries     = 3
        startPeriod = 30
      }
    }
  ])
}

resource "aws_ecs_service" "web" {
  name            = "web"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.web.arn
  desired_count   = 3

  enable_execute_command = true

  capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = 1
    base              = 2
  }

  capacity_provider_strategy {
    capacity_provider = "FARGATE_SPOT"
    weight            = 3
  }

  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.web.id]
  }

  load_balancer {
    target_group_arn = aws_alb_target_group.web.arn
    container_name   = "web"
    container_port   = 8080
  }

  service_registries {
    registry_arn = aws_service_discovery_service.web.arn
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  deployment_configuration {
    maximum_percent         = 200
    minimum_healthy_percent = 100
  }

  propagate_tags = "SERVICE"
}

resource "aws_alb" "main" {
  name               = "${var.project_name}-alb"
  internal           = false
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = aws_subnet.public[*].id

  drop_invalid_header_fields = true

  access_logs {
    bucket  = aws_s3_bucket.alb_logs.id
    prefix  = "alb"
    enabled = true
  }
}

resource "aws_alb_target_group" "web" {
  name        = "${var.project_name}-web"
  port        = 8080
  protocol    = "HTTP"
  vpc_id      = aws_vpc.main.id
  target_type = "ip"

  health_check {
    path                = "/health"
    healthy_threshold   = 2
    unhealthy_threshold = 5
    timeout             = 10
    interval            = 15
    matcher             = "200"
  }

  deregistration_delay = 30

  stickiness {
    type    = "lb_cookie"
    enabled = false
  }
}

resource "aws_alb_listener" "https" {
  load_balancer_arn = aws_alb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate_validation.main.certificate_arn

  default_action {
    type             = "forward"
    target_group_arn = aws_alb_target_group.web.arn
  }
}

resource "aws_alb_listener" "http_redirect" {
  load_balancer_arn = aws_alb.main.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

resource "aws_security_group" "alb" {
  name_prefix = "${var.project_name}-alb-"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_security_group" "web" {
  name_prefix = "${var.project_name}-web-"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port       = 8080
    to_port         = 8080
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_service_discovery_private_dns_namespace" "main" {
  name = "${var.project_name}.local"
  vpc  = aws_vpc.main.id
}

resource "aws_service_discovery_service" "web" {
  name = "web"

  dns_config {
    namespace_id = aws_service_discovery_private_dns_namespace.main.id
    dns_records {
      ttl  = 10
      type = "A"
    }
    routing_policy = "MULTIVALUE"
  }

  health_check_custom_config {
    failure_threshold = 1
  }
}

resource "aws_appautoscaling_target" "ecs_web" {
  max_capacity       = 20
  min_capacity       = 2
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.web.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}

resource "aws_appautoscaling_policy" "ecs_cpu" {
  name               = "cpu-tracking"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.ecs_web.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs_web.scalable_dimension
  service_namespace  = aws_appautoscaling_target.ecs_web.service_namespace

  target_tracking_scaling_policy_configuration {
    target_value       = 60.0
    scale_in_cooldown  = 300
    scale_out_cooldown = 60

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

resource "aws_appautoscaling_policy" "ecs_requests" {
  name               = "request-tracking"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.ecs_web.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs_web.scalable_dimension
  service_namespace  = aws_appautoscaling_target.ecs_web.service_namespace

  target_tracking_scaling_policy_configuration {
    target_value       = 500
    scale_in_cooldown  = 300
    scale_out_cooldown = 60

    predefined_metric_specification {
      predefined_metric_type = "ALBRequestCountPerTarget"
      resource_label         = "${aws_alb.main.arn_suffix}/${aws_alb_target_group.web.arn_suffix}"
    }
  }
}

resource "aws_cloudwatch_log_group" "web" {
  name              = "/ecs/${var.project_name}/web"
  retention_in_days = 30
}

resource "aws_cloudwatch_log_group" "ecs_exec" {
  name              = "/ecs/${var.project_name}/exec"
  retention_in_days = 7
}

resource "aws_iam_role" "task_execution" {
  name = "${var.project_name}-task-execution"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action = "sts:AssumeRole"
      Effect = "Allow"
      Principal = {
        Service = "ecs-tasks.amazonaws.com"
      }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "task_execution" {
  role       = aws_iam_role.task_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "task_execution_secrets" {
  name = "secrets-access"
  role = aws_iam_role.task_execution.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "secretsmanager:GetSecretValue"
      Resource = aws_secretsmanager_secret.db_url.arn
    }]
  })
}

resource "aws_iam_role" "task_role" {
  name = "${var.project_name}-task-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action = "sts:AssumeRole"
      Effect = "Allow"
      Principal = {
        Service = "ecs-tasks.amazonaws.com"
      }
    }]
  })
}

resource "aws_iam_role_policy" "task_role_ssm" {
  name = "ecs-exec"
  role = aws_iam_role.task_role.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "ssmmessages:CreateControlChannel",
          "ssmmessages:CreateDataChannel",
          "ssmmessages:OpenControlChannel",
          "ssmmessages:OpenDataChannel"
        ]
        Resource = "*"
      }
    ]
  })
}
```

Key design decisions in this configuration:

- **ARM64 architecture** (`cpu_architecture = "ARM64"`) gives 20% better price-performance on Fargate. Switch to `X86_64` only if your container image requires it.
- **Capacity provider strategy** uses `base = 2` on FARGATE to guarantee two always-on tasks, with the remaining capacity split 1:3 between FARGATE and FARGATE_SPOT. Spot tasks can be interrupted with a 2-minute warning.
- **Deployment circuit breaker** automatically rolls back if new tasks repeatedly fail health checks, preventing a bad deployment from taking down the entire service.
- **Deregistration delay** is set to 30 seconds (default is 300). This means draining takes 30 seconds during deployments. Tune this to match your longest in-flight request duration.

---

## 26. Cost Optimization

AWS billing is complex and full of surprises. Resources you think are free have hidden data transfer charges. Services that seem cheap at low volume become expensive at scale. This section covers the Terraform patterns that keep your bills under control.

### Tagging Strategies for Cost Allocation

Tags are the foundation of AWS cost management. Without consistent tags, you cannot answer the question "how much does project X cost?" You must enforce tagging from day one -- retroactively tagging thousands of resources is painful.

**AWS Cost Allocation Tags** must be activated in the Billing console. Once activated, they appear in Cost Explorer and the Cost and Usage Report. You typically want two types:

- **AWS-generated tags** like `aws:createdBy` (automatically tracks who created each resource)
- **User-defined tags** like `Environment`, `Team`, `CostCenter`

**Mandatory tags enforcement with Terraform:**

```hcl
variable "required_tags" {
  type = object({
    Environment = string
    Team        = string
    CostCenter  = string
    Service     = string
  })
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Environment = var.required_tags.Environment
      Team        = var.required_tags.Team
      CostCenter  = var.required_tags.CostCenter
      Service     = var.required_tags.Service
      ManagedBy   = "terraform"
    }
  }
}
```

Use an AWS SCP (Service Control Policy) to enforce tags at the organization level. This catches resources created outside of Terraform:

```hcl
resource "aws_organizations_policy" "require_tags" {
  name = "require-cost-tags"
  type = "SERVICE_CONTROL_POLICY"

  content = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "RequireCostTags"
        Effect    = "Deny"
        Action    = [
          "ec2:RunInstances",
          "ecs:CreateService",
          "rds:CreateDBInstance",
          "lambda:CreateFunction",
          "elasticloadbalancing:CreateLoadBalancer"
        ]
        Resource  = "*"
        Condition = {
          "Null" = {
            "aws:RequestTag/Environment" = "true"
            "aws:RequestTag/Team"        = "true"
            "aws:RequestTag/CostCenter"  = "true"
          }
        }
      }
    ]
  })
}

resource "aws_organizations_policy_attachment" "require_tags" {
  policy_id = aws_organizations_policy.require_tags.id
  target_id = var.organizational_unit_id
}
```

> **Note:** Start with a limited set of actions in the SCP deny list. If you deny every untagged resource creation at once, you will break automated processes you forgot about. Roll it out gradually.

### Infracost Integration

Infracost estimates the monthly cost of your Terraform changes before you apply them. It integrates with CI to show cost diffs on pull requests.

**Setup:**

```hcl
variable "infracost_api_key" {
  type      = string
  sensitive = true
}
```

A typical GitHub Actions integration:

```yaml
name: Infracost
on:
  pull_request:
jobs:
  infracost:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Setup Infracost
        uses: infracost/actions/setup@v3
        with:
          api-key: ${{ secrets.INFRACOST_API_KEY }}

      - name: Generate Infracost diff
        run: |
          infracost diff \
            --path=. \
            --format=json \
            --out-file=/tmp/infracost.json

      - name: Post comment
        uses: infracost/actions/comment@v3
        with:
          path: /tmp/infracost.json
          behavior: update
```

Example Infracost output for adding a NAT Gateway:

```
Project: myapp-prod

+ aws_nat_gateway.main
  +$32.40/mo

    + NAT gateway                                  $32.40/mo
    + Data processed (first 10TB)       Monthly cost depends on usage: $0.045 per GB

+ aws_eip.nat
  +$3.65/mo

    + IP address (if unused)                        $3.65/mo

Monthly cost change: +$36.05
```

This makes cost implications visible before any infrastructure is created. A developer adding "just a NAT Gateway" can see it costs $36/month baseline before data charges.

### Reserved Instances vs On-Demand vs Spot

| Factor | On-Demand | Reserved (1yr, no upfront) | Reserved (3yr, all upfront) | Savings Plans (1yr) | Spot |
|---|---|---|---|---|---|
| **Discount** | 0% | ~30-40% | ~55-65% | ~30-40% | ~60-90% |
| **Commitment** | None | Instance type + region | Instance type + region | $/hr spend | None |
| **Flexibility** | Full | Limited | Limited | Across instance families | Full |
| **Interruption risk** | None | None | None | None | Yes (2-min warning) |
| **Best for** | Unknown/variable workloads | Steady-state production | Long-lived, predictable workloads | Flexible compute commitment | Fault-tolerant, batch processing |

**Spot interruption handling with ECS:**

```hcl
resource "aws_ecs_cluster_capacity_providers" "main" {
  cluster_name       = aws_ecs_cluster.main.name
  capacity_providers = ["FARGATE", "FARGATE_SPOT"]

  default_capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = 1
    base              = 2
  }

  default_capacity_provider_strategy {
    capacity_provider = "FARGATE_SPOT"
    weight            = 4
  }
}
```

The `base = 2` on FARGATE guarantees two non-interruptible tasks. The weight ratio of 1:4 means for every additional FARGATE task, four FARGATE_SPOT tasks are launched. If Spot capacity is reclaimed, ECS automatically replaces interrupted tasks with new ones (potentially on FARGATE if Spot is unavailable).

**Spot with EC2 Auto Scaling Groups (mixed instances):**

```hcl
resource "aws_launch_template" "web" {
  name_prefix   = "${var.project_name}-web-"
  image_id      = data.aws_ami.ecs_optimized.id
  instance_type = "m6i.large"

  iam_instance_profile {
    name = aws_iam_instance_profile.ecs.name
  }

  user_data = base64encode(<<-EOF
    #!/bin/bash
    echo "ECS_CLUSTER=${aws_ecs_cluster.main.name}" >> /etc/ecs/ecs.config
    echo "ECS_ENABLE_SPOT_INSTANCE_DRAINING=true" >> /etc/ecs/ecs.config
    EOF
  )

  tag_specifications {
    resource_type = "instance"
    tags = {
      Name = "${var.project_name}-ecs"
    }
  }
}

resource "aws_autoscaling_group" "ecs" {
  name_prefix         = "${var.project_name}-ecs-"
  vpc_zone_identifier = aws_subnet.private[*].id
  min_size            = 2
  max_size            = 20
  desired_capacity    = 4

  mixed_instances_policy {
    instances_distribution {
      on_demand_base_capacity                  = 2
      on_demand_percentage_above_base_capacity = 25
      spot_allocation_strategy                 = "capacity-optimized"
    }

    launch_template {
      launch_template_specification {
        launch_template_id = aws_launch_template.web.id
        version            = "$Latest"
      }

      override {
        instance_type = "m6i.large"
      }

      override {
        instance_type = "m6a.large"
      }

      override {
        instance_type = "m5.large"
      }

      override {
        instance_type = "m5a.large"
      }
    }
  }

  tag {
    key                 = "AmazonECSManaged"
    value               = ""
    propagate_at_launch = true
  }
}
```

The `ECS_ENABLE_SPOT_INSTANCE_DRAINING=true` setting in user data makes the ECS agent automatically drain tasks from an instance when it receives a Spot interruption notice. Combined with `capacity-optimized` allocation strategy (which places instances in the Spot pool with the most available capacity), this minimizes interruption frequency.

### S3 Storage Classes and Lifecycle Transitions

S3 offers multiple storage classes at dramatically different price points. Lifecycle rules automate transitions between them.

| Storage Class | $/GB/month (us-east-1) | Retrieval cost | Min storage duration | Best for |
|---|---|---|---|---|
| **Standard** | $0.023 | None | None | Frequently accessed |
| **Standard-IA** | $0.0125 | $0.01/GB | 30 days | Infrequent access, immediate retrieval |
| **One Zone-IA** | $0.01 | $0.01/GB | 30 days | Reproducible infrequent data |
| **Glacier Instant** | $0.004 | $0.03/GB | 90 days | Archive with instant access |
| **Glacier Flexible** | $0.0036 | $0.01/GB (expedited: $0.03/GB) | 90 days | Archive, 1-12 hour retrieval |
| **Glacier Deep Archive** | $0.00099 | $0.02/GB | 180 days | Long-term archive, 12-48 hour retrieval |
| **Intelligent-Tiering** | $0.023 (frequent) to $0.00099 (deep archive) | None (monitoring: $0.0025/1000 objects) | None | Unknown or changing access patterns |

**Full lifecycle rule Terraform example:**

```hcl
resource "aws_s3_bucket" "data" {
  bucket = "${var.project_name}-data-${var.environment}"
}

resource "aws_s3_bucket_lifecycle_configuration" "data" {
  bucket = aws_s3_bucket.data.id

  rule {
    id     = "archive-old-data"
    status = "Enabled"

    filter {
      prefix = "processed/"
    }

    transition {
      days          = 30
      storage_class = "STANDARD_IA"
    }

    transition {
      days          = 90
      storage_class = "GLACIER_IR"
    }

    transition {
      days          = 365
      storage_class = "DEEP_ARCHIVE"
    }

    expiration {
      days = 2555
    }

    noncurrent_version_transition {
      noncurrent_days = 30
      storage_class   = "STANDARD_IA"
    }

    noncurrent_version_transition {
      noncurrent_days = 90
      storage_class   = "GLACIER_IR"
    }

    noncurrent_version_expiration {
      noncurrent_days = 365
    }
  }

  rule {
    id     = "abort-incomplete-uploads"
    status = "Enabled"

    filter {}

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  rule {
    id     = "intelligent-tiering-raw"
    status = "Enabled"

    filter {
      prefix = "raw/"
    }

    transition {
      days          = 0
      storage_class = "INTELLIGENT_TIERING"
    }
  }
}

resource "aws_s3_bucket_intelligent_tiering_configuration" "data" {
  bucket = aws_s3_bucket.data.id
  name   = "full-tiering"

  tiering {
    access_tier = "DEEP_ARCHIVE_ACCESS"
    days        = 180
  }

  tiering {
    access_tier = "ARCHIVE_ACCESS"
    days        = 90
  }
}
```

> **Note:** The `abort-incomplete-uploads` rule is important and often overlooked. Failed multipart uploads leave orphaned parts in S3 that you pay for but cannot see in the console. This rule cleans them up after 7 days.

### Right-Sizing Lambda Memory

Lambda pricing is proportional to memory (and by extension, CPU -- they scale together). A function configured with 1024 MB that only uses 128 MB is wasting money. But a function at 128 MB that is CPU-bound may actually be cheaper at 512 MB because it runs 4x faster.

AWS Lambda Power Tuning is an open-source Step Functions state machine that runs your function at different memory settings and finds the optimal configuration.

```hcl
module "lambda_power_tuning" {
  source  = "alexcasalboni/lambda-power-tuning/aws"
  version = "4.3.6"

  lambda_function_prefix = "${var.project_name}-power-tuning"
}

resource "aws_lambda_function" "target" {
  function_name    = "${var.project_name}-process-video"
  runtime          = "nodejs20.x"
  handler          = "index.handler"
  filename         = data.archive_file.process_video.output_path
  source_code_hash = data.archive_file.process_video.output_base64sha256
  role             = aws_iam_role.lambda.arn
  memory_size      = 1024
  timeout          = 300
}
```

Run it via AWS CLI:

```bash
aws stepfunctions start-execution \
  --state-machine-arn "arn:aws:states:eu-central-1:123456789:stateMachine:powerTuningStateMachine" \
  --input '{
    "lambdaARN": "arn:aws:lambda:eu-central-1:123456789:function:myapp-process-video",
    "powerValues": [128, 256, 512, 1024, 1769, 3008],
    "num": 50,
    "payload": {"key": "test-video.mp4"},
    "parallelInvocation": true,
    "strategy": "cost"
  }'
```

The `1769` MB value is significant -- it is the point where Lambda allocates a full vCPU. Below that, you get a fractional CPU.

### CloudWatch Cost Implications

CloudWatch costs are among the most surprising on an AWS bill. Teams enable detailed monitoring and custom metrics without realizing the cost implications.

**Log retention policies:**

```hcl
resource "aws_cloudwatch_log_group" "lambda" {
  name              = "/aws/lambda/${var.project_name}-api"
  retention_in_days = 30
}

resource "aws_cloudwatch_log_group" "ecs" {
  name              = "/ecs/${var.project_name}/web"
  retention_in_days = 14
}

resource "aws_cloudwatch_log_group" "vpc_flow" {
  name              = "/vpc/${var.project_name}/flow-logs"
  retention_in_days = 7
}
```

> **Note:** The default CloudWatch Logs retention is **never expire**. If you create a Lambda function without specifying a log group, Lambda auto-creates one with infinite retention. Over months, this accumulates gigabytes of logs you will never read. Always create the log group in Terraform with an explicit retention. CloudWatch Logs ingestion costs $0.50/GB. Storage costs $0.03/GB/month. For a busy service logging 1 GB/day, that is $15/month ingestion + $0.90/month storage (at 30-day retention). Without retention limits, storage grows unbounded.

**Cost-aware metric configuration:**

```hcl
resource "aws_cloudwatch_metric_alarm" "high_error_rate" {
  alarm_name          = "${var.project_name}-high-error-rate"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 3
  threshold           = 5
  alarm_description   = "Error rate exceeded 5%"
  alarm_actions       = [aws_sns_topic.alerts.arn]

  metric_query {
    id          = "error_rate"
    expression  = "(errors / invocations) * 100"
    label       = "Error Rate"
    return_data = true
  }

  metric_query {
    id = "errors"
    metric {
      metric_name = "Errors"
      namespace   = "AWS/Lambda"
      period      = 300
      stat        = "Sum"
      dimensions = {
        FunctionName = aws_lambda_function.api.function_name
      }
    }
  }

  metric_query {
    id = "invocations"
    metric {
      metric_name = "Invocations"
      namespace   = "AWS/Lambda"
      period      = 300
      stat        = "Sum"
      dimensions = {
        FunctionName = aws_lambda_function.api.function_name
      }
    }
  }
}
```

Custom metrics cost $0.30/metric/month for the first 10,000 metrics. Each unique combination of metric name, namespace, and dimension values counts as a separate metric. A careless `PutMetricData` call that includes user IDs as a dimension can create millions of metrics and generate a shocking bill.

### NAT Gateway Cost Traps and Alternatives

NAT Gateway is one of the most common sources of unexpectedly high AWS bills. The hourly charge ($0.045/hr = $32/mo) is predictable. The data processing charge ($0.045/GB) is not.

Common cost traps:

1. **ECS pulling images through NAT.** Every `docker pull` routes through NAT if your private subnets lack VPC endpoints. A 500 MB image pulled across 10 tasks in 3 AZs processes 15 GB through NAT.
2. **S3 and DynamoDB traffic through NAT.** These services have free Gateway VPC endpoints. Without them, every S3 `GetObject` and DynamoDB `GetItem` incurs NAT data processing charges.
3. **CloudWatch Logs through NAT.** Every log line your Lambda or ECS service writes goes through NAT if you lack a CloudWatch Logs VPC endpoint.
4. **Cross-AZ traffic through NAT.** If your NAT is in AZ-a and your service is in AZ-b, the traffic crosses AZs, adding another $0.01/GB.

**Cost-optimized NAT configuration:**

```hcl
resource "aws_vpc_endpoint" "s3" {
  vpc_id       = aws_vpc.main.id
  service_name = "com.amazonaws.${data.aws_region.current.name}.s3"
  route_table_ids = concat(
    aws_route_table.private[*].id,
    [aws_route_table.isolated.id]
  )

  tags = {
    Name = "${var.project_name}-s3-gw"
  }
}

resource "aws_vpc_endpoint" "dynamodb" {
  vpc_id       = aws_vpc.main.id
  service_name = "com.amazonaws.${data.aws_region.current.name}.dynamodb"
  route_table_ids = concat(
    aws_route_table.private[*].id,
    [aws_route_table.isolated.id]
  )

  tags = {
    Name = "${var.project_name}-dynamodb-gw"
  }
}

resource "aws_vpc_endpoint" "logs" {
  vpc_id              = aws_vpc.main.id
  service_name        = "com.amazonaws.${data.aws_region.current.name}.logs"
  vpc_endpoint_type   = "Interface"
  private_dns_enabled = true
  subnet_ids          = aws_subnet.private[*].id
  security_group_ids  = [aws_security_group.vpc_endpoints.id]

  tags = {
    Name = "${var.project_name}-logs-endpoint"
  }
}

resource "aws_vpc_endpoint" "ecr_api" {
  vpc_id              = aws_vpc.main.id
  service_name        = "com.amazonaws.${data.aws_region.current.name}.ecr.api"
  vpc_endpoint_type   = "Interface"
  private_dns_enabled = true
  subnet_ids          = aws_subnet.private[*].id
  security_group_ids  = [aws_security_group.vpc_endpoints.id]

  tags = {
    Name = "${var.project_name}-ecr-api-endpoint"
  }
}

resource "aws_vpc_endpoint" "ecr_dkr" {
  vpc_id              = aws_vpc.main.id
  service_name        = "com.amazonaws.${data.aws_region.current.name}.ecr.dkr"
  vpc_endpoint_type   = "Interface"
  private_dns_enabled = true
  subnet_ids          = aws_subnet.private[*].id
  security_group_ids  = [aws_security_group.vpc_endpoints.id]

  tags = {
    Name = "${var.project_name}-ecr-dkr-endpoint"
  }
}

resource "aws_security_group" "vpc_endpoints" {
  name_prefix = "${var.project_name}-vpce-"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = [var.vpc_cidr]
  }

  tags = {
    Name = "${var.project_name}-vpc-endpoints"
  }
}
```

**Non-production single NAT Gateway:**

```hcl
resource "aws_eip" "nat" {
  count  = var.environment == "prod" ? 3 : 1
  domain = "vpc"

  tags = {
    Name = "${var.project_name}-${var.environment}-nat-${count.index}"
  }
}

resource "aws_nat_gateway" "main" {
  count         = var.environment == "prod" ? 3 : 1
  allocation_id = aws_eip.nat[count.index].id
  subnet_id     = aws_subnet.public[count.index].id

  tags = {
    Name = "${var.project_name}-${var.environment}-nat-${count.index}"
  }
}

resource "aws_route_table" "private" {
  count  = 3
  vpc_id = aws_vpc.main.id

  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.main[var.environment == "prod" ? count.index : 0].id
  }

  tags = {
    Name = "${var.project_name}-${var.environment}-private-${local.azs[count.index]}"
  }
}
```

This saves $64/month in non-prod by using one NAT Gateway instead of three, while maintaining the full 3-NAT setup in production.

### Cost Comparison: Compute Options for a Typical Web Service

Assuming a service running 24/7 with 2 vCPU and 4 GB memory in us-east-1:

| Option | Monthly cost | Notes |
|---|---|---|
| **Fargate (on-demand)** | ~$130 | No commitment |
| **Fargate Spot** | ~$40-55 | 60-70% savings, interruption risk |
| **EC2 On-Demand (m6i.large)** | ~$70 | Self-managed |
| **EC2 Reserved 1yr (m6i.large)** | ~$45 | 1-year commitment |
| **EC2 Reserved 3yr (m6i.large)** | ~$29 | 3-year commitment |
| **EC2 Spot (m6i.large)** | ~$21-28 | Variable, interruption risk |
| **Compute Savings Plan 1yr** | ~$45 | Flexible across instance families |

> **Note:** These numbers illustrate relative cost differences. Actual prices vary by region and change over time. Always check current pricing and use the AWS Pricing Calculator or Infracost for accurate estimates.

### Full Cost-Optimized Configuration Example

This ties together multiple cost optimization patterns into a single coherent configuration:

```hcl
locals {
  is_prod = var.environment == "prod"
}

resource "aws_s3_bucket" "app_data" {
  bucket = "${var.project_name}-${var.environment}-data"
}

resource "aws_s3_bucket_lifecycle_configuration" "app_data" {
  bucket = aws_s3_bucket.app_data.id

  rule {
    id     = "transition-old-data"
    status = "Enabled"
    filter { prefix = "uploads/" }

    transition {
      days          = 30
      storage_class = "STANDARD_IA"
    }

    transition {
      days          = 90
      storage_class = "GLACIER_IR"
    }

    expiration {
      days = local.is_prod ? 730 : 90
    }
  }

  rule {
    id     = "cleanup-multipart"
    status = "Enabled"
    filter {}

    abort_incomplete_multipart_upload {
      days_after_initiation = 3
    }
  }
}

resource "aws_cloudwatch_log_group" "app" {
  name              = "/ecs/${var.project_name}/${var.environment}"
  retention_in_days = local.is_prod ? 30 : 7
}

resource "aws_ecs_cluster_capacity_providers" "main" {
  cluster_name       = aws_ecs_cluster.main.name
  capacity_providers = ["FARGATE", "FARGATE_SPOT"]

  default_capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = local.is_prod ? 1 : 0
    base              = local.is_prod ? 2 : 0
  }

  default_capacity_provider_strategy {
    capacity_provider = "FARGATE_SPOT"
    weight            = local.is_prod ? 3 : 1
    base              = local.is_prod ? 0 : 1
  }
}

resource "aws_lambda_function" "workers" {
  for_each = var.lambda_functions

  function_name    = "${var.project_name}-${each.key}"
  runtime          = "nodejs20.x"
  handler          = each.value.handler
  filename         = each.value.zip_path
  source_code_hash = each.value.source_hash
  role             = aws_iam_role.lambda.arn
  memory_size      = each.value.memory
  timeout          = each.value.timeout
  architectures    = ["arm64"]
}

resource "aws_vpc_endpoint" "cost_optimized" {
  for_each = toset(["s3", "dynamodb"])

  vpc_id       = aws_vpc.main.id
  service_name = "com.amazonaws.${data.aws_region.current.name}.${each.value}"
  route_table_ids = concat(
    aws_route_table.private[*].id,
    [aws_route_table.isolated.id]
  )

  tags = {
    Name = "${var.project_name}-${each.value}-gw"
  }
}
```

Key cost optimizations in this configuration:

- **S3 lifecycle rules** move data to cheaper storage tiers and expire it sooner in non-prod
- **Log retention** is shorter in non-prod (7 days vs 30 days)
- **Fargate Spot** is used more aggressively in non-prod (100% Spot with `base = 1` for minimum reliability)
- **ARM64 Lambda** (`architectures = ["arm64"]`) is 20% cheaper than x86_64 and often faster
- **Gateway VPC endpoints** for S3 and DynamoDB eliminate NAT data processing charges for these high-volume services
- **Environment-aware NAT** (from earlier example) reduces the number of NAT Gateways in non-prod
