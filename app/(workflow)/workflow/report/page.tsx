import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, OctagonAlert, Clock, CircleCheck, UserRound } from "lucide-react";
import ModuleNavbar from "@/components/layout/ModuleNavbar";
import PageContainer from "@/components/PageContainer";
import { requireInternal } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { hasAnyRole } from "@/lib/roles";
import { workflowNav } from "@/lib/workflow/nav";
import { actorFor } from "@/lib/workflow/inbox";
import { workOrderCountForViewer } from "@/lib/labs/board";
import { labActorFor } from "@/lib/labs/testing";
import {
  reportOffices, reportScope, statusReport, SEVERITY_LABELS, WAITING_LABELS, type ReportRow,
} from "@/lib/cm/status-report";
import { matchesQuery, parseReportQuery, reportQueryString } from "@/lib/cm/status-report-query";
import type { Severity } from "@/lib/cm/status-diagnosis";
import PrintButton from "./_components/PrintButton";

export const dynamic = "force-dynamic";

/**
 * The application status report (D159).
 *
 * An office administrator's view of every file their office has received —
 * when it came in, where it is now, who it is waiting on, and why — and a
 * superadmin's view of the same across BSTI. The board at `/workflow` answers
 * "what is on my desk"; this answers "what is happening to our files", which
 * is a question about the office rather than about one person.
 *
 * **It leads with what needs somebody.** A blocked file has nobody who can move
 * it — a retired holder, a holder with no desk, no office head, no counter
 * clerk — and the row says which screen fixes it. An overdue one has somebody
 * who has not. Everything else is the register underneath.
 *
 * **The file number links only where the reader may open the file.** An office
 * admin who is not its head has no standing on a file (D80), and a link that
 * answers `notFound()` is the dead-link rule broken. They get the status, which
 * is what the report is for, and not the file's contents, which it is not.
 *
 * Filters are a plain GET form so the page, the CSV and the printout are the
 * same report.
 */
