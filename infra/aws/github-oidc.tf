variable "github_sub_prefix" {
  description = "GitHub OIDC subject öneki (immutable subject biçimi: kullanıcı@id/repo@id)"
  type        = string
  default     = "repo:ceylan-eroltu@223497246/cloud-photo-gallery@1483462529"
}

# AWS'ye "GitHub'ın verdiği kimlik kartlarına güven" diyoruz
resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

# Sadece bu repo (main dalı ve pull request'ler) bu rolü alabilir
resource "aws_iam_role" "github" {
  name = "cpg-github-actions"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
        StringLike = {
          "token.actions.githubusercontent.com:sub" = [
            "${var.github_sub_prefix}:ref:refs/heads/main",
            "${var.github_sub_prefix}:pull_request"
          ]
        }
      }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "github_admin" {
  role       = aws_iam_role.github.name
  policy_arn = "arn:aws:iam::aws:policy/AdministratorAccess"
}

output "github_actions_role_arn" {
  value = aws_iam_role.github.arn
}