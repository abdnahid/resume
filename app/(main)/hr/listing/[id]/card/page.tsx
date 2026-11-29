import { notFound, redirect } from "next/navigation";
import { getHrAccess, canViewCard } from "@/lib/hr-access";
import { getEmployeeRecord } from "@/lib/db";
import { getActiveIdCard } from "@/lib/id-card";
import IdCardDocument from "./_components/IdCardDocument";

export default async function IdCardPage({
  params,
}: {
  params: { id: string };
}) {
  const { id } = params;

  // Superadmin → any. Office admin → view-only, own office (by current posting,
  // not the legacy column). Anybody → their own card. Only a superadmin may
  // generate or modify cards (D160).
  const access = await getHrAccess();
  if (!access) redirect("/login");
  if (!(await canViewCard(access, id))) redirect("/hr/listing");
  const isSuper = access.can.superadminActions;

  const record = await getEmployeeRecord(id).catch(() => null);
  if (!record) notFound();

  const authorization = await getActiveIdCard(id);

  return (
    <IdCardDocument record={record} authorization={authorization} canManage={isSuper} />
  );
}
