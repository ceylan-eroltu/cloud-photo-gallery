data "azurerm_client_config" "current" {}

# AWS stack'inin çıktılarını (bucket, tablo, API anahtarı) oku
data "terraform_remote_state" "aws" {
  backend = "s3"
  config = {
    bucket = "cpg-tfstate-886664732684"
    key    = "aws/terraform.tfstate"
    region = "eu-north-1"
  }
}

resource "random_string" "suffix" {
  length  = 5
  upper   = false
  special = false
}

resource "azurerm_resource_group" "main" {
  name     = "rg-cpg"
  location = var.location
}

# Ön yüz (Free plan)
resource "azurerm_static_web_app" "web" {
  name                = "swa-cpg"
  resource_group_name = azurerm_resource_group.main.name
  location            = var.swa_location
  sku_tier            = "Free"
  sku_size            = "Free"
}

# Sırların kasası
resource "azurerm_key_vault" "main" {
  name                       = "kv-cpg-${random_string.suffix.result}"
  location                   = azurerm_resource_group.main.location
  resource_group_name        = azurerm_resource_group.main.name
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true
  purge_protection_enabled   = false
  soft_delete_retention_days = 7
}

# Terraform'u çalıştıran kişi (siz) kasaya sır yazabilsin
resource "azurerm_role_assignment" "kv_officer_me" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets Officer"
  principal_id         = data.azurerm_client_config.current.object_id
}

# AWS anahtarını kasaya yaz (değer AWS state'inden geliyor, hiçbir yere kopyalanmıyor)
resource "azurerm_key_vault_secret" "aws_access_key_id" {
  name         = "aws-access-key-id"
  value        = data.terraform_remote_state.aws.outputs.azure_api_access_key_id
  key_vault_id = azurerm_key_vault.main.id
  depends_on   = [azurerm_role_assignment.kv_officer_me]
}

resource "azurerm_key_vault_secret" "aws_secret_access_key" {
  name         = "aws-secret-access-key"
  value        = data.terraform_remote_state.aws.outputs.azure_api_secret_access_key
  key_vault_id = azurerm_key_vault.main.id
  depends_on   = [azurerm_role_assignment.kv_officer_me]
}