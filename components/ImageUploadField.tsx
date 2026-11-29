"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImageIcon, Loader2, Trash2, Upload } from "lucide-react";
import { acceptAttribute, EXTENSION, STORAGE_RULES } from "@/lib/storage/policy";

/**
 * Upload, replace or remove the signed-in employee's photo or signature (D162).
 *
 * **Saved the moment a file is chosen**, not with the form's Save button — the
 * bytes go to the document store on their own request, and holding a chosen
 * file until Save would lose it to any navigation in between. The note under
 * the box says so.
 *
 * The size and type shown come from the same policy the server enforces, and
 * the size is checked here first only to save a pointless upload; the server
 * checks again, and reads the real type from the bytes.
 */
export default function ImageUploadField({
  kind,
  label,
  src: initialSrc,
}: {
  kind: "photo" | "signature";
  label: string;
  /** The current image's access-checked URL, or null. */
  src: string | null;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [src, setSrc] = useState(initialSrc);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rule = STORAGE_RULES[kind === "photo" ? "employee_photo" : "employee_signature"];
  const purpose = kind === "photo" ? "employee_photo" : "employee_signature";
  const maxMb = Math.round(rule.maxBytes / (1024 * 1024));
  const kinds = rule.accept.map((m) => EXTENSION[m].toUpperCase()).join(", ");

  async function upload(file: File) {
    setError(null);
    if (file.size > rule.maxBytes) {
      setError(`That file is larger than ${maxMb} MB.`);
      return;
    }
    setBusy("upload");
    try {
      const body = new FormData();
      body.set("kind", kind);
      body.set("file", file);
      const res = await fetch("/api/profile/photo", { method: "POST", body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "The upload failed.");
      setSrc(data.src);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The upload failed.");
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    setError(null);
    setBusy("remove");
    try {
      const res = await fetch(`/api/profile/photo?kind=${kind}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not remove it.");
      setSrc(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove it.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <input
        ref={input}
        type="file"
        accept={acceptAttribute(purpose)}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
        }}
      />

      <div className="flex items-center gap-4 rounded-lg border border-border bg-background p-3">
        <div
          className={`flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted ${
            kind === "photo" ? "h-24 w-20" : "h-16 w-32"
          }`}
        >
          {src ? (
            // A plain <img>: the source is an access-checked route that
            // redirects to a short-lived signed URL.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={src}
              alt={label}
              className={`h-full w-full ${kind === "photo" ? "object-cover" : "object-contain p-1"}`}
            />
          ) : (
            <ImageIcon size={20} className="text-muted-foreground" />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => input.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
            >
              {busy === "upload" ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
              {busy === "upload" ? "Uploading…" : src ? "Replace" : `Upload ${kind}`}
            </button>
            {src && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={remove}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-destructive hover:bg-muted disabled:opacity-50 cursor-pointer"
              >
                {busy === "remove" ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                Remove
              </button>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {kinds} · up to {maxMb} MB. Saved as soon as you choose it.
          </p>
        </div>
      </div>

      {error && <p className="mt-1.5 text-xs text-destructive">{error}</p>}
    </div>
  );
}
