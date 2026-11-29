import { redirect } from "next/navigation";
import { getRosterRows } from "@/lib/db";
import { getHrAccess } from "@/lib/hr-access";
import { getOrgPostsFlat, getOrgRoots, resolveOfficeRootId } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import EmployeeTable from "./_components/EmployeeTable";

/**
 * The roster. Scoped by `getHrAccess()` (D160): a superadmin sees every office,
 * everybody else their own — an office head and an office admin with actions,
 * the rest as a directory. The rows are directory fields for everybody; see
 * `RosterRow` for why.
 */
export default async function ListingPage() {
  const access = await getHrAccess();
  if (!access) redirect("/login");

  // The release modal's office and post pickers are the only reason to load the
  // organogram here, so nobody else is sent it.
  const needsPickers = access.can.releaseAndApprove;

  const [employees, orgPosts, orgRoots, rawOffices] = await Promise.all([
    access.unscoped ? Promise.resolve([]) : getRosterRows(access.officeId),
    needsPickers ? getOrgPostsFlat() : Promise.resolve([]),
    needsPickers ? getOrgRoots() : Promise.resolve([]),
    needsPickers ? prisma.office.findMany({ orderBy: { id: "asc" } }) : Promise.resolve([]),
  ]);

  const offices = rawOffices.map((o) => ({
    id: o.id,
    nameBn: o.nameBn,
    nameEn: o.nameEn,
    type: o.type as string,
    rootId: resolveOfficeRootId(o.nameEn, o.type as string, orgRoots),
  }));

  const wings = orgRoots.filter((r) => r.category === "wing");

  return (
    <div>
      <EmployeeTable
        employees={employees}
        can={access.can}
        unscoped={access.unscoped}
        orgPosts={orgPosts}
        wings={wings}
        offices={offices}
      />
    </div>
  );
}
