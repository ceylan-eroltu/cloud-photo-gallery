# Cloud Photo Gallery

A small photo gallery where users sign in with **Microsoft Entra ID**, upload photos, and get thumbnails generated automatically by an **event-triggered serverless function**. The application is deployed across **two cloud providers (Microsoft Azure and AWS)**. All infrastructure is created with **Terraform** (remote state) and deployed by **GitHub Actions** using **OIDC** — there are no secrets in the code, the repository, or GitHub.

- **Live site:** https://red-smoke-00664360f.3.azurestaticapps.net
- **Demo video:** _ADD VIDEO LINK HERE_ (YouTube unlisted / OneDrive / Google Drive)

---

## Table of contents
1. [Architecture](#architecture)
2. [Which component runs on which cloud, and why](#which-component-runs-on-which-cloud-and-why)
3. [Mandatory components](#mandatory-components)
4. [Security and secrets management](#security-and-secrets-management)
5. [Repository structure](#repository-structure)
6. [How to deploy](#how-to-deploy)
7. [Resources created by hand](#resources-created-by-hand)
8. [Cost](#cost)
9. [Problems encountered and how they were solved](#problems-encountered-and-how-they-were-solved)
10. [What could be improved](#what-could-be-improved)
11. [Clean-up (terraform destroy)](#clean-up-terraform-destroy)
12. [Contributions](#contributions)

---

## Architecture

```mermaid
flowchart LR
    U["User (browser)"]
    GA["Google Analytics 4"]
    GH["GitHub Actions (OIDC)"]

    subgraph AZ["Microsoft Azure"]
        SWA["Static Web Apps<br/>front end"]
        ENTRA["Entra ID<br/>app registration"]
        FUNC["Azure Functions (Flex)<br/>API + token validation"]
        KV["Key Vault<br/>AWS access key"]
    end

    subgraph AWS["Amazon Web Services"]
        S3[("S3 bucket (private)<br/>uploads/ + thumbnails/")]
        LAMBDA["Lambda<br/>generates thumbnails"]
        DDB[("DynamoDB<br/>photo metadata")]
    end

    U -->|"sign-in (MSAL)"| ENTRA
    U -->|"static files"| SWA
    U -->|"Bearer token"| FUNC
    FUNC -->|"managed identity"| KV
    FUNC -->|"read / write"| DDB
    FUNC -->|"creates pre-signed URL"| S3
    U -->|"PUT with pre-signed URL"| S3
    S3 -->|"ObjectCreated event"| LAMBDA
    LAMBDA -->|"writes thumbnail"| S3
    LAMBDA -->|"status = READY"| DDB
    U -->|"upload_photo event"| GA
    GH -->|"terraform apply + deploy"| AZ
    GH -->|"terraform apply"| AWS
```

### Photo upload flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant E as Entra ID
    participant F as Azure Functions
    participant K as Key Vault
    participant D as DynamoDB
    participant S as S3
    participant L as Lambda

    B->>E: Sign in (MSAL)
    E-->>B: Access token (scope access_as_user)
    B->>F: POST /api/photos/upload-url (Bearer token)
    F->>F: Validate token (signature, issuer, audience, scope)
    F->>K: Read AWS key (managed identity)
    F->>D: Create item (status = PENDING)
    F-->>B: Pre-signed upload URL (valid 5 min)
    B->>S: PUT uploads/{userId}/{photoId}.jpg
    B->>B: gtag('event', 'upload_photo')
    S->>L: ObjectCreated event
    L->>S: thumbnails/{userId}/{photoId}.jpg
    L->>D: status = READY
    B->>F: GET /api/photos
    F-->>B: List + pre-signed thumbnail URLs
```

---

## Which component runs on which cloud, and why

| Component | Cloud / service | Why here |
|---|---|---|
| Web interface | **Azure** Static Web Apps (Free) | Free static hosting with HTTPS and global distribution. Sign-in is also on the Microsoft side, so everything the user touches first lives in one ecosystem. |
| Authentication | **Azure** Microsoft Entra ID | Required by the assignment. The app registration (SPA + API scope) is created with the Terraform `azuread` provider. |
| Backend API | **Azure** Functions (Flex Consumption) | Scales to zero. Its managed identity can reach storage and Key Vault **without keys**, which is the cleanest way to satisfy "no secrets in plain app settings". |
| Secrets | **Azure** Key Vault | The API reads the AWS access key from here using its own identity. No secrets in code, repository, or app settings. |
| Object storage | **AWS** S3 (private) | Mature event notifications (ObjectCreated → Lambda). The browser uploads directly with a pre-signed URL, so large files never pass through the API. |
| Serverless function | **AWS** Lambda | **Triggered by an S3 event** (not HTTP). Generates the thumbnail. |
| Database | **AWS** DynamoDB (on-demand) | Simple key-value access (`userId` + `photoId`). No cost when idle. |
| Analytics | Google Analytics 4 | Required by the assignment. Custom events: `upload_photo`, `delete_photo`, `login`. |

**How do the two clouds talk to each other?** The Azure API reads, from Key Vault, the access key of a least-privilege IAM user created in AWS for this purpose only. With it, the API queries and writes DynamoDB and creates pre-signed S3 URLs. The `GET /api/health` endpoint tests this chain (Azure → Key Vault → AWS) live, and the deploy pipeline uses it as a smoke test.

---

## Mandatory components

| Requirement | How it is met | Code |
|---|---|---|
| Multi-cloud | Azure: front end, API, Entra ID, Key Vault · AWS: S3, Lambda, DynamoDB. The API bridges the two clouds. | `infra/azure`, `infra/aws` |
| Web interface | Vite + plain JavaScript on Azure Static Web Apps | `frontend/` |
| Backend | Azure Functions (Node.js 22): `GET/POST/DELETE /api/photos`, `GET /api/health` | `api/` |
| Database | DynamoDB table `cpg-photos` (PK `userId`, SK `photoId`) | `infra/aws/main.tf` |
| Serverless function (event-triggered) | Lambda `cpg-thumbnail`, triggered by S3 `ObjectCreated` (prefix `uploads/`) | `lambda/`, `infra/aws/lambda.tf` |
| Object storage (private) | S3 bucket `cpg-photos-*`, all public access blocked, access only via pre-signed URLs | `infra/aws/main.tf` |
| Secrets | Azure Key Vault (RBAC). The API reads it with a managed identity. No secrets stored in GitHub. | `infra/azure/main.tf`, `api/src/lib/clients.js` |
| Authentication | Entra ID + MSAL.js. The backend validates the token with `jose` (signature, issuer, audience, `access_as_user` scope). | `infra/azure/entra.tf`, `api/src/lib/auth.js` |
| Analytics | GA4 `G-ST12VV3VZH`, custom event `upload_photo` (+ `delete_photo`, `login`) | `frontend/index.html`, `frontend/src/main.js` |
| Infrastructure as code | One Terraform stack per cloud, remote state (S3 + Azure Storage) | `infra/` |
| CI/CD | Pull request: code checks + `terraform plan` for both clouds. Merge to main: `terraform apply` + API + front-end deploy. Cloud access through OIDC. | `.github/workflows/` |

---

## Security and secrets management

- **No secrets in the repository or its history.** `.gitignore` excludes Terraform state, `.tfvars`, `.env`, and `local.settings.json`.
- **No secrets in GitHub.** The workflows only use `vars.*` (role ARN, client ID, tenant ID, subscription ID). These are identifiers, not secrets.
- **CI/CD access through OIDC.** On every run GitHub issues a short-lived identity token. The AWS role and the Azure federated credentials trust only this repository's `main` branch and its pull requests. The repository uses GitHub's **immutable subject** format (`repo:owner@id/repo@id:...`), so a repository re-created later under the same name cannot obtain these identities.
- **The Static Web Apps deployment token is not stored in GitHub.** It is read from Azure through OIDC at deploy time and masked in the logs.
- **No secrets in the Function App settings.** Storage access uses the managed identity (`AzureWebJobsStorage__credential = managedidentity`). The AWS key is read from Key Vault at runtime. App settings contain only addresses and names.
- **Least privilege:**
  - Lambda role: read `uploads/*`, write `thumbnails/*`, and `UpdateItem` on a single table.
  - The API's AWS user: one table and two prefixes in one bucket.
  - The API's Azure identity: `Key Vault Secrets User` and its own storage account only.
- **User isolation.** The API takes the user ID from the validated token's `oid` claim, never from the client. Users can only see and delete their own photos.
- **Upload limits.** JPEG/PNG only, at most 10 MB. The pre-signed upload URL expires after 5 minutes.

---

## Repository structure

```
cloud-photo-gallery/
├── frontend/              Vite + JS front end (MSAL, GA4)
├── api/                   Azure Functions API (Node.js 22)
│   └── src/
│       ├── lib/auth.js    Entra ID token validation
│       ├── lib/clients.js Key Vault → AWS clients
│       └── functions/     health.js, photos.js
├── lambda/                AWS Lambda that generates thumbnails
├── infra/
│   ├── aws/               AWS Terraform stack (S3, DynamoDB, Lambda, IAM, GitHub OIDC)
│   └── azure/             Azure Terraform stack (SWA, Functions, Key Vault, Entra ID, GitHub OIDC)
├── .github/workflows/
│   ├── pr.yml             Pull request: checks + terraform plan
│   └── deploy.yml         main: terraform apply + API + front-end deploy
└── docs/screenshots/      Images used in this README
```

---

## How to deploy

### Prerequisites
Git, Node.js 22, Terraform ≥ 1.10, Azure CLI, AWS CLI v2, GitHub CLI. An Azure subscription, an AWS account, and a Google Analytics 4 property.

### 1. Bootstrap (one time, by hand)
The remote state storage must exist before Terraform can run:

```powershell
# AWS state bucket
$ACCOUNT = aws sts get-caller-identity --query Account --output text
$BUCKET  = "cpg-tfstate-$ACCOUNT"
aws s3api create-bucket --bucket $BUCKET --region eu-north-1 --create-bucket-configuration LocationConstraint=eu-north-1
aws s3api put-bucket-versioning --bucket $BUCKET --versioning-configuration Status=Enabled
aws s3api put-public-access-block --bucket $BUCKET --public-access-block-configuration "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"

# Azure state storage
az group create --name rg-cpg-tfstate --location swedencentral
az storage account create --name <unique-name> --resource-group rg-cpg-tfstate --location swedencentral --sku Standard_LRS --min-tls-version TLS1_2 --allow-blob-public-access false
az storage container create --name tfstate --account-name <unique-name> --auth-mode key
az role assignment create --role "Storage Blob Data Contributor" --assignee <your-object-id> --scope <storage-account-id>
```

Then update the backend names in `infra/aws/versions.tf` and `infra/azure/versions.tf`.

### 2. First deployment (from a local machine)
The Azure stack reads the AWS state, so **AWS is applied first**, then Azure:

```powershell
aws login --region eu-north-1
az login
$env:ARM_SUBSCRIPTION_ID = az account show --query id --output tsv
aws configure export-credentials --format powershell | Invoke-Expression

cd lambda;  npm ci; cd ..
terraform -chdir=infra/aws init;   terraform -chdir=infra/aws apply
terraform -chdir=infra/azure init; terraform -chdir=infra/azure apply
```

### 3. GitHub variables
```powershell
gh variable set AWS_ROLE_ARN          --body (terraform -chdir=infra/aws output -raw github_actions_role_arn)
gh variable set AZURE_CLIENT_ID       --body (terraform -chdir=infra/azure output -raw github_client_id)
gh variable set AZURE_TENANT_ID       --body (terraform -chdir=infra/azure output -raw entra_tenant_id)
gh variable set AZURE_SUBSCRIPTION_ID --body $env:ARM_SUBSCRIPTION_ID
```

### 4. Every change after that
1. Create a branch and open a pull request → **PR checks** run: code checks and `terraform plan` for both clouds.
2. Merge the pull request into `main` → **Deploy** runs: `terraform apply` (AWS + Azure), then the API and the front end are deployed in parallel. The API deployment is verified with a health check.

---

## Resources created by hand

| Resource | Where | Justification |
|---|---|---|
| `cpg-tfstate-<account>` S3 bucket | AWS | Terraform remote state. Terraform cannot create the storage that holds its own state (chicken-and-egg). Versioning on, public access blocked. |
| `rg-cpg-tfstate` resource group, `cpgtfstate25288` storage account, and `tfstate` container | Azure | Remote state of the Azure stack. Same reason. |
| Storage Blob Data Contributor role assignment (admin user, on the state storage account) | Azure | Lets Terraform access the state with Entra ID instead of storage keys. Part of the bootstrap. |
| Budget alerts: Zero-Spend and USD 5 on AWS, USD 5 on Azure | AWS + Azure | The assignment requires them "before you build anything", so they were created before Terraform. |
| Google Analytics 4 account, property, and web stream | Google | Not an AWS or Azure resource. The measurement ID is set in the front end. |
| GitHub repository variables (`vars.*`) | GitHub | Values come from Terraform outputs and were set with `gh variable set`. They are not secrets. |

**Every other resource on both clouds is created by Terraform**, including the Entra ID app registration and the GitHub OIDC identities.

---

## Cost

The project uses only free tiers and services that scale to zero. Every account has a budget alert.

| Service | Plan | Estimated monthly cost (demo usage) |
|---|---|---|
| Azure Static Web Apps | Free | USD 0 |
| Azure Functions | Flex Consumption (monthly free grant) | USD 0 |
| Azure Key Vault | Standard (per operation) | < USD 0.01 |
| Azure Storage (Functions + state) | Standard LRS | < USD 0.05 |
| Microsoft Entra ID | Free | USD 0 |
| AWS Lambda | Monthly free tier | USD 0 |
| AWS S3 (photos + state) | Standard | < USD 0.05 |
| AWS DynamoDB | On-demand | < USD 0.01 |
| Google Analytics 4 | Free | USD 0 |
| **Total** | | **< USD 1 / month** |

**Screenshots of the actual cost:**

| AWS Billing | Azure Cost Management |
|---|---|
| ![AWS cost](docs/screenshots/aws-cost.png) | ![Azure cost](docs/screenshots/azure-cost.png) |

**Budget alerts:**

| AWS | Azure |
|---|---|
| ![AWS budgets](docs/screenshots/aws-budgets.png) | ![Azure budget](docs/screenshots/azure-budget.png) |

---

## Problems encountered and how they were solved

1. **Lambda timed out on a large photo.** A 45-megapixel JPEG exceeded 512 MB / 30 s (`Status: timeout`). Memory was raised to 2048 MB, which in Lambda also increases CPU proportionally.
2. **Then the JPEG decoder hit its own limit.** `jpeg-js` caps memory at 512 MB by default (`maxMemoryUsageInMB limit exceeded`). `jimp` was upgraded and the limit raised with `Jimp.read(..., { "image/jpeg": { maxMemoryUsageInMB: 1024 } })`. Result: the 45 MP photo is processed in 3 s using 433 MB.
3. **Static Web Apps could not be created in West Europe.** The region was not accepting new customers (`RequestDisallowedByAzure`). It was moved to East US 2. Content is served globally anyway, so users are not affected.
4. **GitHub OIDC was rejected by AWS.** The repository uses GitHub's *immutable subject* format (`repo:owner@id/repo@id:pull_request`). A temporary debug step printed the token's `sub` claim, and the AWS trust policy and Azure federated credentials were updated to match.
5. **App registration vs. identifier URI conflict.** Updating `azuread_application` removed the `api://...` identifier managed by a separate resource. Fixed with `lifecycle { ignore_changes = [identifier_uris] }`.
6. **Role assignments changed when CI ran Terraform.** Resources that used "whoever runs Terraform" (`azurerm_client_config`) would have swapped the admin's roles for the CI identity's. They now use a fixed `admin_object_id` variable.

---

## What could be improved

- **Keyless cross-cloud access.** The Azure API currently reaches AWS with an IAM access key stored in Key Vault (and, encrypted, in the private Terraform state bucket). Better: exchange the Function App's managed identity token for short-lived AWS credentials with `AssumeRoleWithWebIdentity`, so there is no key to store at all.
- **Least privilege in CI.** A read-only role for pull requests and a separate role for deployments. Today one identity has `AdministratorAccess` / `Owner`, though it can only be obtained by this repository's `main` branch and pull requests, for a few minutes at a time.
- **Monitoring.** Application Insights and CloudWatch alarms (Lambda errors, API 5xx responses).
- **More image formats.** WebP/HEIC support and faster processing by switching to `sharp`.
- **Tests.** Unit tests for the API, run in the pull request workflow.
- **Environments.** Separate `dev` / `prod` Terraform workspaces and Static Web Apps preview environments.

---

## Clean-up (terraform destroy)

The Azure stack reads the AWS state, so **Azure is destroyed first**, then AWS:

```powershell
$env:ARM_SUBSCRIPTION_ID = az account show --query id --output tsv
aws configure export-credentials --format powershell | Invoke-Expression
terraform -chdir=infra/azure destroy
terraform -chdir=infra/aws destroy
```

The bootstrap resources (state storage) are removed last, by hand:
```powershell
az group delete --name rg-cpg-tfstate
aws s3 rb s3://cpg-tfstate-<account> --force
```

---

## Contributions

| Member | Contribution |
|---|---|
| Ceylan Eroltu | Whole project: architecture design, AWS and Azure Terraform stacks, Lambda, API, front end, Entra ID integration, GA4, GitHub Actions CI/CD with OIDC, documentation, and the demo video. |
