import * as React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Legend,
} from "recharts";
import { formatCompact, formatMoney, formatMonthKey, toNumber } from "@/lib/format";

/** Read palette tokens so Recharts' SVG attributes follow the theme. */
export function useChartColors() {
  const read = React.useCallback(() => {
    const s = getComputedStyle(document.documentElement);
    const v = (n: string) => s.getPropertyValue(n).trim();
    return {
      principal: v("--principal"),
      interest: v("--interest-fill"),
      overdue: v("--overdue"),
      ink: v("--ink"),
      ink2: v("--ink-2"),
      ink3: v("--ink-3"),
      rule: v("--rule"),
      stamp: v("--stamp"),
      projected: v("--projected"),
      sheet: v("--sheet"),
      cloth: v("--cloth"),
    };
  }, []);
  const [c, setC] = React.useState(read);
  React.useEffect(() => {
    const obs = new MutationObserver(() => setC(read()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, [read]);
  return c;
}

const axisProps = (c: ReturnType<typeof useChartColors>) => ({
  stroke: c.rule,
  tick: { fill: c.ink3, fontSize: 11 },
  tickLine: false,
  axisLine: false,
});

function ChartTooltip({
  active,
  payload,
  label,
  labelFormat,
}: {
  active?: boolean;
  payload?: { name: string; value: number; color: string; dataKey: string }[];
  label?: string;
  labelFormat?: (l: string) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-rule bg-sheet px-3 py-2 text-xs shadow-pop">
      <p className="mb-1 font-semibold text-ink">{labelFormat ? labelFormat(String(label)) : label}</p>
      {payload
        .filter((p) => p.value !== null && p.value !== undefined)
        .map((p) => (
          <p key={p.dataKey} className="flex items-center justify-between gap-4 text-ink-2">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-[2px]" style={{ background: p.color }} />
              {p.name}
            </span>
            <span className="num font-medium text-ink">{formatMoney(p.value, { decimals: 0 })}</span>
          </p>
        ))}
    </div>
  );
}

export function ChartFrame({ height = 260, children, label }: { height?: number; children: React.ReactNode; label: string }) {
  return (
    <div role="img" aria-label={label} style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        {children as React.ReactElement}
      </ResponsiveContainer>
    </div>
  );
}

/** Outstanding principal over time: solid printed history, dashed projection after a Today line. */
export function BalanceChart({
  points,
  height = 260,
}: {
  points: { month: string; total: string | number; projected: boolean }[];
  height?: number;
}) {
  const c = useChartColors();
  const data = React.useMemo(() => {
    let lastActual = -1;
    points.forEach((p, i) => {
      if (!p.projected) lastActual = i;
    });
    return points.map((p, i) => ({
      month: p.month,
      actual: !p.projected ? toNumber(p.total) : null,
      projected: p.projected || i === lastActual ? toNumber(p.total) : null,
    }));
  }, [points]);
  const today = data.findLast((d) => d.actual !== null)?.month;
  return (
    <ChartFrame height={height} label="Outstanding principal over time, actual and projected">
      <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={c.rule} strokeDasharray="0" />
        <XAxis dataKey="month" {...axisProps(c)} tickFormatter={formatMonthKey} minTickGap={36} />
        <YAxis {...axisProps(c)} tickFormatter={(v) => formatCompact(v)} width={56} />
        <Tooltip content={<ChartTooltip labelFormat={formatMonthKey} />} cursor={{ stroke: c.rule }} />
        {today && (
          <ReferenceLine
            x={today}
            stroke={c.ink3}
            strokeDasharray="2 3"
            label={{ value: "Today", position: "insideTopRight", fill: c.ink3, fontSize: 11 }}
          />
        )}
        <Area type="stepAfter" dataKey="actual" name="Outstanding" stroke={c.stamp} strokeWidth={2} fill={c.stamp} fillOpacity={0.07} isAnimationActive={false} connectNulls={false} />
        <Line type="linear" dataKey="projected" name="Projected" stroke={c.projected} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
      </ComposedChart>
    </ChartFrame>
  );
}

/** Stacked principal / interest / fees per period. */
export function RepaymentBars({
  rows,
  height = 240,
  labelFormat = formatMonthKey,
}: {
  rows: { period: string; principal: string | number; interest: string | number; fees: string | number }[];
  height?: number;
  labelFormat?: (s: string) => string;
}) {
  const c = useChartColors();
  const data = rows.map((r) => ({
    period: r.period,
    principal: toNumber(r.principal),
    interest: toNumber(r.interest),
    fees: toNumber(r.fees),
  }));
  const hasFees = data.some((d) => d.fees > 0);
  return (
    <ChartFrame height={height} label="Repayments split into principal and interest by period">
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke={c.rule} />
        <XAxis dataKey="period" {...axisProps(c)} tickFormatter={labelFormat} minTickGap={20} />
        <YAxis {...axisProps(c)} tickFormatter={(v) => formatCompact(v)} width={56} />
        <Tooltip content={<ChartTooltip labelFormat={labelFormat} />} cursor={{ fill: c.rule, opacity: 0.4 }} />
        <Legend iconType="square" iconSize={8} wrapperStyle={{ fontSize: 12, color: c.ink2 }} />
        <Bar dataKey="principal" name="Principal" stackId="a" fill={c.principal} isAnimationActive={false} />
        <Bar dataKey="interest" name="Interest" stackId="a" fill={c.interest} isAnimationActive={false} />
        {hasFees && <Bar dataKey="fees" name="Fees" stackId="a" fill={c.ink3} radius={[2, 2, 0, 0]} isAnimationActive={false} />}
      </BarChart>
    </ChartFrame>
  );
}

/** Scheduled vs paid per month. */
export function PlannedActualChart({
  rows,
  height = 240,
}: {
  rows: { period: string; planned: string | number; actual: string | number }[];
  height?: number;
}) {
  const c = useChartColors();
  const data = rows.map((r) => ({ period: r.period, planned: toNumber(r.planned), actual: toNumber(r.actual) }));
  return (
    <ChartFrame height={height} label="Scheduled versus actual repayments by month">
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2} barCategoryGap="24%">
        <CartesianGrid vertical={false} stroke={c.rule} />
        <XAxis dataKey="period" {...axisProps(c)} tickFormatter={formatMonthKey} minTickGap={20} />
        <YAxis {...axisProps(c)} tickFormatter={(v) => formatCompact(v)} width={56} />
        <Tooltip content={<ChartTooltip labelFormat={formatMonthKey} />} cursor={{ fill: c.rule, opacity: 0.4 }} />
        <Legend iconType="square" iconSize={8} wrapperStyle={{ fontSize: 12, color: c.ink2 }} />
        <Bar dataKey="planned" name="Scheduled" fill={c.projected} isAnimationActive={false} />
        <Bar dataKey="actual" name="Paid" fill={c.stamp} isAnimationActive={false} />
      </BarChart>
    </ChartFrame>
  );
}

/** Two balance paths (simulator / calculator). */
export function ComparePaths({
  data,
  height = 260,
  aLabel,
  bLabel,
}: {
  data: { date: string; a: number | null; b: number | null }[];
  height?: number;
  aLabel: string;
  bLabel: string;
}) {
  const c = useChartColors();
  return (
    <ChartFrame height={height} label={`${aLabel} versus ${bLabel} outstanding balance`}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={c.rule} />
        <XAxis dataKey="date" {...axisProps(c)} tickFormatter={(d: string) => formatMonthKey(d.slice(0, 7))} minTickGap={40} />
        <YAxis {...axisProps(c)} tickFormatter={(v) => formatCompact(v)} width={56} />
        <Tooltip content={<ChartTooltip labelFormat={(d) => formatMonthKey(d.slice(0, 7))} />} cursor={{ stroke: c.rule }} />
        <Legend iconType="plainline" wrapperStyle={{ fontSize: 12, color: c.ink2 }} />
        <Area type="monotone" dataKey="a" name={aLabel} stroke={c.projected} strokeDasharray="5 4" strokeWidth={2} fill="none" isAnimationActive={false} />
        <Area type="monotone" dataKey="b" name={bLabel} stroke={c.principal} strokeWidth={2} fill={c.principal} fillOpacity={0.08} isAnimationActive={false} />
      </AreaChart>
    </ChartFrame>
  );
}
