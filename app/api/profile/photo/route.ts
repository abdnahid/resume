import { NextResponse } from "next/server";
import { getViewer } from "@/lib/auth-guard";
import { missingS3Config, StorageRejection } from "@/lib/storage";
import {
  isEmployeeImageKind,
  removeEmployeeImage,
  setEmployeeImage,
  employeeImageSrc,
} from "@/lib/employee-images";

/**
 * Upload or remove **your own** profile photo or signature (D162).
 *
 * Only ever the signed-in employee's: the id comes from the session, never the
 * request, so there is no way to name somebody else. Saved at once, like every
 * other field on the profile — profile approval is a separate submit step.
 *
 * POST   multipart { kind: "photo" | "signature", file }
 * DELETE ?kind=photo | signature
 */
async function self() {
  const viewer = await getViewer();
  if (!viewer || viewer.accountType !== "INTERNAL" || !viewer.employeeId) return null;
  return viewer;
}

export async function POST(req: Request) {
  const viewer = await self();
  if (!viewer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  if (missingS3Config().length)
    return NextResponse.json(
      { error: "File storage is not set up yet, so photos cannot be uploaded. Ask the administrator." },
      { status: 503 },
    );

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected a file upload." }, { status: 400 });
  }
  const kind = form.get("kind");
  const file = form.get("file");
  if (!isEmployeeImageKind(kind))
    return NextResponse.json({ error: "Which image — photo or signature?" }, { status: 400 });
  if (!(file instanceof File))
    return NextResponse.json({ error: "Choose a file." }, { status: 400 });

  try {
    const stored = await setEmployeeImage({
      employeeId: viewer.employeeId!,
      kind,
      file,
      uploadedByUserId: viewer.id,
    });
    return NextResponse.json({
      file: stored,
      src: employeeImageSrc(viewer.employeeId!, kind, stored.id),
    });
  } catch (e) {
    if (e instanceof StorageRejection)
      return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("profile image upload failed", e);
    return NextResponse.json({ error: "The upload failed. Try again." }, { status: 502 });
  }
}

export async function DELETE(req: Request) {
  const viewer = await self();
  if (!viewer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const kind = new URL(req.url).searchParams.get("kind");
  if (!isEmployeeImageKind(kind))
    return NextResponse.json({ error: "Which image — photo or signature?" }, { status: 400 });
  try {
    await removeEmployeeImage(viewer.employeeId!, kind);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("profile image removal failed", e);
    return NextResponse.json({ error: "Could not remove it. Try again." }, { status: 502 });
  }
}
