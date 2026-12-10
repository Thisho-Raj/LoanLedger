import * as React from "react";
import { Link } from "react-router";
import { AlertTriangle, ArrowRight, CalendarClock, FileInput, Plus, Wallet } from "lucide-react";
import { useDashboard } from "@/hooks/queries";
import { formatDate, formatMoney, formatRate, relativeDue, toNumber } from "@/lib/format";
import { CATEGORY_LABELS } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { PageHeader, FigureList } from "@/components/page";
import { Amount, SplitBar } from "@/components/money";
import { BalanceChart, PlannedActualChart, RepaymentBars } from "@/components/charts";
import { EmptyState, ErrorState, Panel, PanelHeader, RepaymentBar, Skeleton } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/tabs";
import { LoanStatusBadge } from "@/components/status";
import { useRecordPayment } from "@/components/record-payment";
import type { Dashboard as D, PeriodRow } from "@/lib/types";

function OutstandingPlate({ d }: { d: D }) {
  const t = d.totals;
  const progress = toNumber(d.progress_percent);
  return (
    <section aria-labelledby="outstanding-h" className="cloth @container flex flex-col rounded-lg p-5 text-cloth-ink shadow-sheet sm:p-6">
      <h2 id="outstanding-h" className="text-[13px] font-medium text-cloth-ink-2">
        Total outstanding principal
      </h2>
      <p className="mt-1.5 text-[clamp(1.25rem,10.5cqi,40px)] font-semibold leading-none tracking-[-0.02em]">
        <Amount value={t.outstanding_principal} decimals={0} />
      </p>
      <p className="mt-2 text-[13px] text-cloth-ink-2">
        across {d.active_count} active {d.active_count === 1 ? "loan" : "loans"}
        {toNumber(t.accrued_interest) > 0 && (
          <>
            {" "}· plus <span className="num text-cloth-ink">{formatMoney(t.accrued_interest, { decimals: 0 })}</span> interest accrued
          </>
        )}
      </p>

      <div className="my-6">
        <div className="mb-2 flex items-baseline justify-between text-[13px]">
          <span className="text-cloth-ink-2">Principal repaid</span>
          <span className="num font-semibold">{progress.toFixed(1)}%</span>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-white/[0.12]"
          role="progressbar"
          aria-valuenow={Math.round(progress)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Overall principal repaid"
        >
          <div className="h-full rounded-full bg-[#7fcf9b]" style={{ width: `${Math.min(100, progress)}%` }} />
        </div>
      </div>

      <dl className="mt-auto grid grid-cols-2 gap-4 border-t border-white/[0.1] pt-4 text-[13px] max-lg:mt-6">
        <div>
          <dt className="text-cloth-ink-2">Debt-free by</dt>
          <dd className="mt-0.5 text-base font-semibold">
            {d.debt_free_date ? formatDate(d.debt_free_date, "month") : d.active_count === 0 ? "Debt-free" : "Not on track"}
          </dd>
        </div>
        <div>
          <dt className="text-cloth-ink-2">Monthly commitment</dt>
          <dd className="mt-0.5 text-base font-semibold">
            <Amount value={d.monthly_commitment} decimals={0} />
          </dd>
        </div>
      </dl>
    </section>
  );
}

function Totals({ d }: { d: D }) {
  const t = d.totals;
  return (
    <Panel className="flex flex-col">
      <PanelHeader title="Repaid so far" description="Lifetime, across every loan" />
      <div className="px-4 pb-2 pt-3 sm:px-5">
        <SplitBar principal={t.principal_repaid} interest={t.interest_paid} fees={t.fees_paid} />
      </div>
      <FigureList
        className="mt-auto px-4 sm:px-5"
        items={[
          { label: "Total repaid", value: <Amount value={t.total_paid} decimals={0} /> },
          { label: "Originally borrowed", value: <Amount value={t.disbursed_total} decimals={0} /> },
          {
            label: "Interest still to pay",
            hint: "Estimated from today's terms",
            value: <Amount value={t.remaining_interest_estimate} decimals={0} className="text-interest" />,
          },
          {
            label: "Loans",
            value: (
              <span className="num">
                {d.active_count} active · {d.closed_count} closed
              </span>
            ),
          },
        ]}
      />
    </Panel>
  );
}

function Upcoming({ d }: { d: D }) {
  const record = useRecordPayment();
  const items = d.upcoming;
  return (
    <Panel className="flex flex-col">
      <PanelHeader title="Due and overdue" description="Next 45 days" />
      {items.length === 0 ? (
        <EmptyState icon={<CalendarClock />} title="Nothing due soon">
          No instalments fall due in the next 45 days.
        </EmptyState>
      ) : (
        <ul className="mt-2 divide-y divide-rule px-4 pb-2 sm:px-5">
          {items.slice(0, 7).map((u, i) => {
            const overdue = u.status === "overdue";
            return (
              <li key={`${u.loan_id}-${u.date}-${i}`} className="flex items-center gap-3 py-3">
                <div
                  className={cn(
                    "flex w-11 shrink-0 flex-col items-center rounded-md border py-1 leading-none",
                    overdue ? "border-overdue/40 bg-overdue-soft text-overdue" : "border-rule bg-sheet-2 text-ink",
                  )}
                  aria-hidden
                >
                  <span className="text-[10px] font-semibold uppercase">{formatDate(u.date, "month").split(" ")[0]}</span>
                  <span className="num text-base font-semibold">{u.date.slice(8, 10)}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <Link to={`/loans/${u.loan_id}`} className="touch-target block truncate text-sm font-medium text-ink hover:underline">
                    {u.loan_name}
                  </Link>
                  <p className={cn("flex items-center gap-1 text-xs", overdue ? "font-medium text-overdue" : "text-ink-3")}>
                    {overdue && <AlertTriangle className="size-3" aria-hidden />}
                    {overdue ? `Overdue · ${relativeDue(u.date)}` : relativeDue(u.date)}
                  </p>
                </div>
                <div className="text-right">
                  <Amount value={u.amount} className={cn("text-sm font-semibold", overdue && "text-overdue")} />
                  <button
                    onClick={() => record.open({ loanId: u.loan_id, amount: u.amount, type: overdue ? "late_payment" : "emi" })}
                    className="touch-target block w-full text-right text-xs font-medium text-stamp hover:underline"
                  >
                    Record payment
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function LoanRows({ d }: { d: D }) {
  return (
    <Panel>
      <PanelHeader
        title="Your loans"
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link to="/loans">
              All loans <ArrowRight />
            </Link>
          </Button>
        }
      />
      <div className="mt-2 overflow-x-auto">
        <table className="passbook w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-y border-rule bg-sheet-2/70 text-left text-xs text-ink-3">
              <th className="px-4 py-2 font-medium sm:px-5">Loan</th>
              <th className="px-3 py-2 text-right font-medium">Outstanding</th>
              <th className="px-3 py-2 font-medium">Repaid</th>
              <th className="px-3 py-2 text-right font-medium">Rate</th>
              <th className="px-3 py-2 font-medium">Next payment</th>
              <th className="px-4 py-2 text-right font-medium sm:px-5">Closes</th>
            </tr>
          </thead>
          <tbody>
            {d.loans.map((l) => (
              <tr key={l.id} className="group transition-colors hover:bg-sheet-2/60">
                <td className="px-4 py-3 sm:px-5">
                  <Link to={`/loans/${l.id}`} className="font-medium text-ink group-hover:underline">
                    {l.name}
                  </Link>
                  <p className="text-xs text-ink-3">
                    {l.lender_name || CATEGORY_LABELS[l.category]} · {CATEGORY_LABELS[l.category]}
                  </p>
                </td>
                <td className="px-3 py-3 text-right font-medium">
                  <Amount value={l.outstanding_principal} decimals={0} />
                </td>
                <td className="w-40 px-3 py-3">
                  <div className="flex items-center gap-2">
                    <RepaymentBar percent={toNumber(l.progress_percent)} label={`${l.name} principal repaid`} />
                    <span className="num w-11 shrink-0 text-right text-xs text-ink-2">{toNumber(l.progress_percent).toFixed(0)}%</span>
                  </div>
                </td>
                <td className="num px-3 py-3 text-right text-ink-2">{formatRate(l.current_rate)}</td>
                <td className="px-3 py-3">
                  {l.status === "closed" ? (
                    <LoanStatusBadge status="closed" />
                  ) : l.overdue_count > 0 ? (
                    <span className="flex items-center gap-1 text-[13px] font-medium text-overdue">
                      <AlertTriangle className="size-3.5" aria-hidden /> {l.overdue_count} overdue
                    </span>
                  ) : l.next_payment_date ? (
                    <span className="text-[13px] text-ink-2">
                      <Amount value={l.next_payment_amount} decimals={0} /> · {formatDate(l.next_payment_date)}
                    </span>
                  ) : (
                    <span className="text-[13px] text-ink-3">—</span>
                  )}
                </td>
                <td className="num px-4 py-3 text-right text-[13px] text-ink-2 sm:px-5">
                  {l.estimated_closure_date ? formatDate(l.estimated_closure_date, "month") : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Trends({ d }: { d: D }) {
  const [view, setView] = React.useState<"monthly" | "yearly">("monthly");
  const monthly = d.series.monthly.slice(-24);
  const yearly: PeriodRow[] = d.series.financial_year;
  return (
    <Panel>
      <PanelHeader
        title="Repayment trend"
        description={view === "monthly" ? "Last 24 months, principal and interest" : "By Indian financial year (April–March)"}
        actions={
          <Segmented
            label="Trend period"
            value={view}
            onChange={setView}
            options={[
              { value: "monthly", label: "Monthly" },
              { value: "yearly", label: "Yearly" },
            ]}
          />
        }
      />
      <div className="px-2 pb-4 pt-3 sm:px-3">
        {monthly.length === 0 ? (
          <EmptyState title="No repayments yet">Recorded payments build this chart month by month.</EmptyState>
        ) : (
          <RepaymentBars rows={view === "monthly" ? monthly : yearly} labelFormat={view === "yearly" ? (s) => s : undefined} />
        )}
      </div>
    </Panel>
  );
}

function Onboarding() {
  return (
    <>
      <PageHeader title="Dashboard" />
      <Panel>
        <EmptyState icon={<Wallet />} title="Start your ledger with a loan" className="py-16">
          Add a loan with its terms and disbursements, or bring in an existing one from its current outstanding balance if
          you don't have the full history.
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button asChild>
              <Link to="/loans/new">
                <Plus /> Add a loan
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link to="/loans/new?import=1">
                <FileInput /> Import an existing loan
              </Link>
            </Button>
          </div>
        </EmptyState>
      </Panel>
    </>
  );
}

export default function Dashboard() {
  const q = useDashboard();
  if (q.isPending)
    return (
      <div className="grid grid-cols-1 gap-5" aria-busy="true" aria-label="Loading dashboard">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <Skeleton className="h-[264px]" />
          <Skeleton className="h-[264px]" />
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  if (d.loans.length === 0) return <Onboarding />;

  const overdue = d.upcoming.filter((u) => u.status === "overdue");
  return (
    <>
      <PageHeader
        title="Dashboard"
        description={`As of ${formatDate(new Date(), "long")}`}
        actions={
          <Button asChild variant="secondary">
            <Link to="/loans/new">
              <Plus /> Add loan
            </Link>
          </Button>
        }
      />

      {overdue.length > 0 && (
        <div role="alert" className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-overdue/35 bg-overdue-soft px-4 py-3 text-sm">
          <AlertTriangle className="size-4 text-overdue" aria-hidden />
          <span className="font-medium text-overdue">
            {overdue.length} overdue {overdue.length === 1 ? "instalment" : "instalments"}
          </span>
          <span className="text-ink-2">
            <Amount value={d.totals.overdue_amount} decimals={0} /> unpaid. Record the payment once it's made, or check the dates.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <OutstandingPlate d={d} />
        <Totals d={d} />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <Upcoming d={d} />
        <Panel>
          <PanelHeader title="Outstanding balance" description="Printed history, then the projection from today" />
          <div className="px-2 pb-4 pt-3 sm:px-3">
            <BalanceChart points={d.series.balance} />
          </div>
        </Panel>
      </div>

      <div className="mt-5">
        <LoanRows d={d} />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Trends d={d} />
        <Panel>
          <PanelHeader title="Scheduled vs paid" description="Each month's planned instalments against what you paid" />
          <div className="px-2 pb-4 pt-3 sm:px-3">
            {d.series.actual_vs_planned.length === 0 ? (
              <EmptyState title="No schedule yet">Instalments appear here once repayments begin.</EmptyState>
            ) : (
              <PlannedActualChart rows={d.series.actual_vs_planned.slice(-18)} />
            )}
          </div>
        </Panel>
      </div>
    </>
  );
}

