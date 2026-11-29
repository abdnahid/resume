/**
 * `npm run storage:check` — prove the document store works against the real
 * bucket (D161), end to end, and leave nothing behind.
 *
 *   1. the four S3_* variables are set
 *   2. a 1×1 PNG uploads through `storeFile()` and gets a StoredFile row
 *   3. an **unsigned** GET of the object is refused — the bucket is private
 *   4. a signed GET returns the same bytes (checked by sha256)
 *   5. a file pretending to be a PDF is refused by the policy, before S3
 *   6. the file is deleted, and its signed URL stops working
 *
 * Run it after creating the bucket and the access key, and after any change to
 * the bucket's policy.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { prisma } from "../lib/prisma";
import {
  deleteStoredFile,
  missingS3Config,
  signedUrl,
  storeFile,
  StorageRejection,
} from "../lib/storage";

// The smallest valid PNG: one transparent pixel.
const PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  ),
);

let failed = 0;
function step(ok: boolean, label: string, detail = "") {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed++;
}

async function main() {
  const missing = missingS3Config();
  step(missing.length === 0, "S3_* variables set", missing.length ? `missing ${missing.join(", ")}` : process.env.S3_BUCKET);
  if (missing.length) return;

  const stored = await storeFile({
    purpose: "employee_photo",
    bytes: PNG,
    fileName: "storage-check.png",
    uploadedByUserId: null,
  });
  step(true, "uploaded", `StoredFile #${stored.id}, ${stored.sizeBytes} B, ${stored.mimeType}`);

  try {
    const row = await prisma.storedFile.findUniqueOrThrow({ where: { id: stored.id } });
    const region = process.env.S3_REGION;
    const plain = `https://${process.env.S3_BUCKET}.s3.${region}.amazonaws.com/${row.objectKey}`;
    const unsigned = await fetch(plain);
    step(unsigned.status === 403, "bucket is private", `unsigned GET → ${unsigned.status}`);

    const url = await signedUrl(stored.id);
    const res = url ? await fetch(url) : null;
    const back = res?.ok ? new Uint8Array(await res.arrayBuffer()) : new Uint8Array();
    const same =
      createHash("sha256").update(back).digest("hex") === row.sha256;
    step(!!res?.ok && same, "signed GET returns the same bytes", `${res?.status} · ${res?.headers.get("content-type")}`);

    try {
      await storeFile({
        purpose: "application_document",
        bytes: new TextEncoder().encode("<html>not a pdf</html>"),
        fileName: "trade_licence.pdf",
        uploadedByUserId: null,
      });
      step(false, "a fake PDF is refused", "it was stored");
    } catch (e) {
      step(e instanceof StorageRejection && e.status === 415, "a fake PDF is refused", (e as Error).message);
    }

    await deleteStoredFile(stored.id);
    const after = url ? await fetch(url) : null;
    step(after?.status === 404 || after?.status === 403, "deleted — the old signed URL stops working", `→ ${after?.status}`);
  } finally {
    // Remove the check's own row whatever happened above, so nothing is left.
    await deleteStoredFile(stored.id).catch(() => {});
    await prisma.storedFile.delete({ where: { id: stored.id } }).catch(() => {});
  }
}

main()
  .catch((e) => {
    step(false, "unexpected error", (e as Error).message);
  })
  .finally(async () => {
    console.log(failed ? `\n${failed} check(s) failed.` : "\nStorage works.");
    await prisma.$disconnect();
    process.exit(failed ? 1 : 0);
  });
