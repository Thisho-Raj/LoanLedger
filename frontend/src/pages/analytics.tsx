import * as React from "react";
import { BarChart3, X } from "lucide-react";
import { useAnalytics, useLoans } from "@/hooks/queries";
import { formatMoney, toNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page";
import { Amount, SplitBar } from "@/components/money";
import { BalanceChart, PlannedActualChart, RepaymentBars } from "@/components/charts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, Panel, PanelHeader, RepaymentBar, Skeleton } from "@/components/ui/feedback";
import { Segmented } from "@/components/ui/tabs";

export default function Analytics() {
  const loans = useLoans(true);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [period, setPeriod] = React.useState<"monthly" | "yearly" | "financial_year">("monthly");
  const q = useAnalytics({ loan_id: selected.length ? selected : undefined, date_from: from || undefined, date_to: to || undefined });
  const d = q.data;
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const totals = d
    ? {
        principal: toNumber(d.distribution.principal),
        interest: toNumber(d.distribution.interest),
        fees: toNumber(d.distribution.fees),
      }
    : null;
  const paid = totals ? totals.principal + totals.interest + totals.fees : 0;
  const months = d?.monthly.length ?? 0;
  const interestShare = totals && paid > 0 ? (totals.interest / paid) * 100 : 0;

  return (
    <>
      <PageHeader title="Analytics" description="How your repayments split between principal and interest, and how your debt is moving." />

      <Panel className="mb-5 p-3 sm:p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="grid grid-cols-1 min-w-0 flex-1 gap-1.5">
            <span className="text-xs text-ink-3">Loans</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by loan">
              <button
                onClick={() => setSelected([])}
                aria-pressed={selected.length === 0}
                className={cn(
                  "pressable touch-target rounded-full border px-3 py-1 text-[13px]",
                  selected.length === 0 ? "border-stamp bg-stamp-soft font-medium text-stamp" : "border-rule-2 text-ink-2 hover:text-ink",
                )}
              >
                All loans
              </button>
              {loans.data?.map((l) => (
                <button
                  key={l.id}
                  onClick={() => toggle(l.id)}
                  aria-pressed={selected.includes(l.id)}
                  className={cn(
                    "pressable touch-target rounded-full border px-3 py-1 text-[13px]",
                    selected.includes(l.id) ? "border-stamp bg-stamp-soft font-medium text-stamp" : "border-rule-2 text-ink-2 hover:text-ink",
                  )}
                >
                  {l.name}
                </button>
              ))}
            </div>
          </div>
          <label className="grid grid-cols-1 gap-1 text-xs text-ink-3">
            From
            <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="w-40" />
          </label>
          <label className="grid grid-cols-1 gap-1 text-xs text-ink-3">
            To
            <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="w-40" />
          </label>
          {(from || to || selected.length > 0) && (
            <Button variant="ghost" size="sm" onClick={() => { setFrom(""); setTo(""); setSelected([]); }}>
              <X /> Reset
            </Button>
          )}
        </div>
      </Panel>

      {q.isPending ? (
        <div className="grid grid-cols-1 gap-5"><Skeleton className="h-40" /><Skeleton className="h-72" /></div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !d || (d.monthly.length === 0 && d.balance.length === 0) ? (
        <Panel>
          <EmptyState icon={<BarChart3 />} title="Nothing to analyse yet">Record payments against a loan and the trends build here.</EmptyState>
        </Panel>
      ) : (
        <div className="grid grid-cols-1 gap-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <Panel>
              <PanelHeader title="Principal vs interest" description="Everything paid in the selected period" />
              <div className="@container px-4 pb-4 pt-3 sm:px-5">
                <p className="text-[clamp(1.25rem,10.5cqi,30px)] font-semibold leading-none tracking-[-0.02em]"><Amount value={paid} decimals={0} /></p>
                <p className="mt-1.5 text-[13px] text-ink-3">
                  across {months} {months === 1 ? "month" : "months"}
                  {interestShare > 0 && (
                    <>
                      {" "}· <span className="font-medium text-interest">{interestShare.toFixed(0)}% went to interest</span>
                    </>
                  )}
                </p>
                <SplitBar className="mt-5" principal={totals!.principal} interest={totals!.interest} fees={totals!.fees} />
              </div>
            </Panel>
            <Panel>
              <PanelHeader title="Outstanding debt over time" description="Month-end principal; dashed after today" />
              <div className="px-2 pb-4 pt-3 sm:px-3">
                <BalanceChart points={d.balance} />
              </div>
            </Panel>
          </div>

          <Panel>
            <PanelHeader
              title="Repayment trend"
              actions={
                <Segmented
                  label="Trend grouping"
                  value={period}
                  onChange={setPeriod}
                  options={[
                    { value: "monthly", label: "Monthly" },
                    { value: "yearly", label: "Calendar year" },
                    { value: "financial_year", label: "Financial year" },
                  ]}
                />
              }
            />
            <div className="px-2 pb-4 pt-3 sm:px-3">
              {d[period].length === 0 ? (
                <EmptyState title="No payments in this range" />
              ) : (
                <RepaymentBars rows={period === "monthly" ? d.monthly.slice(-36) : d[period]} height={280} labelFormat={period === "monthly" ? undefined : (s) => s} />
              )}
            </div>
          </Panel>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Panel>
              <PanelHeader title="Projected vs actual" description="Scheduled instalments against what was paid each month" />
              <div className="px-2 pb-4 pt-3 sm:px-3">
                {d.actual_vs_planned.length ? <PlannedActualChart rows={d.actual_vs_planned.slice(-24)} /> : <EmptyState title="No instalments due yet" />}
              </div>
            </Panel>
            <Panel>
              <PanelHeader title="Loan by loan" />
              <ul className="mt-3 divide-y divide-rule border-t border-rule">
                {d.loans.map((l) => (
                  <li key={l.id} className="px-4 py-3 sm:px-5">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="truncate font-medium">{l.name}</span>
                      <span className="num text-xs text-ink-3">{toNumber(l.progress_percent).toFixed(0)}% repaid</span>
                    </div>
                    <RepaymentBar className="mt-2" percent={toNumber(l.progress_percent)} label={`${l.name} principal repaid`} />
                    <p className="mt-1.5 flex justify-between text-xs text-ink-3">
                      <span>Interest paid <span className="num text-interest">{formatMoney(l.interest_paid, { decimals: 0 })}</span></span>
                      <span>Left <span className="num text-ink">{formatMoney(l.outstanding_principal, { decimals: 0 })}</span></span>
                    </p>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}
