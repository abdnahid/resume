import { NextResponse } from "next/server";
import { requireInternal } from "@/lib/auth-guard";
import { actorFor } from "@/lib/workflow/inbox";
import { reportCsv, reportScope, statusReport } from "@/lib/cm/status-report";
import { matchesQuery, parseReportQuery } from "@/lib/cm/status-report-query";

export const dynamic = "force-dynamic";

/**
 * The status report as CSV (D159) — the same filter as the page, parsed by the
 * same function, so the download is the report on screen. An office admin is
 * pinned to their own office whatever `office=` says.
 */
export async function GET(req: Request) {
  const viewer = await requireInternal();
  const actor = await actorFor(viewer);
  const scope = reportScope(actor);
  if (!scope) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const q = parseReportQuery(new URL(req.url).searchParams);
  const officeId = scope.pinned ? scope.officeId : q.office;
  const rows = (await statusReport({ officeId, from: q.from, to: q.to, includeClosed: q.closed }))
    .filter((r) => matchesQuery(r.diagnosis, q));

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(reportCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bsti-application-status-${officeId ? `office-${officeId}` : "all"}-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
