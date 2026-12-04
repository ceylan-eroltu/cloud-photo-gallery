data "aws_caller_identity" "current" {}

# Fotoğrafların duracağı private bucket
resource "aws_s3_bucket" "photos" {
  bucket        = "cpg-photos-${data.aws_caller_identity.current.account_id}"
  force_destroy = true # terraform destroy içindeki dosyalarla birlikte silebilsin
}

resource "aws_s3_bucket_public_access_block" "photos" {
  bucket                  = aws_s3_bucket.photos.id
  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = true
  restrict_public_buckets = true
}

# Tarayıcının imzalı link ile doğrudan yükleme yapabilmesi için
resource "aws_s3_bucket_cors_configuration" "photos" {
  bucket = aws_s3_bucket.photos.id

  cors_rule {
    allowed_methods = ["PUT", "GET"]
    allowed_origins = var.allowed_origins
    allowed_headers = ["*"]
    max_age_seconds = 3000
  }
}

# Fotoğraf bilgileri: her kullanıcının fotoğrafları userId altında
resource "aws_dynamodb_table" "photos" {
  name         = "cpg-photos"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "userId"
  range_key    = "photoId"

  attribute {
    name = "userId"
    type = "S"
  }

  attribute {
    name = "photoId"
    type = "S"
  }
}