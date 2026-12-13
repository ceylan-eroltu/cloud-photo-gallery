# İzin (scope) için benzersiz kimlik
resource "random_uuid" "api_scope" {}

# Uygulama kaydı: hem tarayıcıdaki site (SPA) hem de API bu kaydı kullanıyor
resource "azuread_application" "web" {
  display_name     = "cpg-photo-gallery"
  sign_in_audience = "AzureADMyOrg"
  owners = [
    var.admin_object_id,
    azurerm_user_assigned_identity.github.principal_id
  ]

  api {
    requested_access_token_version = 2

    oauth2_permission_scope {
      id      = random_uuid.api_scope.result
      value   = "access_as_user"
      type    = "User"
      enabled = true

      admin_consent_display_name = "Access the photo gallery"
      admin_consent_description  = "Allows the user to upload and view their own photos"
      user_consent_display_name  = "Access the photo gallery"
      user_consent_description   = "Allows you to upload and view your own photos"
    }
  }

  single_page_application {
    redirect_uris = [
      "https://${azurerm_static_web_app.web.default_host_name}/",
      "http://localhost:5173/"
    ]
  }
  lifecycle {
    ignore_changes = [identifier_uris]
  }
}

# API'nin adresi: api://<client-id>
resource "azuread_application_identifier_uri" "web" {
  application_id = azuread_application.web.id
  identifier_uri = "api://${azuread_application.web.client_id}"
}

# Uygulamanın bu dizindeki "kullanıcı" karşılığı (giriş için gerekli)
resource "azuread_service_principal" "web" {
  client_id = azuread_application.web.client_id
}