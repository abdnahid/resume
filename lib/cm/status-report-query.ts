/**
 * The status report's filter, read from a query string (D159). Prisma-free, so
 * the page and the CSV route parse the same parameters the same way — a
 * download that silently dropped a filter would export a different report from
 * the one on screen.
 */
import type { Diagnosis } from "./status-diagnosis";

export type ReportQuery = {
  office: number | null;
  from: Date | null;
  to: Date | null;
  status: Diagnosis["severity"] | "attention" | null;
  waiting: Diagnosis["waitingOn"] | null;
  closed: boolean;
};

const STATUSES = ["blocked", "overdue", "on_track", "closed", "attention"] as const;
const WAITING = ["office_head", "desk", "applicant", "counter", "laboratory", "closed"] as const;

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

function get(p: Params, k: string): string | null {
  if (p instanceof URLSearchParams) return p.get(k);
  const v = p[k];
  return (Array.isArray(v) ? v[0] : v) ?? null;
}

function day(v: string | null): Date | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function parseReportQuery(p: Params): ReportQuery {
  const office = Number(get(p, "office"));
  const status = get(p, "status");
  const waiting = get(p, "waiting");
  return {
    office: Number.isInteger(office) && office > 0 ? office : null,
    from: day(get(p, "from")),
    to: day(get(p, "to")),
    status: (STATUSES as readonly string[]).includes(status ?? "") ? (status as ReportQuery["status"]) : null,
    waiting: (WAITING as readonly string[]).includes(waiting ?? "") ? (waiting as ReportQuery["waiting"]) : null,
    closed: get(p, "closed") === "1",
  };
}

/** Back to a query string, for the CSV link. */
export function reportQueryString(q: ReportQuery): string {
  const s = new URLSearchParams();
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (q.office) s.set("office", String(q.office));
  if (q.from) s.set("from", iso(q.from));
  if (q.to) s.set("to", iso(q.to));
  if (q.status) s.set("status", q.status);
  if (q.waiting) s.set("waiting", q.waiting);
  if (q.closed) s.set("closed", "1");
  const str = s.toString();
  return str ? `?${str}` : "";
}

/** The status and waiting-on filters, applied after diagnosis. */
export function matchesQuery(d: Diagnosis, q: ReportQuery): boolean {
  if (q.waiting && d.waitingOn !== q.waiting) return false;
  if (q.status === "attention") return d.severity === "blocked" || d.severity === "overdue";
  if (q.status && d.severity !== q.status) return false;
  return true;
}
