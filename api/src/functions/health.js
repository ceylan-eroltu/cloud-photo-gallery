import { app } from "@azure/functions";
import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { getAwsClients } from "../lib/clients.js";

app.http("health", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "health",
  handler: async (request, context) => {
    const result = { api: "ok", keyVault: "?", aws: "?" };
    try {
      const { ddb } = await getAwsClients();
      result.keyVault = "ok";
      await ddb.send(new QueryCommand({
        TableName: process.env.PHOTOS_TABLE,
        KeyConditionExpression: "userId = :u",
        ExpressionAttributeValues: { ":u": "__health__" },
        Limit: 1,
      }));
      result.aws = "ok";
    } catch (err) {
      context.error(err);
      result.error = err.name;
    }
    return { jsonBody: result };
  },
});