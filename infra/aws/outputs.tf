output "photos_bucket_name" {
  value = aws_s3_bucket.photos.bucket
}

output "dynamodb_table_name" {
  value = aws_dynamodb_table.photos.name
}