export default async function StatusReportPage({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const viewer = await requireInternal("/workflow/report");
  const actor = await actorFor(viewer);
  const scope = reportScope(actor);
  if (!scope) notFound();

  const q = parseReportQuery(searchParams);
  const officeId = scope.pinned ? scope.officeId : q.office;
  const query = { ...q, office: scope.pinned ? null : q.office };

  const navItems = workflowNav({
    counter: hasAnyRole(actor, "one_stop", "superadmin") && actor.officeId !== null,
    workOrders: (await workOrderCountForViewer(labActorFor(actor))) > 0,
    report: true,
  });

  const all = await statusReport({ officeId, from: q.from, to: q.to, includeClosed: q.closed });
  const offices = scope.pinned ? [] : await reportOffices();
  const office = officeId
    ? await prisma.office.findUnique({ where: { id: officeId }, select: { nameEn: true, nameBn: true } })
    : null;

  const rows = all.filter((r) => matchesQuery(r.diagnosis, q));
  const open = rows.filter((r) => r.diagnosis.severity !== "closed");
  const count = (s: Severity) => rows.filter((r) => r.diagnosis.severity === s).length;
  const attention = rows
    .filter((r) => r.diagnosis.severity === "blocked" || r.diagnosis.severity === "overdue")
    .sort(
      (a, b) =>
        (a.diagnosis.severity === "blocked" ? 0 : 1) - (b.diagnosis.severity === "blocked" ? 0 : 1) ||
        b.diagnosis.idleDays - a.diagnosis.idleDays,
    );
  const withApplicant = open.filter((r) => r.diagnosis.waitingOn === "applicant").length;
  const median = (ns: number[]) => {
    if (!ns.length) return null;
    const s = [...ns].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
  };
  const medianBsti = median(open.map((r) => r.bstiDays));

  const byStage = group(open, (r) => r.stage);
  const byWaiting = group(open, (r) => WAITING_LABELS[r.diagnosis.waitingOn]);
  const byHolder = group(
    open.filter((r) => r.holder && r.diagnosis.waitingOn === "desk"),
    (r) => `${r.holder}${r.holderDesignation ? ` — ${r.holderDesignation}` : ""}`,
  );
  const byOffice = officeId ? [] : group(open, (r) => r.office);

  const canOpen = (r: ReportRow) =>
    actor.role === "superadmin" ||
    (hasAnyRole(actor, "office_head") && actor.officeId === r.officeId);

  const now = new Date();
  const title = office ? (office.nameBn ?? office.nameEn) : "All of BSTI";

  return (
    <>
      <div className="print:hidden">
        <ModuleNavbar moduleName="Workflow" moduleSubtitle="BSTI e-Services" navItems={navItems} activeHref="/workflow/report" />
      </div>
      <PageContainer>
        <header className="py-2">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">
            Application status report
          </p>
          <h1 className="mt-2 font-display text-3xl font-medium text-foreground">
            <span className={office ? "font-bn" : ""}>{title}</span>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Generated {fmtDateTime(now)} by {viewer.name}
            {q.from || q.to ? ` · submitted ${q.from ? fmt(q.from) : "…"} – ${q.to ? fmt(q.to) : "today"}` : ""}
            {q.status || q.waiting ? " · filtered" : ""}
          </p>
        </header>

        {/* ── Filters ─────────────────────────────────────────────────── */}
        <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card p-4 print:hidden">
          {!scope.pinned && (
            <Field label="Office">
              <select name="office" defaultValue={q.office ?? ""} className={INPUT}>
                <option value="">All of BSTI</option>
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Submitted from">
            <input type="date" name="from" defaultValue={isoDay(q.from)} className={INPUT} />
          </Field>
          <Field label="to">
            <input type="date" name="to" defaultValue={isoDay(q.to)} className={INPUT} />
          </Field>
          <Field label="Status">
            <select name="status" defaultValue={q.status ?? ""} className={INPUT}>
              <option value="">Any</option>
              <option value="attention">Needs attention</option>
              <option value="blocked">Blocked</option>
              <option value="overdue">Overdue</option>
              <option value="on_track">On track</option>
            </select>
          </Field>
          <Field label="Waiting on">
            <select name="waiting" defaultValue={q.waiting ?? ""} className={INPUT}>
              <option value="">Anyone</option>
              {(["office_head", "desk", "applicant", "counter", "laboratory"] as const).map((w) => (
                <option key={w} value={w}>{WAITING_LABELS[w]}</option>
              ))}
            </select>
          </Field>
          <label className="flex items-center gap-2 pb-2 text-sm text-foreground">
            <input type="checkbox" name="closed" value="1" defaultChecked={q.closed} /> Include closed
          </label>
          <button type="submit" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
            Generate
          </button>
          <div className="ml-auto flex gap-2">
            <a
              href={`/api/workflow/report${reportQueryString(query)}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
            >
              <Download className="size-4" /> CSV
            </a>
            <PrintButton />
          </div>
        </form>

        {/* ── Summary ─────────────────────────────────────────────────── */}
        <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Tile label="Open files" value={open.length} />
          <Tile label="Blocked" value={count("blocked")} tone="blocked" icon={<OctagonAlert className="size-4" />} />
          <Tile label="Overdue" value={count("overdue")} tone="overdue" icon={<Clock className="size-4" />} />
          <Tile label="On track" value={count("on_track")} icon={<CircleCheck className="size-4" />} />
          <Tile label="With the applicant" value={withApplicant} icon={<UserRound className="size-4" />} />
          <Tile label="Median days with BSTI" value={medianBsti ?? "—"} hint="Applicant's time excluded" />
        </section>

        {rows.length === 0 ? (
          <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
            No submitted applications match. Drafts are not counted — a file joins the report when its fee is paid and it is submitted.
          </p>
        ) : (
          <>
            {/* ── Needs attention ─────────────────────────────────────── */}
            <section>
              <h2 className="text-lg font-semibold text-foreground">Needs attention</h2>
              {attention.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">Nothing is blocked or overdue.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {attention.map((r) => (
                    <li
                      key={r.id}
                      className={`break-inside-avoid rounded-xl border p-4 ${
                        r.diagnosis.severity === "blocked"
                          ? "border-destructive/40 bg-destructive/5"
                          : "border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <SeverityBadge s={r.diagnosis.severity} />
                        <FileNo r={r} canOpen={canOpen(r)} />
                        <span className="text-sm text-foreground">{r.organization}</span>
                        <span className="text-sm text-muted-foreground">· {r.product ?? "—"}</span>
                        {!officeId && <span className="text-sm text-muted-foreground">· {r.office}</span>}
                        <span className="ml-auto text-sm tabular-nums text-muted-foreground">
                          {r.diagnosis.idleDays} days · since {fmt(r.diagnosis.since)}
                        </span>
                      </div>
                      <p className="mt-2 text-sm text-foreground">
                        <span className="font-medium">{WAITING_LABELS[r.diagnosis.waitingOn]}: {r.diagnosis.who}.</span>{" "}
                        {r.diagnosis.reason}
                      </p>
                      {r.diagnosis.fix && (
                        <p className="mt-1 text-sm text-muted-foreground">Fix: {r.diagnosis.fix}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* ── Breakdowns ──────────────────────────────────────────── */}
            <section className="grid gap-4 lg:grid-cols-3">
              <Breakdown title="By stage" rows={byStage} />
              <Breakdown title="Waiting on" rows={byWaiting} />
              <Breakdown title="Files at each desk" rows={byHolder} empty="No file is waiting at a desk." />
            </section>

            {byOffice.length > 0 && (
              <section>
                <h2 className="text-lg font-semibold text-foreground">By office</h2>
                <div className="mt-3 overflow-x-auto rounded-2xl border border-border bg-card">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">Office</th>
                        <th className="px-4 py-2 text-right">Open</th>
                        <th className="px-4 py-2 text-right">Blocked</th>
                        <th className="px-4 py-2 text-right">Overdue</th>
                        <th className="px-4 py-2 text-right">With applicant</th>
                        <th className="px-4 py-2 text-right">Median BSTI days</th>
                        <th className="px-4 py-2 text-right">Oldest (days)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {byOffice.map((g) => (
                        <tr key={g.key} className="border-t border-border">
                          <td className="px-4 py-2">{g.key}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{g.rows.length}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{g.blocked || "—"}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{g.overdue || "—"}</td>
                          <td className="px-4 py-2 text-right tabular-nums">
                            {g.rows.filter((r) => r.diagnosis.waitingOn === "applicant").length || "—"}
                          </td>
                          <td className="px-4 py-2 text-right tabular-nums">{median(g.rows.map((r) => r.bstiDays))}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{Math.max(...g.rows.map((r) => r.ageDays))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* ── The register ────────────────────────────────────────── */}
            <section>
              <h2 className="text-lg font-semibold text-foreground">Every file</h2>
              <div className="mt-3 overflow-x-auto rounded-2xl border border-border bg-card">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">File</th>
                      {!officeId && <th className="px-3 py-2">Office</th>}
                      <th className="px-3 py-2">Applicant · product</th>
                      <th className="px-3 py-2">Submitted</th>
                      <th className="px-3 py-2 text-right" title="Total · BSTI · applicant">Days</th>
                      <th className="px-3 py-2">Stage</th>
                      <th className="px-3 py-2">Where it is now</th>
                      <th className="px-3 py-2">Why</th>
                      <th className="px-3 py-2 text-right">Idle</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="break-inside-avoid border-t border-border align-top">
                        <td className="px-3 py-2 whitespace-nowrap"><FileNo r={r} canOpen={canOpen(r)} /></td>
                        {!officeId && <td className="px-3 py-2">{r.office}</td>}
                        <td className="px-3 py-2">
                          <div className="text-foreground">{r.organization}</div>
                          <div className="text-xs text-muted-foreground">
                            {r.product ?? "—"}{r.district ? ` · ${r.district}` : ""}
                          </div>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{r.submittedAt ? fmt(r.submittedAt) : "—"}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                          {r.ageDays}
                          <div className="text-xs text-muted-foreground">{r.bstiDays} · {r.applicantDays}</div>
                        </td>
                        <td className="px-3 py-2">
                          {r.stage}
                          {r.shortfallRounds > 0 && (
                            <div className="text-xs text-muted-foreground">
                              {r.shortfallRounds} correction {r.shortfallRounds === 1 ? "round" : "rounds"}
                            </div>
                          )}
                          {r.orderNo && <div className="text-xs text-muted-foreground">Order {r.orderNo}</div>}
                        </td>
                        <td className="px-3 py-2">
                          <div className="text-foreground">{WAITING_LABELS[r.diagnosis.waitingOn]}</div>
                          <div className="text-xs text-muted-foreground">{r.diagnosis.who}</div>
                          {r.holder && r.diagnosis.waitingOn !== "desk" && (
                            <div className="text-xs text-muted-foreground">Desk: {r.holder}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 max-w-sm">
                          {r.diagnosis.reason}
                          {r.diagnosis.fix && <div className="text-xs text-muted-foreground">Fix: {r.diagnosis.fix}</div>}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{r.diagnosis.idleDays}d</td>
                        <td className="px-3 py-2"><SeverityBadge s={r.diagnosis.severity} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Days: total since submission, then BSTI&apos;s share · the applicant&apos;s share (corrections, factory
                development, testing fee, carrying boxes). Idle: days since the wait began. Overdue thresholds are
                stand-ins until BSTI publishes a service standard — a file is never refused or lapsed on them.
              </p>
            </section>
          </>
        )}
      </PageContainer>
    </>
  );
}

// ─── Pieces ────────────────────────────────────────────────────────────────

const INPUT = "rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground";

function group(rows: ReportRow[], key: (r: ReportRow) => string) {
  const m = new Map<string, ReportRow[]>();
  for (const r of rows) {
    const k = key(r);
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return [...m.entries()]
    .map(([k, rs]) => ({
      key: k,
      rows: rs,
      blocked: rs.filter((r) => r.diagnosis.severity === "blocked").length,
      overdue: rs.filter((r) => r.diagnosis.severity === "overdue").length,
    }))
    .sort((a, b) => b.rows.length - a.rows.length || a.key.localeCompare(b.key));
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

function Tile({
  label, value, tone, icon, hint,
}: {
  label: string;
  value: number | string;
  tone?: "blocked" | "overdue";
  icon?: React.ReactNode;
  hint?: string;
}) {
  const active = typeof value === "number" && value > 0;
  const color =
    tone === "blocked" && active
      ? "text-destructive"
      : tone === "overdue" && active
        ? "text-amber-700 dark:text-amber-400"
        : "text-foreground";
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value}</div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

function Breakdown({
  title, rows, empty = "Nothing to show.",
}: {
  title: string;
  rows: ReturnType<typeof group>;
  empty?: string;
}) {
  return (
    <div className="break-inside-avoid rounded-2xl border border-border bg-card p-4">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-2 divide-y divide-border text-sm">
          {rows.map((g) => (
            <li key={g.key} className="flex items-baseline gap-2 py-1.5">
              <span className="flex-1 text-foreground">{g.key}</span>
              {g.blocked > 0 && <span className="text-xs text-destructive">{g.blocked} blocked</span>}
              {g.overdue > 0 && <span className="text-xs text-amber-700 dark:text-amber-400">{g.overdue} overdue</span>}
              <span className="w-8 text-right font-medium tabular-nums">{g.rows.length}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SeverityBadge({ s }: { s: Severity }) {
  const cls = {
    blocked: "border-destructive/40 text-destructive",
    overdue: "border-amber-400 text-amber-700 dark:text-amber-400",
    on_track: "border-border text-muted-foreground",
    closed: "border-border text-muted-foreground",
  }[s];
  return (
    <span className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${cls}`}>
      {SEVERITY_LABELS[s]}
    </span>
  );
}

function FileNo({ r, canOpen }: { r: ReportRow; canOpen: boolean }) {
  const label = r.applicationNo ?? `#${r.id}`;
  return canOpen ? (
    <Link href={`/workflow/cm/${r.id}`} className="font-mono text-sm font-medium text-primary hover:underline">
      {label}
    </Link>
  ) : (
    <span className="font-mono text-sm font-medium text-foreground">{label}</span>
  );
}

const fmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const fmtDateTime = (d: Date) =>
  d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const isoDay = (d: Date | null) =>
  d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "";
