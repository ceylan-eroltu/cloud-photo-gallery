variable "aws_region" {
  description = "AWS bölgesi"
  type        = string
  default     = "eu-north-1"
}

variable "allowed_origins" {
  description = "Tarayıcıdan S3'e yükleme yapabilecek site adresleri (CORS)"
  type        = list(string)
  default = [
    "http://localhost:5173",
    "https://red-smoke-00664360f.3.azurestaticapps.net"
  ]
}