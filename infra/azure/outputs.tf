output "static_web_app_url" {
  value = "https://${azurerm_static_web_app.web.default_host_name}"
}

output "key_vault_name" {
  value = azurerm_key_vault.main.name
}