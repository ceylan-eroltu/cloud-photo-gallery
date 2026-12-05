# API'nin kimliği: depolamaya ve Key Vault'a anahtarsız erişim için
resource "azurerm_user_assigned_identity" "api" {
  name                = "id-cpg-api"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
}

# Function App'in kodunu tutacağı depolama
resource "azurerm_storage_account" "func" {
  name                            = "stcpgfn${random_string.suffix.result}"
  resource_group_name             = azurerm_resource_group.main.name
  location                        = azurerm_resource_group.main.location
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  min_tls_version                 = "TLS1_2"
  allow_nested_items_to_be_public = false
}

resource "azurerm_storage_container" "deploy" {
  name                  = "deployments"
  storage_account_id    = azurerm_storage_account.func.id
  container_access_type = "private"
}

# Yetkiler: kimlik depolamayı kullanabilsin ve kasadaki sırları okuyabilsin
resource "azurerm_role_assignment" "api_storage" {
  scope                = azurerm_storage_account.func.id
  role_definition_name = "Storage Blob Data Owner"
  principal_id         = azurerm_user_assigned_identity.api.principal_id
}

resource "azurerm_role_assignment" "api_kv" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_user_assigned_identity.api.principal_id
}

# Flex Consumption planı (kullanılmayınca sıfıra iner)
resource "azurerm_service_plan" "func" {
  name                = "asp-cpg"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
  os_type             = "Linux"
  sku_name            = "FC1"
}

resource "azurerm_function_app_flex_consumption" "api" {
  name                = "func-cpg-${random_string.suffix.result}"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
  service_plan_id     = azurerm_service_plan.func.id

  storage_container_type            = "blobContainer"
  storage_container_endpoint        = "${azurerm_storage_account.func.primary_blob_endpoint}${azurerm_storage_container.deploy.name}"
  storage_authentication_type       = "UserAssignedIdentity"
  storage_user_assigned_identity_id = azurerm_user_assigned_identity.api.id

  runtime_name          = "node"
  runtime_version       = "22"
  instance_memory_in_mb = 2048

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.api.id]
  }

  site_config {
    cors {
      allowed_origins = [
        "https://${azurerm_static_web_app.web.default_host_name}",
        "http://localhost:5173"
      ]
    }
  }

  # Hiçbiri sır değil: sadece adresler ve isimler
  app_settings = {
    AzureWebJobsStorage__accountName = azurerm_storage_account.func.name
    AzureWebJobsStorage__credential  = "managedidentity"
    AzureWebJobsStorage__clientId    = azurerm_user_assigned_identity.api.client_id

    KEY_VAULT_URI   = azurerm_key_vault.main.vault_uri
    AZURE_CLIENT_ID = azurerm_user_assigned_identity.api.client_id

    AWS_REGION      = data.terraform_remote_state.aws.outputs.aws_region
    PHOTOS_BUCKET   = data.terraform_remote_state.aws.outputs.photos_bucket_name
    PHOTOS_TABLE    = data.terraform_remote_state.aws.outputs.dynamodb_table_name
    ENTRA_TENANT_ID = data.azurerm_client_config.current.tenant_id
    ENTRA_CLIENT_ID = azuread_application.web.client_id
  }

  depends_on = [
    azurerm_role_assignment.api_storage,
    azurerm_role_assignment.api_kv
  ]
}