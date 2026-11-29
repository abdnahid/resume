/**
 * The kernel document store (D47, D161) — the server half.
 *
 * **Every PDF and image the platform keeps goes through here**, and no module
 * keeps bytes of its own. A module owns the *record* — an application document,
 * an artwork, a photo — and points it at a `StoredFile` row; this owns the bytes.
 *
 * **The store does not decide who may read a file.** Only the owning module
 * knows that, so each owner's own route checks access and then calls
 * `signedUrl()`. A generic `/api/files/[id]` would need to know every owner's
 * rule, and would be the one route that, wrong once, opens every file.
 *
 * - The object key is random and never leaves the server.
 * - Objects are private; a download is a signed URL that lasts minutes.
 * - The type is sniffed from the bytes (`policy.ts`), so the stored
 *   `Content-Type` is the file's real one and not the uploader's claim.
 */
import { createHash, randomBytes } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { prisma } from "@/lib/prisma";
import {
  checkFile,
  EXTENSION,
  STORAGE_RULES,
  type StoragePurpose,
  type StoredMime,
} from "./policy";
import { s3 } from "./s3";

export { missingS3Config } from "./s3";

/** A file the policy refused. `status` is what the route should answer. */
export class StorageRejection extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 | 415,
  ) {
    super(message);
  }
}

export type StoredFileInfo = {
  id: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

/**
 * A file name safe to show and to offer as the download name. Directory parts,
 * control characters and quotes are removed; it is never used as a path.
 */
export function cleanFileName(name: string, mime: StoredMime): string {
  const base = (name.split(/[\\/]/).pop() ?? "")
    .replace(/[\u0000-\u001f\u007f"]/g, "")
    .trim()
    .slice(0, 200);
  return base || `file.${EXTENSION[mime]}`;
}

function objectKeyFor(purpose: StoragePurpose, mime: StoredMime): string {
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${purpose}/${yyyy}/${mm}/${randomBytes(16).toString("hex")}.${EXTENSION[mime]}`;
}

/**
 * Check, upload and record one file. Throws `StorageRejection` for a file the
 * policy refuses, and an ordinary error if S3 or the database fails.
 *
 * **The object is written before the row**, and removed again if the row cannot
 * be written. The other order leaves a row pointing at nothing, which is a
 * record that lies; this order can at worst leave an orphaned object, which
 * costs a fraction of a cent and misleads nobody.
 */
export async function storeFile(args: {
  purpose: StoragePurpose;
  bytes: Uint8Array;
  fileName: string;
  uploadedByUserId: string | null;
}): Promise<StoredFileInfo> {
  const check = checkFile(args.purpose, args.bytes);
  if (!check.ok) throw new StorageRejection(check.error, check.status);

  const { s3: client, bucket } = s3();
  const objectKey = objectKeyFor(args.purpose, check.mime);
  const fileName = cleanFileName(args.fileName, check.mime);
  const sha256 = createHash("sha256").update(args.bytes).digest("hex");

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      Body: args.bytes,
      ContentType: check.mime,
      ContentLength: args.bytes.length,
      // Encrypted at rest whatever the bucket's default says.
      ServerSideEncryption: "AES256",
      ChecksumSHA256: Buffer.from(sha256, "hex").toString("base64"),
    }),
  );

  try {
    const row = await prisma.storedFile.create({
      data: {
        objectKey,
        purpose: args.purpose,
        fileName,
        mimeType: check.mime,
        sizeBytes: args.bytes.length,
        sha256,
        uploadedByUserId: args.uploadedByUserId,
      },
      select: { id: true, fileName: true, mimeType: true, sizeBytes: true },
    });
    return row;
  } catch (e) {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey })).catch(() => {});
    throw e;
  }
}

/** `storeFile()` for a `File` from `req.formData()`. */
export async function storeUpload(
  purpose: StoragePurpose,
  file: File,
  uploadedByUserId: string | null,
): Promise<StoredFileInfo> {
  // Refuse an oversized upload before reading it into memory. `checkFile()`
  // measures the bytes again afterwards, so a lying `size` gains nothing.
  const max = STORAGE_RULES[purpose].maxBytes;
  if (file.size > max)
    throw new StorageRejection(
      `That file is larger than ${Math.round(max / (1024 * 1024))} MB.`,
      413,
    );
  const bytes = new Uint8Array(await file.arrayBuffer());
  return storeFile({ purpose, bytes, fileName: file.name, uploadedByUserId });
}

/**
 * A short-lived URL to one file. **Call this only after the owner's own access
 * check** — holding the URL is holding the file until it expires.
 *
 * `inline` lets a browser show a PDF or image in place; `attachment` downloads
 * it under its original name. Either way the content type is the stored one.
 */
export async function signedUrl(
  fileId: number,
  opts: { disposition?: "inline" | "attachment"; expiresInSeconds?: number } = {},
): Promise<string | null> {
  const row = await prisma.storedFile.findUnique({
    where: { id: fileId },
    select: { objectKey: true, fileName: true, mimeType: true, deletedAt: true },
  });
  if (!row || row.deletedAt) return null;

  const { s3: client, bucket } = s3();
  const disposition = opts.disposition ?? "inline";
  // RFC 6266: an ASCII fallback plus the UTF-8 name, which keeps Bengali names.
  const ascii = row.fileName.replace(/[^\x20-\x7e]/g, "_");
  const contentDisposition = `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`;

  return getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: bucket,
      Key: row.objectKey,
      ResponseContentType: row.mimeType,
      ResponseContentDisposition: contentDisposition,
    }),
    { expiresIn: opts.expiresInSeconds ?? 300 },
  );
}

/**
 * Remove a file's bytes and mark its row deleted. The row stays, so a record
 * that pointed here can still say what was there and when it went.
 */
export async function deleteStoredFile(fileId: number): Promise<void> {
  const row = await prisma.storedFile.findUnique({
    where: { id: fileId },
    select: { objectKey: true, deletedAt: true },
  });
  if (!row || row.deletedAt) return;
  const { s3: client, bucket } = s3();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: row.objectKey }));
  await prisma.storedFile.update({ where: { id: fileId }, data: { deletedAt: new Date() } });
}
