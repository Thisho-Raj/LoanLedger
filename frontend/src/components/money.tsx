import { cn } from "@/lib/utils";
import { formatMoney, toNumber, type Money } from "@/lib/format";
import { shares } from "@/lib/aggregate";

/** A money figure in tabular numerals. Paise are dimmed so rupees read first. */
export function Amount({
  value,
  className,
  decimals = 2,
  sign,
  muted,
}: {
  value: Money;
  className?: string;
  decimals?: number;
  sign?: boolean;
  muted?: boolean;
}) {
  const s = formatMoney(value, { decimals, sign });
  const i = decimals > 0 ? s.lastIndexOf(".") : -1;
  return (
    <span className={cn("num whitespace-nowrap", muted && "text-ink-3", className)}>
      {i > 0 ? (
        <>
          {s.slice(0, i)}
          <span className="opacity-55">{s.slice(i)}</span>
        </>
      ) : (
        s
      )}
    </span>
  );
}

/** Principal / interest / fees share of a total, with a text legend (colour is never the only signal). */
export function SplitBar({
  principal,
  interest,
  fees = 0,
  showLegend = true,
  className,
}: {
  principal: Money;
  interest: Money;
  fees?: Money;
  showLegend?: boolean;
  className?: string;
}) {
  const s = shares(principal, interest, fees);
  const total = toNumber(principal) + toNumber(interest) + toNumber(fees);
  return (
    <div className={className}>
      <div className="flex h-2.5 w-full overflow-hidden rounded-[3px] bg-rule" aria-hidden>
        {total > 0 && (
          <>
            <div className="h-full bg-principal" style={{ width: `${s.principal}%` }} />
            <div className="h-full border-l border-sheet bg-interest-fill" style={{ width: `${s.interest}%` }} />
            {s.fees > 0 && <div className="h-full border-l border-sheet bg-ink-3" style={{ width: `${s.fees}%` }} />}
          </>
        )}
      </div>
      {showLegend && (
        <dl className="mt-2.5 grid grid-cols-[auto_1fr_auto] items-baseline gap-x-2 gap-y-1 text-[13px]">
          <LegendRow swatch="bg-principal" label="Principal" value={principal} pct={s.principal} />
          <LegendRow swatch="bg-interest-fill" label="Interest" value={interest} pct={s.interest} />
          {toNumber(fees) > 0 && <LegendRow swatch="bg-ink-3" label="Fees & penalties" value={fees} pct={s.fees} />}
        </dl>
      )}
    </div>
  );
}

function LegendRow({ swatch, label, value, pct }: { swatch: string; label: string; value: Money; pct: number }) {
  return (
    <>
      <dt className="flex items-center gap-2 text-ink-2">
        <span className={cn("size-2 rounded-[2px]", swatch)} aria-hidden />
        {label}
      </dt>
      <dd className="num text-right text-ink-3">{pct.toFixed(0)}%</dd>
      <dd className="text-right font-medium text-ink">
        <Amount value={value} decimals={0} />
      </dd>
    </>
  );
}
