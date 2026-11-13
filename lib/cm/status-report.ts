/**
 * The application status report — server half (D159).
 *
 * One row per submitted file: when it came in, where it is, who it is waiting
 * on, for how long, and why. An office administrator gets their own office's
 * files; a superadmin gets every office's, which is the whole-BSTI report.
 *
 * **Everything is read, nothing is stored.** There is no status column to keep
 * in step: the answer is derived from the same rows the files are worked from —
 * the holder, the movement log, the correction rounds, the inspection, the
 * letters, the boxes and the laboratory orders — so the report cannot disagree
 * with the file it describes. `diagnose()` in `status-diagnosis.ts` makes the
 * one judgement; this file only gathers.
 *
 * **One query for the facts, two for the office-wide gaps.** The board learned
 * that a request per row is what makes a page slow against Neon, and a
 * whole-BSTI report is every row there is.
 *
 * It reads across the D70 cut (box → registration → specimen → order) for the
 * one thing CM is allowed to learn — whether each order's report is approved,
 * and its due date — and nothing about the bench, the same line
 * `lab-progress.ts` holds.
 */
import { prisma } from "@/lib/prisma";
import type { ApplicationState, Prisma, Role } from "@/generated/prisma/client";
import { officeShortName } from "@/lib/labs/grid";
import { hasAnyRole } from "@/lib/roles";
import type { WorkflowActor } from "@/lib/workflow/inbox";
import { stageInfo } from "./states";
import { daysBetween, diagnose, type Diagnosis, type FileFacts } from "./status-diagnosis";

export type ReportFilter = {
  /** Null for every office — superadmin only, decided by the caller. */
  officeId: number | null;
  /** Submitted on or after. */
  from?: Date | null;
  /** Submitted on or before (inclusive of the day). */
  to?: Date | null;
  includeClosed?: boolean;
};

export type ReportRow = {
  id: number;
  applicationNo: string | null;
  officeId: number | null;
  office: string;
  organization: string;
  factory: string;
  district: string | null;
  product: string | null;
  state: ApplicationState;
  stage: string;
  submittedAt: Date | null;
  ageDays: number;
  /** Days the clock was with the applicant — corrections, development, fee, boxes. */
  applicantDays: number;
  /** Age less the applicant's share: BSTI's own time on the file. */
  bstiDays: number;
  holder: string | null;
  holderDesignation: string | null;
  holderSince: Date | null;
  lastActivityAt: Date;
  shortfallRounds: number;
  inspectionOn: Date | null;
  orderNo: string | null;
  diagnosis: Diagnosis;
};

const SELECT = {
  id: true,
  applicationNo: true,
  state: true,
  submittedAt: true,
  updatedAt: true,
  bstiOfficeId: true,
  testFeePoisha: true,
  bstiOffice: { select: { nameEn: true } },
  organization: { select: { nameEn: true } },
  factory: { select: { nameEn: true, district: true } },
  product: { select: { nameEn: true } },
  holderEmployeeId: true,
  holder: {
    select: {
      nameEn: true,
      status: true,
      designationEn: true,
      designationBn: true,
      orgPostId: true,
      actingOrgPostId: true,
    },
  },
  testFeePayment: { select: { status: true, paidAt: true } },
  movements: {
    select: { toEmployeeId: true, createdAt: true },
    orderBy: { id: "asc" },
  },
  shortfalls: {
    select: {
      roundNo: true,
      raisedAt: true,
      respondedAt: true,
      _count: { select: { items: true } },
    },
    orderBy: { roundNo: "asc" },
  },
  developmentNotices: {
    select: { roundNo: true, raisedAt: true, respondedAt: true },
    orderBy: { roundNo: "asc" },
  },
  inspection: {
    select: { scheduledOn: true, proposedAt: true, approvedAt: true, orderNo: true },
  },
  inspectionReport: {
    select: { preparedAt: true, submittedAt: true, approvedAt: true },
  },
  letters: { select: { issuedAt: true } },
  consignments: {
    select: {
      officeId: true,
      office: { select: { nameEn: true } },
      state: true,
      submittedAt: true,
      openedAt: true,
      registry: {
        select: {
          sample: {
            select: {
              labTestOrder: {
                select: {
                  id: true,
                  state: true,
                  dueOn: true,
                  receivedByWingAt: true,
                  reportedAt: true,
                  report: { select: { approvedAt: true, reportNo: true } },
                },
              },
            },
          },
        },
      },
    },
    orderBy: { id: "asc" },
  },
} satisfies Prisma.ApplicationSelect;

