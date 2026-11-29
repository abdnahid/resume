import { S3Client } from "@aws-sdk/client-s3";

/**
 * The S3 client for the document store (D47, D161). Server only.
 *
 * **Credentials come from `S3_*` and nothing else.** The SDK's default chain
 * would otherwise pick up `AWS_*` variables or a `~/.aws` profile — and the AWS
 * account this runs in also serves another project, whose credentials may well
 * be sitting on the same machine. A store that silently wrote with somebody
 * else's key would work, and be wrong, and nothing would say so. So the four
 * values are explicit and the client refuses to start without them.
 */

export type S3Config = {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
};

const KEYS = ["S3_BUCKET", "S3_REGION", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const;

/** The names of the `S3_*` variables that are not set. Empty when configured. */
export function missingS3Config(): string[] {
  return KEYS.filter((k) => !process.env[k]);
}

export function s3Config(): S3Config {
  const missing = missingS3Config();
  if (missing.length)
    throw new Error(
      `File storage is not configured — set ${missing.join(", ")} in .env (see .env.example).`,
    );
  return {
    bucket: process.env.S3_BUCKET!,
    region: process.env.S3_REGION!,
    accessKeyId: process.env.S3_ACCESS_KEY_ID!,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
  };
}

let client: { s3: S3Client; bucket: string } | null = null;

/** One client per process, built on first use rather than at import. */
export function s3(): { s3: S3Client; bucket: string } {
  if (client) return client;
  const c = s3Config();
  client = {
    bucket: c.bucket,
    s3: new S3Client({
      region: c.region,
      credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
    }),
  };
  return client;
}
