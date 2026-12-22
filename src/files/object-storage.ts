import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type { Env } from '../config/env.js';
import { ENV } from '../db/db.module.js';

export const PRIVATE_PREFIX = 'private/';

// Speaks the S3 protocol, so Google Cloud Storage, Amazon and the local server all work.
@Injectable()
export class ObjectStorage implements OnApplicationShutdown {
  private readonly client: S3Client;
  private readonly publicBucket: string;
  private readonly privateBucket: string;

  constructor(@Inject(ENV) env: Env) {
    this.publicBucket = env.STORAGE_BUCKET;
    this.privateBucket = env.STORAGE_PRIVATE_BUCKET;
    this.client = new S3Client({
      endpoint: env.STORAGE_ENDPOINT,
      region: env.STORAGE_REGION,
      credentials: {
        accessKeyId: env.STORAGE_ACCESS_KEY,
        secretAccessKey: env.STORAGE_SECRET_KEY,
      },
      forcePathStyle: true,
      // Google refuses the checksums the SDK adds by default.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  // The type and the size are signed: the storage refuses anything else sent to this link.
  uploadUrl(key: string, mimeType: string, sizeBytes: number, seconds: number): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucketOf(key),
      Key: key,
      ContentType: mimeType,
      ContentLength: sizeBytes,
    });
    return getSignedUrl(this.client, command, {
      expiresIn: seconds,
      signableHeaders: new Set(['host', 'content-type', 'content-length']),
    });
  }

  readUrl(key: string, seconds: number): Promise<string> {
    const command = new GetObjectCommand({ Bucket: this.bucketOf(key), Key: key });
    return getSignedUrl(this.client, command, { expiresIn: seconds });
  }

  async has(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucketOf(key), Key: key }));
      return true;
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  }

  // Deleting something already gone is fine.
  async remove(key: string): Promise<void> {
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucketOf(key), Key: key }));
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }

  // The key alone tells the bucket, so a private file can never be looked for in the public one.
  private bucketOf(key: string): string {
    return key.startsWith(PRIVATE_PREFIX) ? this.privateBucket : this.publicBucket;
  }

  onApplicationShutdown(): void {
    this.client.destroy();
  }
}

const isMissing = (error: unknown) =>
  error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404;