type Raw = Prisma.ApplicationGetPayload<{ select: typeof SELECT }>;

/**
 * Offices with at least one person holding `role` — the office-wide gaps that
 * make a file blocked rather than late. The office is the current posting with
 * the legacy column as fallback, the rule `actorFor()` uses.
 */
async function officesHolding(role: Role): Promise<Set<number>> {
  const users = await prisma.user.findMany({
    where: { accountType: "INTERNAL", OR: [{ roles: { has: role } }, { role }] },
    select: { username: true },
  });
  const ids = users.map((u) => u.username).filter((u): u is string => !!u);
  if (!ids.length) return new Set();
  const employees = await prisma.employee.findMany({
    where: { id: { in: ids }, status: "active" },
    select: {
      officeId: true,
      postings: { where: { relievedAt: null }, select: { officeId: true }, take: 1 },
    },
  });
  return new Set(
    employees
      .map((e) => e.postings[0]?.officeId ?? e.officeId)
      .filter((id): id is number => id != null),
  );
}

export async function statusReport(filter: ReportFilter, now = new Date()): Promise<ReportRow[]> {
  const to = filter.to ? new Date(filter.to.getTime() + 86_400_000 - 1) : null;
  const where: Prisma.ApplicationWhereInput = {
    submittedAt: {
      not: null,
      ...(filter.from ? { gte: filter.from } : {}),
      ...(to ? { lte: to } : {}),
    },
    ...(filter.officeId ? { bstiOfficeId: filter.officeId } : {}),
    ...(filter.includeClosed
      ? {}
      : { state: { notIn: ["rejected", "withdrawn", "lapsed", "inspection_failed"] } }),
  };

  // Sequential: the pg adapter warns about concurrent queries on one client.
  const apps = await prisma.application.findMany({ where, select: SELECT, orderBy: { submittedAt: "asc" } });
  const heads = await officesHolding("office_head");
  const counters = await officesHolding("one_stop");

  return apps.map((a) => toRow(a, heads, counters, now));
}

