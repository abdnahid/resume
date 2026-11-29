/**
 * What each kind of stored file may be (D161). Prisma-free and SDK-free, so a
 * client component can import it to set `accept=` and the size hint, and the
 * server checks exactly the same rule.
 *
 * **The type is read from the bytes, never from the browser.** `File.type` is
 * whatever the uploader's machine claims, and the file name's extension is
 * whatever they typed; a "trade_licence.pdf" that is an HTML page is the case
 * that matters, because a stored file is later opened by a BSTI officer.
 */

export type StoredMime = "application/pdf" | "image/png" | "image/jpeg" | "image/webp";

export type StoragePurpose =
  | "application_document"
  | "sku_artwork"
  | "employee_photo"
  | "employee_signature"
  | "employee_certificate"
  | "dg_signature"
  | "bds_pdf";

type Rule = {
  label: string;
  accept: readonly StoredMime[];
  maxBytes: number;
};

const MB = 1024 * 1024;
const PDF_OR_IMAGE = ["application/pdf", "image/png", "image/jpeg", "image/webp"] as const;
const IMAGE = ["image/png", "image/jpeg", "image/webp"] as const;

export const STORAGE_RULES: Record<StoragePurpose, Rule> = {
  application_document: { label: "Application document", accept: PDF_OR_IMAGE, maxBytes: 10 * MB },
  sku_artwork: { label: "Packaging artwork", accept: PDF_OR_IMAGE, maxBytes: 10 * MB },
  employee_photo: { label: "Profile photo", accept: IMAGE, maxBytes: 2 * MB },
  employee_signature: { label: "Signature", accept: IMAGE, maxBytes: 1 * MB },
  employee_certificate: { label: "Certificate", accept: PDF_OR_IMAGE, maxBytes: 10 * MB },
  dg_signature: { label: "Director General signature", accept: IMAGE, maxBytes: 1 * MB },
  // A published standard can run to hundreds of pages.
  bds_pdf: { label: "Standard PDF", accept: ["application/pdf"], maxBytes: 50 * MB },
};

export function isStoragePurpose(v: unknown): v is StoragePurpose {
  return typeof v === "string" && v in STORAGE_RULES;
}

/** For an `<input type="file" accept=…>`. A hint only — the server decides. */
export function acceptAttribute(purpose: StoragePurpose): string {
  return STORAGE_RULES[purpose].accept.join(",");
}

export const EXTENSION: Record<StoredMime, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

/**
 * The file's real type from its first bytes, or null if it is none we keep.
 * The four signatures are fixed by their formats and cannot be confused with
 * one another or with text.
 */
export function sniffMime(head: Uint8Array): StoredMime | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => head[i + k] === b);
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf"; // %PDF-
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp"; // RIFF….WEBP
  return null;
}

export type FileCheck =
  | { ok: true; mime: StoredMime }
  | { ok: false; status: 400 | 413 | 415; error: string };

/** The whole rule for one upload, in the words the uploader will read. */
export function checkFile(purpose: StoragePurpose, bytes: Uint8Array): FileCheck {
  const rule = STORAGE_RULES[purpose];
  if (bytes.length === 0) return { ok: false, status: 400, error: "That file is empty." };
  if (bytes.length > rule.maxBytes)
    return {
      ok: false,
      status: 413,
      error: `That file is larger than ${Math.round(rule.maxBytes / MB)} MB.`,
    };
  const mime = sniffMime(bytes.subarray(0, 16));
  if (!mime || !rule.accept.includes(mime)) {
    const kinds = rule.accept.map((m) => EXTENSION[m].toUpperCase()).join(", ");
    return { ok: false, status: 415, error: `${rule.label} must be one of: ${kinds}.` };
  }
  return { ok: true, mime };
}
