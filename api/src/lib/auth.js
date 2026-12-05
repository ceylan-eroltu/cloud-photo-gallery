import { createRemoteJWKSet, jwtVerify } from "jose";

const tenantId = process.env.ENTRA_TENANT_ID;
const clientId = process.env.ENTRA_CLIENT_ID;

// Microsoft'un token imzalama anahtarları (herkese açık)
const JWKS = createRemoteJWKSet(
  new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`)
);

export class AuthError extends Error {}

export async function authenticate(request) {
  const header = request.headers.get("authorization") || "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) throw new AuthError("Token yok");

  let payload;
  try {
    // İmza, süre, veren (issuer) ve hedef (audience) kontrolü
    ({ payload } = await jwtVerify(token, JWKS, {
      issuer: `https://login.microsoftonline.com/${tenantId}/v2.0`,
      audience: clientId,
    }));
  } catch {
    throw new AuthError("Gecersiz token");
  }

  const scopes = (payload.scp || "").split(" ");
  if (!scopes.includes("access_as_user")) throw new AuthError("Yetki yok");

  return { userId: payload.oid, name: payload.name };
}