function toRow(a: Raw, heads: Set<number>, counters: Set<number>, now: Date): ReportRow {
  const lastTo = [...a.movements].reverse().find((m) => m.toEmployeeId === a.holderEmployeeId);
  const openShortfall = a.shortfalls.find((s) => !s.respondedAt) ?? null;
  const lastResponded = [...a.shortfalls].reverse().find((s) => s.respondedAt) ?? null;
  const openNotice = a.developmentNotices.find((n) => !n.respondedAt) ?? null;
  const lettersIssuedAt = a.letters.reduce<Date | null>(
    (m, l) => (!m || l.issuedAt < m ? l.issuedAt : m),
    null,
  );
  const paidAt = a.testFeePayment?.status === "paid" ? a.testFeePayment.paidAt : null;

  // One order can be split across boxes; de-duplicate on id.
  const orders = new Map<number, FileFacts["orders"][number]>();
  for (const c of a.consignments) {
    for (const r of c.registry) {
      const o = r.sample.labTestOrder;
      if (orders.has(o.id)) continue;
      orders.set(o.id, {
        office: c.office ? officeShortName(c.office.nameEn) : "—",
        state: o.state,
        reported: !!o.report?.approvedAt && !!o.report.reportNo,
        dueOn: o.dueOn,
        receivedByWingAt: o.receivedByWingAt,
      });
    }
  }

  const stamps: (Date | null | undefined)[] = [
    a.submittedAt,
    ...a.movements.map((m) => m.createdAt),
    ...a.shortfalls.flatMap((s) => [s.raisedAt, s.respondedAt]),
    ...a.developmentNotices.flatMap((n) => [n.raisedAt, n.respondedAt]),
    a.inspection?.proposedAt,
    a.inspection?.approvedAt,
    a.inspectionReport?.submittedAt,
    a.inspectionReport?.approvedAt,
    lettersIssuedAt,
    paidAt,
    ...a.consignments.flatMap((c) => [c.submittedAt, c.openedAt]),
    ...a.consignments.flatMap((c) =>
      c.registry.flatMap((r) => [
        r.sample.labTestOrder.receivedByWingAt,
        r.sample.labTestOrder.reportedAt,
        r.sample.labTestOrder.report?.approvedAt,
      ]),
    ),
  ];
  const lastActivityAt = stamps.reduce<Date>(
    (m, d) => (d && d > m ? d : m),
    a.submittedAt ?? a.updatedAt,
  );

  const facts: FileFacts = {
    state: a.state,
    submittedAt: a.submittedAt,
    lastActivityAt,
    holder: a.holder
      ? {
          name: a.holder.nameEn,
          designation: a.holder.designationEn ?? a.holder.designationBn,
          active: a.holder.status === "active",
          hasDesk: a.holder.orgPostId != null || a.holder.actingOrgPostId != null,
        }
      : null,
    holderSince: lastTo?.createdAt ?? null,
    officeHasHead: a.bstiOfficeId != null && heads.has(a.bstiOfficeId),
    openShortfall: openShortfall
      ? { roundNo: openShortfall.roundNo, raisedAt: openShortfall.raisedAt, items: openShortfall._count.items }
      : null,
    lastShortfallResponse: lastResponded?.respondedAt
      ? { roundNo: lastResponded.roundNo, respondedAt: lastResponded.respondedAt }
      : null,
    openDevelopmentNotice: openNotice ? { roundNo: openNotice.roundNo, raisedAt: openNotice.raisedAt } : null,
    plan: a.inspection
      ? { scheduledOn: a.inspection.scheduledOn, proposedAt: a.inspection.proposedAt, approvedAt: a.inspection.approvedAt }
      : null,
    report: a.inspectionReport
      ? { submittedAt: a.inspectionReport.submittedAt, approvedAt: a.inspectionReport.approvedAt }
      : null,
    lettersIssuedAt,
    testFee: { poisha: a.testFeePoisha, paidAt },
    boxes: a.consignments.map((c) => ({
      office: c.office ? officeShortName(c.office.nameEn) : "—",
      state: c.state,
      submittedAt: c.submittedAt,
      officeHasCounter: c.officeId != null && counters.has(c.officeId),
    })),
    orders: [...orders.values()],
  };

  // **The applicant's share of the clock.** Spec §5.2 pauses the clock while a
  // file is with the applicant, so a file that is 60 days old and spent 40 of
  // them waiting on corrections is not BSTI being slow for 60 days.
  const span = (from: Date | null | undefined, until: Date | null | undefined) =>
    from ? daysBetween(from, until ?? now) : 0;
  const lastBox = a.consignments.every((c) => c.submittedAt)
    ? a.consignments.reduce<Date | null>((m, c) => (c.submittedAt && (!m || c.submittedAt > m) ? c.submittedAt : m), null)
    : null;
  const applicantDays =
    a.shortfalls.reduce((n, s) => n + span(s.raisedAt, s.respondedAt), 0) +
    a.developmentNotices.reduce((n, d) => n + span(d.raisedAt, d.respondedAt), 0) +
    span(lettersIssuedAt, paidAt) +
    (paidAt && a.consignments.length ? span(paidAt, lastBox) : 0);

  const ageDays = a.submittedAt ? daysBetween(a.submittedAt, now) : 0;

  return {
    id: a.id,
    applicationNo: a.applicationNo,
    officeId: a.bstiOfficeId,
    office: a.bstiOffice ? officeShortName(a.bstiOffice.nameEn) : "—",
    organization: a.organization.nameEn,
    factory: a.factory.nameEn,
    district: a.factory.district,
    product: a.product?.nameEn ?? null,
    state: a.state,
    stage: stageInfo(a.state).label,
    submittedAt: a.submittedAt,
    ageDays,
    applicantDays: Math.min(applicantDays, ageDays),
    bstiDays: Math.max(0, ageDays - applicantDays),
    holder: a.holder?.nameEn ?? null,
    holderDesignation: a.holder ? (a.holder.designationEn ?? a.holder.designationBn) : null,
    holderSince: facts.holderSince,
    lastActivityAt,
    shortfallRounds: a.shortfalls.length,
    inspectionOn: a.inspection?.scheduledOn ?? null,
    orderNo: a.inspection?.orderNo ?? null,
    diagnosis: diagnose(facts, now),
  };
}

