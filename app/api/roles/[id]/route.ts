import { NextResponse } from "next/server";
import { getHrAccess } from "@/lib/hr-access";
import { setRoles } from "@/lib/roles-service";

/**
 * Set an employee's roles.
 *
 * A superadmin may set anything for anyone. An office admin may grant and
 * remove the branch payroll roles — data entry, accounts manager, DDO — for
 * staff of their own office (D160); `setRoles()` enforces both halves, so this
 * route only says which scope applies.
 *
 * The `[id]` is the **employee id**, not the user id — that is what an
 * administrator knows and what every other screen is keyed on.
 *
 * Takes the **whole set** (D122). A single `role` is still accepted so that an
 * older caller keeps working, and means "these and nothing else".
 */
export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const access = await getHrAccess();
  if (!access) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!access.can.assignRoles)
    return NextResponse.json(
      { error: "Only a superadmin or an office admin can assign roles." },
      { status: 403 },
    );
  // An office admin with no office on record has nobody to act on.
  if (access.unscoped)
    return NextResponse.json({ error: "Your account has no office on record." }, { status: 403 });

  const { id } = await context.params;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const roles = Array.isArray(body.roles)
    ? body.roles.map(String)
    : typeof body.role === "string"
      ? [body.role]
      : [];
  if (!roles.length)
    return NextResponse.json({ error: "Which roles?" }, { status: 400 });

  try {
    const r = await setRoles({
      employeeId: id,
      roles,
      actingEmployeeId: access.viewer.employeeId ?? "",
      officeScope: access.can.pickOffice ? null : access.officeId,
    });
    return NextResponse.json(r);
  } catch (e) {
    const message = (e as Error).message;
    return NextResponse.json(
      { error: message },
      { status: message.includes("not found") ? 404 : 409 },
    );
  }
}
