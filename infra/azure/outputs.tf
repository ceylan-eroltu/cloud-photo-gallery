output "static_web_app_url" {
  value = "https://${azurerm_static_web_app.web.default_host_name}"
}

output "key_vault_name" {
  value = azurerm_key_vault.main.name
}

output "function_app_name" {
  value = azurerm_function_app_flex_consumption.api.name
}

output "api_url" {
  value = "https://${azurerm_function_app_flex_consumption.api.default_hostname}"
}
output "entra_tenant_id" {
  value = data.azurerm_client_config.current.tenant_id
}

output "entra_client_id" {
  value = azuread_application.web.client_id
}

output "api_scope" {
  value = "api://${azuread_application.web.client_id}/access_as_user"
}