/**
 * Whose files this person may report on, or null for nobody.
 *
 * A superadmin reports on BSTI and may narrow to one office. An office admin
 * and an office head are pinned to their own — the admin because that is the
 * office they administer, the head because they receive its post. Asked of the
 * whole role set (D122): an office admin is often its head as well.
 */
export function reportScope(actor: WorkflowActor): { officeId: number | null; pinned: boolean } | null {
  if (actor.role === "superadmin") return { officeId: null, pinned: false };
  if (hasAnyRole(actor, "officeadmin", "office_head") && actor.officeId) {
    return { officeId: actor.officeId, pinned: true };
  }
  return null;
}

/** The offices a superadmin may pick from. */
export async function reportOffices() {
  const offices = await prisma.office.findMany({
    select: { id: true, nameEn: true },
    orderBy: { id: "asc" },
  });
  return offices.map((o) => ({ id: o.id, name: officeShortName(o.nameEn) }));
}

/** Rows as CSV, for Excel. Dates as ISO days so a spreadsheet sorts them. */
export function reportCsv(rows: ReportRow[]): string {
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  const header = [
    "Application no", "Office", "Company", "Factory", "District", "Product",
    "Submitted", "Age (days)", "BSTI days", "Applicant days", "Stage",
    "Waiting on", "Who", "Reason", "Since", "Idle (days)", "Status", "Fix",
    "Holder", "Holder designation", "With holder since", "Last activity",
    "Correction rounds", "Inspection date", "Office order",
  ];
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((r) =>
    [
      r.applicationNo, r.office, r.organization, r.factory, r.district, r.product,
      day(r.submittedAt), r.ageDays, r.bstiDays, r.applicantDays, r.stage,
      WAITING_LABELS[r.diagnosis.waitingOn], r.diagnosis.who, r.diagnosis.reason,
      day(r.diagnosis.since), r.diagnosis.idleDays, SEVERITY_LABELS[r.diagnosis.severity],
      r.diagnosis.fix, r.holder, r.holderDesignation, day(r.holderSince),
      day(r.lastActivityAt), r.shortfallRounds, day(r.inspectionOn), r.orderNo,
    ].map(esc).join(","),
  );
  // BOM so Excel reads the Bengali designations as UTF-8.
  return "﻿" + [header.join(","), ...lines].join("\r\n");
}

export const WAITING_LABELS: Record<Diagnosis["waitingOn"], string> = {
  office_head: "Office head",
  desk: "BSTI desk",
  applicant: "Applicant",
  counter: "One Stop counter",
  laboratory: "Laboratory",
  closed: "Closed",
};

export const SEVERITY_LABELS: Record<Diagnosis["severity"], string> = {
  blocked: "Blocked",
  overdue: "Overdue",
  on_track: "On track",
  closed: "Closed",
};
