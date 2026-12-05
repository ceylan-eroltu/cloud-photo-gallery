data "azurerm_subscription" "current" {}

data "azurerm_storage_account" "tfstate" {
  name                = "cpgtfstate25288"
  resource_group_name = "rg-cpg-tfstate"
}

# GitHub Actions'ın Azure'daki kimliği
resource "azurerm_user_assigned_identity" "github" {
  name                = "id-cpg-github"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
}

# "Bu repodan gelen kimlik kartlarına güven": main dalı ve pull request'ler
resource "azurerm_federated_identity_credential" "github_main" {
  name                      = "github-main"
  user_assigned_identity_id = azurerm_user_assigned_identity.github.id
  audience                  = ["api://AzureADTokenExchange"]
  issuer                    = "https://token.actions.githubusercontent.com"
  subject                   = "${var.github_sub_prefix}:ref:refs/heads/main"
}

resource "azurerm_federated_identity_credential" "github_pr" {
  name                      = "github-pull-request"
  user_assigned_identity_id = azurerm_user_assigned_identity.github.id
  audience                  = ["api://AzureADTokenExchange"]
  issuer                    = "https://token.actions.githubusercontent.com"
  subject                   = "${var.github_sub_prefix}:pull_request"
}

# Yetkiler: kaynakları yönetmek, state'i okuyup yazmak, kasadaki sırları yönetmek
resource "azurerm_role_assignment" "github_owner" {
  scope                = data.azurerm_subscription.current.id
  role_definition_name = "Owner"
  principal_id         = azurerm_user_assigned_identity.github.principal_id
}

resource "azurerm_role_assignment" "github_tfstate" {
  scope                = data.azurerm_storage_account.tfstate.id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = azurerm_user_assigned_identity.github.principal_id
}

resource "azurerm_role_assignment" "github_kv" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets Officer"
  principal_id         = azurerm_user_assigned_identity.github.principal_id
}

# Entra uygulama kaydını yönetebilmesi için Microsoft Graph izni (sadece sahibi olduğu uygulamalar)
data "azuread_application_published_app_ids" "well_known" {}

data "azuread_service_principal" "msgraph" {
  client_id = data.azuread_application_published_app_ids.well_known.result["MicrosoftGraph"]
}

resource "azuread_app_role_assignment" "github_graph" {
  app_role_id         = data.azuread_service_principal.msgraph.app_role_ids["Application.ReadWrite.OwnedBy"]
  principal_object_id = azurerm_user_assigned_identity.github.principal_id
  resource_object_id  = data.azuread_service_principal.msgraph.object_id
}

resource "azuread_app_role_assignment" "github_graph_read" {
  app_role_id         = data.azuread_service_principal.msgraph.app_role_ids["Application.Read.All"]
  principal_object_id = azurerm_user_assigned_identity.github.principal_id
  resource_object_id  = data.azuread_service_principal.msgraph.object_id
}

output "github_client_id" {
  value = azurerm_user_assigned_identity.github.client_id
}