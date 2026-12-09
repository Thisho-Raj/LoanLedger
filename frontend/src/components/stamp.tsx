import { cn } from "@/lib/utils";
import { Tooltip } from "./ui/misc";

/**
 * The passbook's teller stamp. Bank-verified lines get an inked, slightly skewed stamp;
 * model estimates get a dotted pencil note. Shape and wording carry the meaning, not colour alone.
 */
export function VerificationMark({ verified, className }: { verified: boolean; className?: string }) {
  if (verified) {
    return (
      <Tooltip content="Entered from a bank statement. The lender's own split is used.">
        <span
          tabIndex={0}
          className={cn(
            "inline-flex -rotate-[4deg] items-center rounded-[3px] border-[1.5px] border-double border-stamp px-1.5 py-[1px] text-[10px] font-bold uppercase leading-[14px] tracking-[0.08em] text-stamp outline-offset-2",
            className,
          )}
        >
          Verified
        </span>
      </Tooltip>
    );
  }
  return (
    <Tooltip content="Split estimated by LoanLedger from your loan terms. Enter it from your statement to verify.">
      <span
        tabIndex={0}
        className={cn(
          "inline-flex items-center border-b border-dotted border-ink-3 text-[11px] leading-4 text-ink-3",
          className,
        )}
      >
        Estimated
      </span>
    </Tooltip>
  );
}

/** Perforated "Today" divider between printed history and projected rows. */
export function TodayPerforation({ label = "Today", colSpan }: { label?: string; colSpan: number }) {
  return (
    <tr aria-label={`${label}: rows below are projected`} className="!border-b-0">
      <td colSpan={colSpan} className="px-0 py-0">
        <div className="flex items-center gap-3 py-2.5">
          <div className="perforation h-1 flex-1" />
          <span className="rounded-full border border-rule-2 bg-sheet px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-2">
            {label} · projected below
          </span>
          <div className="perforation h-1 flex-1" />
        </div>
      </td>
    </tr>
  );
}
