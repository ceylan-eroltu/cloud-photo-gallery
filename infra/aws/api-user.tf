# Azure'daki API'nin AWS'ye erişmek için kullanacağı kimlik
resource "aws_iam_user" "azure_api" {
  name = "cpg-azure-api"
}

# Sadece gereken izinler (en az yetki)
resource "aws_iam_user_policy" "azure_api" {
  name = "cpg-azure-api-policy"
  user = aws_iam_user.azure_api.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:DeleteItem"]
        Resource = aws_dynamodb_table.photos.arn
      },
      {
        Effect   = "Allow"
        Action   = "s3:PutObject"
        Resource = "${aws_s3_bucket.photos.arn}/uploads/*"
      },
      {
        Effect = "Allow"
        Action = ["s3:GetObject", "s3:DeleteObject"]
        Resource = [
          "${aws_s3_bucket.photos.arn}/uploads/*",
          "${aws_s3_bucket.photos.arn}/thumbnails/*"
        ]
      }
    ]
  })
}

resource "aws_iam_access_key" "azure_api" {
  user = aws_iam_user.azure_api.name
}