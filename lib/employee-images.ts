/**
 * An employee's profile photo and signature (D162) — the server half.
 *
 * The bytes live in the document store (D161); the employee row points at them.
 * **Replacing is store → repoint → remove the old**, in that order: a failure
 * part way leaves the person with their old image or the new one, never with
 * none and never with a row pointing at deleted bytes.
 */
import { prisma } from "@/lib/prisma";
import { deleteStoredFile, storeUpload, type StoredFileInfo } from "@/lib/storage";
import type { StoragePurpose } from "@/lib/storage/policy";

export type EmployeeImageKind = "photo" | "signature";

export const EMPLOYEE_IMAGE: Record<
  EmployeeImageKind,
  { purpose: StoragePurpose; column: "photoFileId" | "signatureFileId" }
> = {
  photo: { purpose: "employee_photo", column: "photoFileId" },
  signature: { purpose: "employee_signature", column: "signatureFileId" },
};

export function isEmployeeImageKind(v: unknown): v is EmployeeImageKind {
  return v === "photo" || v === "signature";
}

/** Store `file` as this employee's photo or signature, replacing any before it. */
export async function setEmployeeImage(args: {
  employeeId: string;
  kind: EmployeeImageKind;
  file: File;
  uploadedByUserId: string;
}): Promise<StoredFileInfo> {
  const { purpose, column } = EMPLOYEE_IMAGE[args.kind];

  const before = await prisma.employee.findUnique({
    where: { id: args.employeeId },
    select: { photoFileId: true, signatureFileId: true },
  });
  if (!before) throw new Error("Employee not found");

  const stored = await storeUpload(purpose, args.file, args.uploadedByUserId);
  try {
    await prisma.employee.update({
      where: { id: args.employeeId },
      data: { [column]: stored.id },
    });
  } catch (e) {
    await deleteStoredFile(stored.id).catch(() => {});
    throw e;
  }

  const old = before[column];
  // The new image is already in place, so a failure here costs an orphaned
  // object, not the person's photo.
  if (old && old !== stored.id) await deleteStoredFile(old).catch(() => {});
  return stored;
}

/** Remove this employee's photo or signature. */
export async function removeEmployeeImage(employeeId: string, kind: EmployeeImageKind) {
  const { column } = EMPLOYEE_IMAGE[kind];
  const emp = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { photoFileId: true, signatureFileId: true },
  });
  const old = emp?.[column];
  if (!old) return;
  await prisma.employee.update({ where: { id: employeeId }, data: { [column]: null } });
  await deleteStoredFile(old).catch(() => {});
}

/**
 * The URL a page uses to show the image, or null when there is none. It names
 * the internal route, never S3: the route checks access each time. `v` changes
 * when the file does, so a browser holding the old redirect fetches afresh.
 */
export function employeeImageSrc(
  employeeId: string,
  kind: EmployeeImageKind,
  fileId: number | null | undefined,
): string | null {
  return fileId ? `/api/employees/${employeeId}/photo?kind=${kind}&v=${fileId}` : null;
}
