variable "location" {
  description = "Azure kaynaklarının bölgesi"
  type        = string
  default     = "swedencentral"
}

variable "swa_location" {
  description = "Static Web Apps sadece belirli bölgelerde var"
  type        = string
  default     = "eastus2"
}
variable "github_repo" {
  type    = string
  default = "ceylan-eroltu/cloud-photo-gallery"
}

variable "admin_object_id" {
  description = "Projenin yöneticisi (sizin Entra kimliğiniz)"
  type        = string
  default     = "662c8d64-5aaf-4858-a070-422ed9356e02"
}