output "photos_bucket_name" {
  value = aws_s3_bucket.photos.bucket
}

output "dynamodb_table_name" {
  value = aws_dynamodb_table.photos.name
}
output "aws_region" {
  value = var.aws_region
}

output "azure_api_access_key_id" {
  value     = aws_iam_access_key.azure_api.id
  sensitive = true
}

output "azure_api_secret_access_key" {
  value     = aws_iam_access_key.azure_api.secret
  sensitive = true
}