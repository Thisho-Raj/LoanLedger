import * as React from "react";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "principal" | "interest" | "overdue" | "stamp" | "outline";

const tones: Record<Tone, string> = {
  neutral: "bg-sheet-2 text-ink-2 border-rule",
  principal: "bg-principal-soft text-principal border-transparent",
  interest: "bg-interest-soft text-interest border-transparent",
  overdue: "bg-overdue-soft text-overdue border-transparent",
  stamp: "bg-stamp-soft text-stamp border-transparent",
  outline: "bg-transparent text-ink-2 border-rule-2",
};

export function Badge({ tone = "neutral", className, ...props }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-[4px] border px-1.5 py-0.5 text-[11px] font-semibold leading-none tracking-[0.01em] [&_svg]:size-3",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "rounded-md bg-[linear-gradient(90deg,var(--sheet-2)_0%,var(--rule)_50%,var(--sheet-2)_100%)] bg-[length:200%_100%] animate-[shimmer_1.4s_linear_infinite]",
        className,
      )}
    />
  );
}

/** Principal (green) vs remaining progress, with the percentage as text. */
export function RepaymentBar({ percent, className, label }: { percent: number; className?: string; label?: string }) {
  const p = Math.max(0, Math.min(100, percent));
  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(p)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label ?? "Principal repaid"}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-rule", className)}
    >
      <div className="h-full rounded-full bg-principal transition-[width] duration-500 ease-[var(--ease-out)]" style={{ width: `${p}%` }} />
    </div>
  );
}

export function Panel({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section className={cn("rounded-lg border border-rule bg-sheet", className)} {...props} />;
}

export function PanelHeader({
  title,
  description,
  actions,
  className,
  as: H = "h2",
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  as?: "h2" | "h3";
}) {
  return (
    <header className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-4 sm:px-5", className)}>
      <div className="min-w-0">
        <H className="text-[15px] font-semibold text-ink">{title}</H>
        {description && <p className="mt-0.5 text-[13px] text-ink-3">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-12 text-center", className)}>
      {icon && <div className="mb-3 text-ink-3 [&_svg]:size-6">{icon}</div>}
      <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
      {children && <div className="mt-1.5 max-w-sm text-sm leading-relaxed text-ink-3">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div role="alert" className="rounded-lg border border-overdue/30 bg-overdue-soft px-4 py-3 text-sm text-overdue">
      <p className="font-medium">Couldn't load this.</p>
      <p className="mt-0.5 opacity-90">{msg}</p>
      {onRetry && (
        <button onClick={onRetry} className="mt-2 font-medium underline underline-offset-2">
          Try again
        </button>
      )}
    </div>
  );
}
