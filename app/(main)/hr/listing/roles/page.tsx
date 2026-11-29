import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getHrAccess } from "@/lib/hr-access";
import { ASSIGNABLE_ROLES, OFFICE_GRANTABLE_ROLES } from "@/lib/roles";
import { employeesOfOffice } from "@/lib/salary/payroll";
import { displayDesignation } from "@/lib/workflow/chain";
import RoleManager from "./_components/RoleManager";

/**
 * Who holds which role.
 *
 * A superadmin sees everybody and may grant anything. An office admin sees
 * their own office and may grant the branch payroll roles — data entry,
 * accounts manager, DDO (D160); the other roles are shown so they can see who
 * holds them, but only a superadmin can change those. `setRoles()` enforces the
 * same rule, so the screen is a convenience, not the guard.
 */
export default async function RolesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const access = await getHrAccess();
  if (!access) redirect("/login");
  if (!access.can.assignRoles) redirect("/hr/listing");

  const isSuper = access.can.pickOffice;
  const { q } = await searchParams;

  const employees =
    access.unscoped
      ? []
      : await prisma.employee.findMany({
          where: isSuper || access.officeId === null ? undefined : employeesOfOffice(access.officeId),
          select: {
            id: true,
            nameEn: true,
            nameBn: true,
            designationBn: true,
            category: true,
            // The desk is the job where somebody has confirmed the seat (D124), so
            // the title shown here is `displayDesignation()`'s and not the raw
            // record — which is where the two were seen to disagree.
            orgPostIsInferred: true,
            orgPost: { select: { nameBn: true } },
            actingOrgPost: { select: { nameBn: true } },
            user: { select: { role: true, roles: true } },
            office: { select: { id: true, nameEn: true } },
          },
          orderBy: { id: "asc" },
        });

  const offices = isSuper
    ? await prisma.office.findMany({ select: { id: true, nameEn: true }, orderBy: { id: "asc" } })
    : [];

  return (
    <RoleManager
      me={access.viewer.employeeId ?? ""}
      offices={offices}
      grantable={isSuper ? [...ASSIGNABLE_ROLES] : [...OFFICE_GRANTABLE_ROLES]}
      initialSearch={q ?? ""}
      employees={employees.map((e) => ({
        id: e.id,
        nameEn: e.nameEn,
        nameBn: e.nameBn,
        designationBn:
          displayDesignation(
            e.designationBn,
            (e.actingOrgPost ?? e.orgPost)?.nameBn ?? null,
            e.actingOrgPost !== null,
            e.actingOrgPost === null && e.orgPostIsInferred,
          ) ?? e.designationBn,
        category: e.category,
        role: e.user?.role ?? "employee",
        roles: e.user?.roles?.length ? e.user.roles : [e.user?.role ?? "employee"],
        officeId: e.office.id,
        officeName: e.office.nameEn,
      }))}
    />
  );
}
