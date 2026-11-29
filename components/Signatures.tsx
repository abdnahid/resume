/**
 * The resume's two signature lines. The employee's carries their uploaded
 * signature above the rule where there is one (D162); the authorised officer's
 * is always signed by hand on the printed copy.
 */
export default function Signatures({ employeeSignatureSrc }: { employeeSignatureSrc?: string | null }) {
  return (
    <div className="mt-10 grid grid-cols-2 gap-16 pt-8">
      <SigBlock label="Signature of Employee" src={employeeSignatureSrc ?? null} />
      <SigBlock label="Signature & Seal of Authorized Officer" src={null} />
    </div>
  );
}

function SigBlock({ label, src }: { label: string; src: string | null }) {
  return (
    <div className="relative border-t border-ink pt-1.5 font-mono text-[8pt] uppercase tracking-tracked-sm text-ink-2">
      {src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="Signature" className="absolute bottom-full left-0 mb-1 max-h-12 max-w-[60%] object-contain" />
      )}
      {label}
      <div className="mt-1 font-body text-[8.5pt] normal-case tracking-normal text-ink-3">
        Date: _______________
      </div>
    </div>
  );
}
