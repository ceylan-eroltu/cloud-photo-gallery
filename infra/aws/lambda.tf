# Lambda kodunu zip'le
data "archive_file" "thumbnail" {
  type        = "zip"
  source_dir  = "${path.module}/../../lambda"
  output_path = "${path.module}/build/thumbnail.zip"
  excludes    = [".gitkeep"]
}

# Lambda'nın kimliği (rolü)
resource "aws_iam_role" "thumbnail" {
  name = "cpg-thumbnail-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

# Sadece ihtiyacı olan izinler (en az yetki)
resource "aws_iam_role_policy" "thumbnail" {
  role = aws_iam_role.thumbnail.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.photos.arn}/uploads/*" },
      { Effect = "Allow", Action = "s3:PutObject", Resource = "${aws_s3_bucket.photos.arn}/thumbnails/*" },
      { Effect = "Allow", Action = "dynamodb:UpdateItem", Resource = aws_dynamodb_table.photos.arn },
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.thumbnail.arn}:*" }
    ]
  })
}

resource "aws_cloudwatch_log_group" "thumbnail" {
  name              = "/aws/lambda/cpg-thumbnail"
  retention_in_days = 7
}

resource "aws_lambda_function" "thumbnail" {
  function_name    = "cpg-thumbnail"
  role             = aws_iam_role.thumbnail.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  filename         = data.archive_file.thumbnail.output_path
  source_code_hash = data.archive_file.thumbnail.output_base64sha256
  memory_size      = 2048
  timeout          = 60

  environment {
    variables = {
      TABLE_NAME = aws_dynamodb_table.photos.name
    }
  }

  depends_on = [aws_cloudwatch_log_group.thumbnail]
}

# S3'ün Lambda'yı çağırmasına izin ver
resource "aws_lambda_permission" "s3_invoke" {
  statement_id   = "AllowS3Invoke"
  action         = "lambda:InvokeFunction"
  function_name  = aws_lambda_function.thumbnail.function_name
  principal      = "s3.amazonaws.com"
  source_arn     = aws_s3_bucket.photos.arn
  source_account = data.aws_caller_identity.current.account_id
}

# Olay tetikleyicisi: uploads/ altına dosya düşünce Lambda çalışsın
resource "aws_s3_bucket_notification" "photos" {
  bucket = aws_s3_bucket.photos.id

  lambda_function {
    lambda_function_arn = aws_lambda_function.thumbnail.arn
    events              = ["s3:ObjectCreated:*"]
    filter_prefix       = "uploads/"
  }

  depends_on = [aws_lambda_permission.s3_invoke]
}