/**
 * Object storage for reports. MinIO speaks the S3 API, so we use AWS's official S3 client
 * (the `minio` npm client pulled in a vulnerable dependency).
 */
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Readable } from 'node:stream';
import { config } from '../config';

const s3 = new S3Client({
  endpoint: `${config.MINIO_USE_SSL ? 'https' : 'http'}://${config.MINIO_ENDPOINT}:${config.MINIO_PORT}`,
  region: 'us-east-1', // MinIO ignores the region, but the client requires one
  forcePathStyle: true, // http://minio:9000/bucket/key instead of http://bucket.minio:9000/key
  credentials: { accessKeyId: config.MINIO_ACCESS_KEY, secretAccessKey: config.MINIO_SECRET_KEY },
});

const bucket = config.REPORTS_BUCKET;

async function ensureBucket() {
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  }
}

export async function uploadReport(objectKey: string, content: string, contentType: string) {
  await ensureBucket();
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: objectKey, Body: content, ContentType: contentType }));
}

export async function downloadReport(objectKey: string): Promise<Readable> {
  const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey }));
  return object.Body as Readable;
}
