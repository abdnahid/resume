import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canViewCard, canViewResume, getHrAccess } from "@/lib/hr-access";
import { signedUrl } from "@/lib/storage";
import { EMPLOYEE_IMAGE, isEmployeeImageKind } from "@/lib/employee-images";

/**
 * Show an employee's photo or signature (D162): `?kind=photo | signature`.
 *
 * The image appears on the resume and the ID card, so whoever may open either
 * may see it — the employee themself, superadmin, and their office's admin and
 * head (D160). Anybody else gets 404, not 403, so the route does not confirm
 * who has uploaded one.
 *
 * Answers with a redirect to a five-minute signed S3 URL. The redirect is
 * cached privately for less than that, so a page that shows the same photo
 * twice does not ask twice, and never holds a URL past its expiry.
 */
export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const notFound = () => new NextResponse(null, { status: 404 });

  const access = await getHrAccess();
  if (!access) return notFound();

  const { id } = await context.params;
  const kind = new URL(req.url).searchParams.get("kind");
  if (!isEmployeeImageKind(kind)) return notFound();

  const allowed = (await canViewResume(access, id)) || (await canViewCard(access, id));
  if (!allowed) return notFound();

  const emp = await prisma.employee.findUnique({
    where: { id },
    select: { photoFileId: true, signatureFileId: true },
  });
  const fileId = emp?.[EMPLOYEE_IMAGE[kind].column];
  if (!fileId) return notFound();

  const url = await signedUrl(fileId, { disposition: "inline", expiresInSeconds: 300 });
  if (!url) return notFound();

  return NextResponse.redirect(url, {
    status: 302,
    headers: { "Cache-Control": "private, max-age=240" },
  });
}
