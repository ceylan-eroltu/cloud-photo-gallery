import { app } from "@azure/functions";
import { randomUUID } from "node:crypto";
import { QueryCommand, PutCommand, GetCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { authenticate, AuthError } from "../lib/auth.js";
import { getAwsClients } from "../lib/clients.js";

const BUCKET = process.env.PHOTOS_BUCKET;
const TABLE = process.env.PHOTOS_TABLE;
const MAX_SIZE = 10 * 1024 * 1024; // 10 MB
const TYPES = { "image/jpeg": "jpg", "image/png": "png" };

// Validate the token before every protected request
function withAuth(handler) {
  return async (request, context) => {
    try {
      const user = await authenticate(request);
      return await handler(request, context, user);
    } catch (err) {
      if (err instanceof AuthError) return { status: 401, jsonBody: { error: err.message } };
      context.error(err);
      return { status: 500, jsonBody: { error: "Server error" } };
    }
  };
}

const signedGet = (s3, key) =>
  getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: 3600 });

// List the user's photos (newest first)
app.http("listPhotos", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "photos",
  handler: withAuth(async (request, context, user) => {
    const { ddb, s3 } = await getAwsClients();
    const { Items = [] } = await ddb.send(new QueryCommand({
      TableName: TABLE,
      KeyConditionExpression: "userId = :u",
      ExpressionAttributeValues: { ":u": user.userId },
      ScanIndexForward: false,
    }));

    const photos = await Promise.all(Items.map(async (item) => ({
      photoId: item.photoId,
      title: item.title,
      status: item.status,
      createdAt: item.createdAt,
      thumbUrl: item.thumbKey ? await signedGet(s3, item.thumbKey) : null,
      originalUrl: await signedGet(s3, item.originalKey),
    })));

    return { jsonBody: { user: user.name, photos } };
  }),
});

// Return a pre-signed upload URL
app.http("createUploadUrl", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "photos/upload-url",
  handler: withAuth(async (request, context, user) => {
    const body = await request.json().catch(() => ({}));
    const ext = TYPES[body.contentType];
    if (!ext) return { status: 400, jsonBody: { error: "Only JPEG or PNG images are allowed" } };
    if (!Number.isInteger(body.size) || body.size <= 0 || body.size > MAX_SIZE) {
      return { status: 400, jsonBody: { error: "File must be 10 MB or smaller" } };
    }

    const title = String(body.title || "Untitled").slice(0, 100);
    const photoId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
    const originalKey = `uploads/${user.userId}/${photoId}.${ext}`;

    const { ddb, s3 } = await getAwsClients();
    await ddb.send(new PutCommand({
      TableName: TABLE,
      Item: {
        userId: user.userId, photoId, title, originalKey,
        contentType: body.contentType, status: "PENDING",
        createdAt: new Date().toISOString(),
      },
    }));

    const uploadUrl = await getSignedUrl(
      s3,
      new PutObjectCommand({ Bucket: BUCKET, Key: originalKey, ContentType: body.contentType }),
      { expiresIn: 300 }
    );

    return { jsonBody: { photoId, uploadUrl } };
  }),
});

// Delete a photo
app.http("deletePhoto", {
  methods: ["DELETE"],
  authLevel: "anonymous",
  route: "photos/{photoId}",
  handler: withAuth(async (request, context, user) => {
    const photoId = request.params.photoId;
    const { ddb, s3 } = await getAwsClients();
    const key = { userId: user.userId, photoId };

    const { Item } = await ddb.send(new GetCommand({ TableName: TABLE, Key: key }));
    if (!Item) return { status: 404, jsonBody: { error: "Photo not found" } };

    await Promise.all(
      [Item.originalKey, Item.thumbKey].filter(Boolean)
        .map((Key) => s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key })))
    );
    await ddb.send(new DeleteCommand({ TableName: TABLE, Key: key }));
    return { status: 204 };
  }),
});