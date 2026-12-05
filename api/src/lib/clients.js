import { ManagedIdentityCredential } from "@azure/identity";
import { SecretClient } from "@azure/keyvault-secrets";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";

let clientsPromise;

// AWS anahtarını Key Vault'tan bir kez okur, sonra tekrar kullanır
export function getAwsClients() {
  if (!clientsPromise) {
    clientsPromise = (async () => {
      const credential = new ManagedIdentityCredential({ clientId: process.env.AZURE_CLIENT_ID });
      const vault = new SecretClient(process.env.KEY_VAULT_URI, credential);

      const [keyId, secret] = await Promise.all([
        vault.getSecret("aws-access-key-id"),
        vault.getSecret("aws-secret-access-key"),
      ]);

      const config = {
        region: process.env.AWS_REGION,
        credentials: { accessKeyId: keyId.value, secretAccessKey: secret.value },
      };

      return {
        ddb: DynamoDBDocumentClient.from(new DynamoDBClient(config)),
        s3: new S3Client(config),
      };
    })().catch((err) => {
      clientsPromise = undefined; // hata olursa bir sonraki istekte tekrar dene
      throw err;
    });
  }
  return clientsPromise;
}