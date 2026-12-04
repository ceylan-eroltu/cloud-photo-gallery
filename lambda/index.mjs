import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { DynamoDBClient, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
import { Jimp } from "jimp";

const s3 = new S3Client({});
const ddb = new DynamoDBClient({});
const TABLE = process.env.TABLE_NAME;

export const handler = async (event) => {
  for (const record of event.Records) {
    const bucket = record.s3.bucket.name;
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, " "));

    // Beklenen yol: uploads/{userId}/{photoId}.{uzanti}
    const [, userId, fileName] = key.split("/");
    const photoId = fileName.replace(/\.[^.]+$/, "");

    const original = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const input = Buffer.from(await original.Body.transformToByteArray());

        const image = await Jimp.read(input, {
      "image/jpeg": { maxMemoryUsageInMB: 1024 },
    });
    image.scaleToFit({ w: 300, h: 300 });
    const thumb = await image.getBuffer("image/jpeg");

    const thumbKey = `thumbnails/${userId}/${photoId}.jpg`;
    await s3.send(new PutObjectCommand({
      Bucket: bucket, Key: thumbKey, Body: thumb, ContentType: "image/jpeg",
    }));

    await ddb.send(new UpdateItemCommand({
      TableName: TABLE,
      Key: { userId: { S: userId }, photoId: { S: photoId } },
      UpdateExpression: "SET thumbKey = :t, #s = :s, processedAt = :p",
      ExpressionAttributeNames: { "#s": "status" },
      ExpressionAttributeValues: {
        ":t": { S: thumbKey },
        ":s": { S: "READY" },
        ":p": { S: new Date().toISOString() },
      },
    }));

    console.log(`Kucuk resim olusturuldu: ${thumbKey}`);
  }
};