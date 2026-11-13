"use client";

import { Printer } from "lucide-react";

/** The report prints from the screen itself — the toolbar is `print:hidden`. */
export default function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
    >
      <Printer className="size-4" /> Print
    </button>
  );
}
