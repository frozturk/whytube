# whytube

A serverless video processing pipeline on AWS, defined in Terraform. Upload a video in the browser and get it back in 720p, 480p and 360p with thumbnails.

I built it to learn Terraform and event-driven AWS services.

## How it works

```mermaid
flowchart LR
  UI[React app] -->|request upload URL| API[API Gateway + Lambda]
  UI -->|upload video| RAW[(S3 raw)]
  RAW -->|EventBridge| SFN[Step Functions]
  SFN --> V[Validate<br>Lambda]
  V --> T[Transcode<br>FFmpeg on Fargate]
  T --> TH[Thumbnails<br>Lambda + sharp]
  TH --> N[Notify<br>SNS]
  T --> OUT[(S3 processed)]
  TH --> OUT
  SFN -->|job status| DB[(DynamoDB)]
```

1. The app asks the API for a presigned upload and sends the video straight to S3 (up to 120 MB).
2. The upload event starts a Step Functions workflow, which checks the file type and size.
3. A Fargate task transcodes the video with FFmpeg, extracts a frame and reports back with a task token.
4. A Lambda turns the frame into three WebP thumbnails.
5. Each step updates the job in DynamoDB. Failed steps are retried, then the job is marked as failed with the reason.

Source videos and job records expire after 7 days.

## Structure

| Path | Contents |
|---|---|
| `frontend/` | React and Vite app, served from S3 through CloudFront |
| `lambdas/` | Upload URLs, jobs API, validation, thumbnails and status updates |
| `media-processor/` | FFmpeg container for Fargate |
| `infra/` | Terraform modules for all AWS resources |
| `infra_bootstrap/` | S3 bucket and DynamoDB table for the Terraform state |
| `docs/` | Terraform notes based on this project |

## Deploy

Every push to `master` runs `terraform apply` and publishes the frontend through GitHub Actions. To run it in your own AWS account:

1. Change the project name in both `variables.tf` files, the state bucket and lock table in `infra/backend.tf`, and the image name in `.github/workflows/deploy.yml`.
2. Remove or replace the `awsApplication` tag in both `provider.tf` files.
3. Run `terraform init && terraform apply` in `infra_bootstrap/`.
4. Create an IAM role that GitHub Actions can assume through OIDC and save its ARN as the `AWS_ROLE_ARN` repository secret.
5. Push to `master`. The FFmpeg image is only built when a commit changes `media-processor/`, so include a change there in one push after the first deploy.

To run only the frontend against a deployed API:

```sh
cd frontend
npm install
VITE_API_URL=https://your-api-url npm run dev
```

## Limitations

This is a learning project. The API has no authentication, so anyone with the URL can list, upload and delete videos.
