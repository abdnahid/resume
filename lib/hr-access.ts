import { prisma } from "./prisma";
import { getViewer, type Viewer } from "./auth-guard";
import { hasRole } from "./roles";

/**
 * Who may see which employees on the HR side, and what they may do to them
 * (D160). **Every HR roster read and every per-employee page asks this**, rather
 * than comparing `role` inline — the inline checks are how the roster came to
 * be scoped for `officeadmin` alone, so that an office head, and every plain
 * employee, was sent the whole institute.
 *
 * | Role         | Sees                 | Resume | Card | Release / approve joining |
 * |--------------|----------------------|--------|------|---------------------------|
 * | superadmin   | every office         | any    | any  | any                       |
 * | officeadmin  | own office           | own office | own office | own office      |
 * | office_head  | own office           | own office | —    | —                         |
 * | anyone else  | own office, directory fields only | — | own only | —            |
 *
 * The roster payload is the same directory shape for everybody
 * (`getRosterRows()`); personal and salary details are only ever read on the
 * per-employee pages, which check `canViewResume()` / `canViewCard()` first.
 *
 * Roles are asked through `hasRole()` on the viewer's row (D122), never by
 * comparing the session's primary role.
 */

export type HrAccess = {
  viewer: Viewer;
  /** Null when the viewer sees every office. */
  officeId: number | null;
  /** True when the viewer has no office to be scoped to — sees nobody. */
  unscoped: boolean;
  can: {
    /** Choose among offices on the roster — superadmin only. */
    pickOffice: boolean;
    viewResume: boolean;
    viewCard: boolean;
    releaseAndApprove: boolean;
    /** Superadmin: any role, anyone. Office admin: the branch roles, own office. */
    assignRoles: boolean;
    /** Edit, assign initial post, assign role, reset password. */
    superadminActions: boolean;
  };
};

/**
 * An employee's office: their live posting, falling back to the legacy
 * `Employee.officeId` when they have none. The same rule as
 * `employeesOfOffice()` — the two must never be compared against each other's
 * definition, or someone is visible on one office's screen and acted on by
 * another.
 */
export async function currentOfficeOf(employeeId: string): Promise<number | null> {
  const emp = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      officeId: true,
      postings: { where: { relievedAt: null }, take: 1, select: { officeId: true } },
    },
  });
  if (!emp) return null;
  return emp.postings[0]?.officeId ?? emp.officeId;
}

/** The signed-in member of staff's HR access, or null for anyone else. */
export async function getHrAccess(): Promise<HrAccess | null> {
  const viewer = await getViewer();
  if (!viewer || viewer.accountType !== "INTERNAL") return null;

  const isSuper = hasRole(viewer, "superadmin");
  const isAdmin = hasRole(viewer, "officeadmin");
  const isHead = hasRole(viewer, "office_head");

  const officeId = isSuper
    ? null
    : viewer.employeeId
      ? await currentOfficeOf(viewer.employeeId)
      : null;

  return {
    viewer,
    officeId,
    unscoped: !isSuper && officeId === null,
    can: {
      pickOffice: isSuper,
      viewResume: isSuper || isAdmin || isHead,
      viewCard: isSuper || isAdmin,
      releaseAndApprove: isSuper || isAdmin,
      assignRoles: isSuper || isAdmin,
      superadminActions: isSuper,
    },
  };
}

/** Is this employee inside the viewer's office scope? */
export async function inScope(access: HrAccess, employeeId: string): Promise<boolean> {
  if (access.can.pickOffice) return true;
  if (access.officeId === null) return false;
  return (await currentOfficeOf(employeeId)) === access.officeId;
}

/** May the viewer open this employee's resume? */
export async function canViewResume(access: HrAccess, employeeId: string): Promise<boolean> {
  if (employeeId === access.viewer.employeeId) return true;
  if (!access.can.viewResume) return false;
  return inScope(access, employeeId);
}

/** May the viewer open this employee's ID card? Their own always. */
export async function canViewCard(access: HrAccess, employeeId: string): Promise<boolean> {
  if (employeeId === access.viewer.employeeId) return true;
  if (!access.can.viewCard) return false;
  return inScope(access, employeeId);
}
