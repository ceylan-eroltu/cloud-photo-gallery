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