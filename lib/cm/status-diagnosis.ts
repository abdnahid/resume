/**
 * **Why is this file where it is?** — the status report's one judgement (D159).
 *
 * Prisma-free (D9). `status-report.ts` gathers the facts about a file; this
 * turns them into four answers an office administrator can act on: who the
 * file is waiting on, what they are expected to do, since when, and whether
 * that is normal, late, or something no desk can fix.
 *
 * **Blocked is not the same as late.** A late file has somebody who could move
 * it and has not. A blocked one has nobody: its holder has retired (D76), its
 * holder has no organogram desk and so `pass()` refuses every move, the office
 * has no `office_head` to receive it, or a box is going to an office with no
 * One Stop clerk to take it in (D93). Each of those needs an administrator,
 * and the reason says which screen fixes it — a report that only said "stuck
 * 40 days" would send somebody to chase an officer who cannot do anything.
 *
 * The rules key off `state`, and where a state does not say enough (an approved
 * inspection whose date has passed, a box at an office with no counter) off the
 * rows behind it. Anything not named here falls back to the stage label and the
 * desk threshold, so a new state degrades to a plain report rather than a
 * wrong one.
 */
import type { ApplicationState } from "@/generated/prisma/client";
import { idleThresholdDays, SAMPLE_SUBMISSION_DAYS, type WaitingOn } from "./policy";
import { stageInfo } from "./states";

export type Severity = "blocked" | "overdue" | "on_track" | "closed";

export type FileFacts = {
  state: ApplicationState;
  submittedAt: Date | null;
  /** Latest timestamp of anything that happened on the file. */
  lastActivityAt: Date;
  holder: {
    name: string;
    designation: string | null;
    active: boolean;
    /** Holds an organogram post (or one in additional charge) — `pass()` needs one. */
    hasDesk: boolean;
  } | null;
  /** When the current holder was handed it. */
  holderSince: Date | null;
  officeHasHead: boolean;
  openShortfall: { roundNo: number; raisedAt: Date; items: number } | null;
  lastShortfallResponse: { roundNo: number; respondedAt: Date } | null;
  openDevelopmentNotice: { roundNo: number; raisedAt: Date } | null;
  plan: { scheduledOn: Date; proposedAt: Date; approvedAt: Date | null } | null;
  report: { submittedAt: Date | null; approvedAt: Date | null } | null;
  lettersIssuedAt: Date | null;
  testFee: { poisha: number | null; paidAt: Date | null };
  boxes: {
    office: string;
    state: string;
    submittedAt: Date | null;
    officeHasCounter: boolean;
  }[];
  orders: {
    office: string;
    state: string;
    reported: boolean;
    dueOn: Date | null;
    receivedByWingAt: Date | null;
  }[];
};

export type Diagnosis = {
  waitingOn: WaitingOn | "closed";
  /** Who, in words: a name, "the applicant", "Khulna counter". */
  who: string;
  /** What is expected of them, or what is wrong. */
  reason: string;
  /** When the wait began. */
  since: Date;
  idleDays: number;
  severity: Severity;
  /** For a blocked file: where an administrator fixes it. */
  fix?: string;
};

const CLOSED: ApplicationState[] = ["rejected", "withdrawn", "lapsed", "inspection_failed"];

const DAY = 86_400_000;
export const daysBetween = (from: Date, to: Date) =>
  Math.max(0, Math.floor((to.getTime() - from.getTime()) / DAY));

const fmt = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const later = (...ds: (Date | null | undefined)[]) =>
  ds.reduce<Date | null>((m, d) => (d && (!m || d > m) ? d : m), null);

