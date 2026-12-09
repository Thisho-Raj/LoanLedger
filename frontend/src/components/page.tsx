import * as React from "react";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  actions,
  back,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  back?: React.ReactNode;
  className?: string;
}) {
  React.useEffect(() => {
    if (typeof title === "string") document.title = `${title} · LoanLedger`;
  }, [title]);
  return (
    <div className={cn("mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3", className)}>
      <div className="min-w-0">
        {back}
        <h1 className="text-[22px] font-semibold leading-tight text-ink sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-ink-3">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Definition list of figures: label left, tabular value right. Avoids KPI-card soup. */
export function FigureList({ items, className }: { items: { label: React.ReactNode; value: React.ReactNode; hint?: React.ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("divide-y divide-rule", className)}>
      {items.map((it, i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-[13px] text-ink-2">
            {it.label}
            {it.hint && <span className="block text-xs text-ink-3">{it.hint}</span>}
          </dt>
          <dd className="text-right text-sm font-medium text-ink">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}
