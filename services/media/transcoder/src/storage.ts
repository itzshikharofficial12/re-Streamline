import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
  S3Client
} from '@aws-sdk/client-s3';

export interface StorageConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

/** S3/MinIO access for recordings. */
export function createStorage(cfg: StorageConfig) {
  const client = new S3Client({
    endpoint: cfg.endpoint,
    region: cfg.region,
    forcePathStyle: true,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey }
  });

  return {
    async put(key: string, body: Uint8Array | string, contentType: string): Promise<void> {
      const cacheControl =
        contentType === 'video/mp2t' ? 'public, max-age=31536000, immutable' : 'no-cache';
      await client.send(
        new PutObjectCommand({
          Bucket: cfg.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: cacheControl
        })
      );
    },

    /**
     * Creates the bucket if needed and makes `recordings/*`, `avatars/*`, `banners/*` and `thumbnails/*`
     * anonymously readable (same policy as apps/api) so the HLS
     * origin can serve recordings without signing each segment request.
     */
    async ensureBucket(): Promise<void> {
      try {
        await client.send(new HeadBucketCommand({ Bucket: cfg.bucket }));
      } catch {
        await client.send(new CreateBucketCommand({ Bucket: cfg.bucket }));
      }
      await client.send(
        new PutBucketPolicyCommand({
          Bucket: cfg.bucket,
          Policy: JSON.stringify({
            Version: '2012-10-17',
            Statement: [
              {
                Effect: 'Allow',
                Principal: { AWS: ['*'] },
                Action: ['s3:GetObject'],
                Resource: ['recordings', 'avatars', 'banners', 'thumbnails'].map(
                  (p) => `arn:aws:s3:::${cfg.bucket}/${p}/*`
                )
              }
            ]
          })
        })
      );
    }
  };
}