export function diagnose(f: FileFacts, now: Date = new Date()): Diagnosis {
  const make = (
    waitingOn: Diagnosis["waitingOn"],
    who: string,
    reason: string,
    since: Date,
    opts: { threshold?: number; severity?: Severity; fix?: string } = {},
  ): Diagnosis => {
    const idleDays = daysBetween(since, now);
    const threshold =
      opts.threshold ?? (waitingOn === "closed" ? Infinity : idleThresholdDays(waitingOn));
    return {
      waitingOn,
      who,
      reason,
      since,
      idleDays,
      severity: opts.severity ?? (idleDays > threshold ? "overdue" : "on_track"),
      fix: opts.fix,
    };
  };

  const holderName = f.holder
    ? `${f.holder.name}${f.holder.designation ? `, ${f.holder.designation}` : ""}`
    : "nobody";
  const deskSince = later(f.holderSince, f.lastActivityAt) ?? f.lastActivityAt;

  if (CLOSED.includes(f.state)) {
    return make("closed", "—", stageInfo(f.state).label, f.lastActivityAt, { severity: "closed" });
  }

  // ── Faults no desk can fix. Checked first: a late file with a retired holder
  //    is a retired-holder problem, and chasing the deadline is pointless.
  if (f.holder && !f.holder.active) {
    return make("desk", holderName, "Held by an officer who is no longer serving — nobody can pass it on.", deskSince, {
      severity: "blocked",
      fix: "Move it to the office head: npm run fix:orphaned-files (D76).",
    });
  }
  if (f.state === "submitted" && !f.holder) {
    if (!f.officeHasHead) {
      return make("office_head", "no office head", "Nobody at this office holds the office head role, so nobody can receive it.", f.submittedAt ?? f.lastActivityAt, {
        severity: "blocked",
        fix: "Grant office_head at /hr/listing/roles.",
      });
    }
    return make("office_head", "the office head", "Submitted, not yet received.", f.submittedAt ?? f.lastActivityAt);
  }

  // ── With the applicant.
  if (f.state === "shortfall_issued" && f.openShortfall) {
    const s = f.openShortfall;
    return make("applicant", "the applicant", `Corrections requested — round ${s.roundNo}, ${s.items} ${s.items === 1 ? "point" : "points"}. Not yet answered.`, s.raisedAt);
  }
  if (f.state === "awaiting_factory_development" && f.openDevelopmentNotice) {
    const n = f.openDevelopmentNotice;
    return make("applicant", "the applicant", `Factory found not ready — development notice ${n.roundNo} not yet answered.`, n.raisedAt);
  }
  if (f.state === "test_fee_demanded") {
    const amount = f.testFee.poisha != null ? ` of ৳${(f.testFee.poisha / 100).toLocaleString("en-IN")}` : "";
    return make("applicant", "the applicant", `Testing fee${amount} unpaid.`, f.lettersIssuedAt ?? f.lastActivityAt, {
      threshold: SAMPLE_SUBMISSION_DAYS,
    });
  }
  if (f.state === "test_fee_paid" || f.state === "sample_partially_received") {
    const outstanding = f.boxes.filter((b) => !b.submittedAt);
    const noCounter = outstanding.filter((b) => !b.officeHasCounter);
    if (noCounter.length) {
      return make("counter", noCounter.map((b) => b.office).join(", "), `No One Stop clerk at ${noCounter.map((b) => b.office).join(", ")} — the box cannot be received there.`, f.testFee.paidAt ?? f.lastActivityAt, {
        severity: "blocked",
        fix: "Grant one_stop to someone at that office at /hr/listing/roles.",
      });
    }
    if (outstanding.length) {
      return make("applicant", "the applicant", `${outstanding.length} of ${f.boxes.length} ${f.boxes.length === 1 ? "box" : "boxes"} not handed in: ${outstanding.map((b) => b.office).join(", ")}.`, later(f.testFee.paidAt, ...f.boxes.map((b) => b.submittedAt)) ?? f.lastActivityAt, {
        threshold: SAMPLE_SUBMISSION_DAYS,
      });
    }
  }

  // ── At the laboratories.
  if (f.state === "sample_received" || f.state === "lab_testing") {
    const pending = f.orders.filter((o) => !o.reported);
    if (pending.length) {
      const notTaken = pending.filter((o) => o.state === "awaiting_sample");
      const since = later(...f.boxes.map((b) => b.submittedAt), ...pending.map((o) => o.receivedByWingAt)) ?? f.lastActivityAt;
      const offices = [...new Set(pending.map((o) => o.office))].join(", ");
      const pastDue = pending.filter((o) => o.dueOn && o.dueOn < now);
      if (notTaken.length) {
        return make("counter", [...new Set(notTaken.map((o) => o.office))].join(", "), `Box received but the wing has not taken in ${notTaken.length} ${notTaken.length === 1 ? "order" : "orders"}.`, since, { threshold: idleThresholdDays("counter") });
      }
      return make("laboratory", offices, `${f.orders.length - pending.length} of ${f.orders.length} test reports approved; waiting on ${offices}.${pastDue.length ? ` ${pastDue.length} past the wing's own due date.` : ""}`, since, pastDue.length ? { severity: "overdue" } : {});
    }
  }

  // ── At a BSTI desk.
  const desk = (reason: string, since: Date = deskSince, threshold?: number) => {
    if (f.holder && !f.holder.hasDesk) {
      return make("desk", holderName, `${reason} The holder has no organogram desk, so the file cannot be passed on.`, since, {
        severity: "blocked",
        fix: "Seat the holder at /hr/listing/desks.",
      });
    }
    return make("desk", holderName, reason, since, { threshold });
  };

  switch (f.state) {
    case "received_by_director":
    case "in_channel_descending":
      return desk("Received; being passed down to the officer who will review it.");
    case "assigned_to_fdo":
    case "under_review":
      return desk("Desk review of the documents.");
    case "shortfall_responded":
      return desk(
        f.lastShortfallResponse
          ? `Applicant answered round ${f.lastShortfallResponse.roundNo} — response to be checked.`
          : "Applicant answered — response to be checked.",
        f.lastShortfallResponse?.respondedAt ?? deskSince,
      );
    case "review_passed":
      return desk("Review passed — inspection not yet planned.");
    case "inspection_proposed":
      return desk("Inspection plan drafted, not sent for approval.");
    case "inspection_pending_approval":
      return desk("Inspection plan waiting for approval.");
    case "inspection_revision_requested":
      return desk("Inspection plan sent back for revision.");
    case "inspection_approved":
    case "inspection_scheduled":
    case "inspection_in_progress":
    case "inspection_completed": {
      const on = f.plan?.scheduledOn;
      if (on && on < now && !f.report?.submittedAt) {
        // Overdue counts from the visit date, not from the approval: a visit
        // planned a month out is not late during that month.
        return make("desk", holderName, `Inspection was due ${fmt(on)}; report not yet submitted.`, on, {
          threshold: 2,
          ...(f.holder && !f.holder.hasDesk ? { severity: "blocked" as const, fix: "Seat the holder at /hr/listing/desks." } : {}),
        });
      }
      return make("desk", holderName, on ? `Inspection scheduled for ${fmt(on)}.` : "Inspection approved.", deskSince, { severity: "on_track" });
    }
    case "inspection_report_submitted":
      return f.report?.approvedAt
        ? desk("Inspection report approved — sampling letters not yet issued.", f.report.approvedAt)
        : desk("Inspection report and sampling record waiting for approval.", f.report?.submittedAt ?? deskSince);
    case "lab_test_passed":
    case "lab_test_failed":
      return desk(
        `All test reports approved (${f.state === "lab_test_passed" ? "passed" : "failed"}) — licence decision pending.`,
      );
    default:
      return desk(stageInfo(f.state).blurb);
  }
}
