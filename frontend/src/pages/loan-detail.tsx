import * as React from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Download,
  Pencil,
  Percent,
  Plus,
  Receipt,
  Trash2,
  Undo2,
} from "lucide-react";
import { api, download } from "@/lib/api";
import { aggregateByYear } from "@/lib/aggregate";
import { formatDate, formatMoney, formatRate, todayISO, toNumber, titleCase } from "@/lib/format";
import {
  CATEGORY_LABELS,
  CHARGE_KINDS,
  FREQ_LABELS,
  METHOD_LABELS,
  REPAY_METHOD_LABELS,
  TXN_LABELS,
  WARNING_TEXT,
} from "@/lib/labels";
import type { Charge, Disbursement, LoanDetail, RateChange, ScheduleRow, Schedule, TxnType } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useLedgerMutation, useLoan, useLoanChildren, useSchedule, useTransactions } from "@/hooks/queries";
import { PageHeader, FigureList } from "@/components/page";
import { Amount, SplitBar } from "@/components/money";
import { BalanceChart } from "@/components/charts";
import { VerificationMark, TodayPerforation } from "@/components/stamp";
import { DueBadge, LoanStatusBadge } from "@/components/status";
import { TransactionActions } from "@/components/txn-actions";
import { SimulatorPanel } from "@/components/simulator-panel";
import { useRecordPayment } from "@/components/record-payment";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState, ErrorState, Panel, PanelHeader, RepaymentBar, Skeleton, Badge } from "@/components/ui/feedback";
import { Input, MoneyInput, Select, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/misc";
import { Segmented, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/* ----------------------------------------------------------------- overview */

function Overview({ loan, schedule }: { loan: LoanDetail; schedule: Schedule | undefined }) {
  const m = loan.metrics;
  const record = useRecordPayment();
  const closed = loan.status === "closed";
  const balancePoints = React.useMemo(() => {
    if (!schedule) return [];
    const byMonth = new Map<string, { month: string; total: number; projected: boolean }>();
    for (const r of schedule.history) byMonth.set(r.date.slice(0, 7), { month: r.date.slice(0, 7), total: toNumber(r.closing_principal), projected: false });
    for (const r of schedule.projected)
      if (!byMonth.has(r.date.slice(0, 7)) || byMonth.get(r.date.slice(0, 7))!.projected)
        byMonth.set(r.date.slice(0, 7), { month: r.date.slice(0, 7), total: toNumber(r.closing_principal), projected: true });
    return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
  }, [schedule]);
  const overdue = schedule?.due.filter((d) => d.status === "overdue" || d.status === "partial") ?? [];

  return (
    <div className="grid grid-cols-1 gap-5">
      {overdue.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-overdue/35 bg-overdue-soft px-4 py-3 text-sm">
          <AlertTriangle className="size-4 text-overdue" aria-hidden />
          <span className="flex-1 text-ink">
            <span className="font-medium text-overdue">
              {overdue.length} {overdue.length === 1 ? "instalment is" : "instalments are"} overdue
            </span>{" "}
            · <Amount value={m.overdue_amount} /> unpaid, earliest due {formatDate(overdue[0].due_date)}.
          </span>
          <Button size="sm" variant="secondary" onClick={() => record.open({ loanId: loan.id, type: "late_payment", amount: overdue[0].scheduled })}>
            Record late payment
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <section aria-labelledby="out-h" className="cloth @container flex flex-col rounded-lg p-5 text-cloth-ink sm:p-6">
          <h2 id="out-h" className="text-[13px] font-medium text-cloth-ink-2">
            Outstanding principal
          </h2>
          <p className="mt-1.5 text-[clamp(1.25rem,10.5cqi,36px)] font-semibold leading-none tracking-[-0.02em]">
            <Amount value={m.outstanding_principal} />
          </p>
          <p className="mt-2 text-[13px] text-cloth-ink-2">
            {toNumber(m.accrued_interest) > 0 ? (
              <>
                + <span className="num text-cloth-ink">{formatMoney(m.accrued_interest)}</span> interest accrued since the last payment
              </>
            ) : closed ? (
              `Closed on ${formatDate(loan.closed_on, "long")}`
            ) : (
              "No interest accrued yet"
            )}
            {toNumber(m.fees_due) > 0 && (
              <>
                {" "}
                · <span className="num text-cloth-ink">{formatMoney(m.fees_due)}</span> fees due
              </>
            )}
          </p>
          <div className="my-6">
            <div className="mb-2 flex justify-between text-[13px]">
              <span className="text-cloth-ink-2">Principal repaid</span>
              <span className="num font-semibold">{toNumber(m.progress_percent).toFixed(1)}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/[0.12]" role="progressbar" aria-valuenow={Math.round(toNumber(m.progress_percent))} aria-valuemin={0} aria-valuemax={100} aria-label="Principal repaid">
              <div className="h-full rounded-full bg-[#7fcf9b]" style={{ width: `${Math.min(100, toNumber(m.progress_percent))}%` }} />
            </div>
          </div>
          <dl className="mt-auto grid grid-cols-2 gap-4 border-t border-white/[0.1] pt-4 text-[13px] max-lg:mt-6 sm:grid-cols-3">
            <div>
              <dt className="text-cloth-ink-2">Next payment</dt>
              <dd className="mt-0.5 font-semibold">
                {m.next_payment_date ? (
                  <>
                    <Amount value={m.next_payment_amount} decimals={0} />
                    <span className="block text-xs font-normal text-cloth-ink-2">{formatDate(m.next_payment_date)}</span>
                  </>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt className="text-cloth-ink-2">{closed ? "Closed" : "Estimated closure"}</dt>
              <dd className="mt-0.5 font-semibold">{formatDate(m.estimated_closure_date, "month")}</dd>
            </div>
            <div>
              <dt className="text-cloth-ink-2">Current rate</dt>
              <dd className="mt-0.5 font-semibold">
                {formatRate(m.current_rate)} <span className="text-xs font-normal text-cloth-ink-2">{loan.config.rate_type}</span>
              </dd>
            </div>
          </dl>
        </section>

        <Panel>
          <PanelHeader title="Paid so far" />
          <div className="px-4 pt-3 sm:px-5">
            <SplitBar principal={m.principal_repaid} interest={m.interest_paid} fees={m.fees_paid} />
          </div>
          <FigureList
            className="px-4 sm:px-5"
            items={[
              { label: "Original loan amount", value: <Amount value={m.original_amount} /> },
              { label: "Scheduled EMI", hint: m.scheduled_emi_source === "configured" ? "As set by your lender" : "Calculated from the terms", value: <Amount value={m.scheduled_emi} /> },
              { label: "Your average monthly repayment", value: <Amount value={m.avg_monthly_repayment} /> },
              { label: "Remaining interest (estimate)", value: <Amount value={m.remaining_interest_estimate} className="text-interest" /> },
              ...(toNumber(m.interest_capitalized) > 0 ? [{ label: "Interest added to principal", value: <Amount value={m.interest_capitalized} /> }] : []),
            ]}
          />
        </Panel>
      </div>

      {m.warnings.length > 0 && (
        <div className="grid grid-cols-1 gap-2">
          {m.warnings.map((w) => (
            <p key={w} className="flex items-center gap-2 rounded-lg border border-interest/40 bg-interest-soft px-4 py-3 text-sm">
              <AlertTriangle className="size-4 shrink-0 text-interest" aria-hidden /> {WARNING_TEXT[w] ?? w}
            </p>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel>
          <PanelHeader title="Balance path" description="Recorded history, then the projection from today" />
          <div className="px-2 pb-4 pt-3 sm:px-3">{schedule ? <BalanceChart points={balancePoints} /> : <Skeleton className="h-[260px]" />}</div>
        </Panel>
        <Panel>
          <PanelHeader title="Recent instalments" />
          {!schedule ? (
            <Skeleton className="m-5 h-40" />
          ) : schedule.due.length === 0 ? (
            <EmptyState title="No instalments due yet">Repayments start {formatDate(loan.config.repayment_start_date, "long")}.</EmptyState>
          ) : (
            <ul className="mt-2 divide-y divide-rule px-4 pb-2 sm:px-5">
              {schedule.due
                .filter((d) => d.due_date <= todayISO() || d.status !== "upcoming")
                .slice(-6)
                .reverse()
                .map((d) => (
                  <li key={d.index} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="text-ink-2">
                      <span className="num text-ink-3">#{d.index}</span> · {formatDate(d.due_date)}
                    </span>
                    <span className="flex items-center gap-3">
                      <Amount value={d.scheduled} decimals={0} className="text-ink-2" />
                      <DueBadge status={d.status} />
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- repayments */

function Repayments({ loan }: { loan: LoanDetail }) {
  const [showReversed, setShowReversed] = React.useState(false);
  const q = useTransactions({ loan_id: loan.id, status: showReversed ? "all" : "active", page_size: 200, sort: "date", order: "desc" });
  const record = useRecordPayment();
  const items = q.data?.items ?? [];
  return (
    <Panel>
      <PanelHeader
        title="Repayment history"
        description={`${loan.metrics.verified_transactions} verified from statements · ${loan.metrics.estimated_transactions} estimated`}
        actions={
          <>
            <label className="flex items-center gap-2 text-[13px] text-ink-2">
              <Checkbox checked={showReversed} onCheckedChange={(c) => setShowReversed(!!c)} /> Show reversed
            </label>
            <Button size="sm" onClick={() => record.open({ loanId: loan.id })} disabled={loan.status === "closed"}>
              <Plus /> Record payment
            </Button>
          </>
        }
      />
      {q.isPending ? (
        <Skeleton className="m-5 h-48" />
      ) : items.length === 0 ? (
        <EmptyState icon={<Receipt />} title="No payments recorded">
          Record each EMI as it's debited. Enter the bank's split from your statement to mark it verified.
        </EmptyState>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="passbook w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-y border-rule bg-sheet-2/70 text-left text-xs text-ink-3">
                <th className="px-4 py-2 font-medium sm:px-5">Date</th>
                <th className="px-3 py-2 font-medium">Entry</th>
                <th className="px-3 py-2 text-right font-medium">Paid</th>
                <th className="px-3 py-2 text-right font-medium">Principal</th>
                <th className="px-3 py-2 text-right font-medium">Interest</th>
                <th className="px-3 py-2 text-right font-medium">Balance after</th>
                <th className="px-3 py-2 font-medium">Source</th>
                <th className="w-12 px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {items.map((t) => {
                const reversed = t.status === "reversed";
                return (
                  <tr key={t.id} className={cn("align-top", reversed && "text-ink-3")}>
                    <td className="num whitespace-nowrap px-4 py-3 sm:px-5">{formatDate(t.txn_date)}</td>
                    <td className="px-3 py-3">
                      <span className={cn(reversed && "line-through")}>{TXN_LABELS[t.txn_type]}</span>
                      {t.reference && <span className="block text-xs text-ink-3">{t.reference}</span>}
                      {reversed && <span className="block text-xs text-overdue">Reversed: {t.reversal_reason}</span>}
                      {!reversed &&
                        t.warnings.map((w) => (
                          <span key={w} className="mt-0.5 flex items-center gap-1 text-xs text-interest">
                            <AlertTriangle className="size-3" aria-hidden /> {WARNING_TEXT[w] ?? w}
                          </span>
                        ))}
                    </td>
                    <td className={cn("px-3 py-3 text-right font-medium", reversed && "line-through")}>
                      <Amount value={t.amount} />
                    </td>
                    <td className="px-3 py-3 text-right text-principal">{reversed ? "—" : <Amount value={t.principal_component} />}</td>
                    <td className="px-3 py-3 text-right text-interest">{reversed ? "—" : <Amount value={t.interest_component} />}</td>
                    <td className="px-3 py-3 text-right">
                      {t.principal_after === null ? "—" : <Amount value={t.principal_after} />}
                      {toNumber(t.reconciliation_adjustment) !== 0 && (
                        <span className="block text-xs text-ink-3">aligned to statement ({formatMoney(t.reconciliation_adjustment, { sign: true })})</span>
                      )}
                    </td>
                    <td className="px-3 py-3">{!reversed && <VerificationMark verified={t.verification === "verified"} />}</td>
                    <td className="px-3 py-2 text-right">
                      <TransactionActions txn={t} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/* ----------------------------------------------------------------- schedule (passbook) */

const COLS = 8;

function ScheduleTab({ loan, schedule }: { loan: LoanDetail; schedule: Schedule | undefined }) {
  const [view, setView] = React.useState<"passbook" | "plan">("passbook");
  const [period, setPeriod] = React.useState<"monthly" | "yearly">("monthly");
  if (!schedule) return <Skeleton className="h-96" />;

  const history = schedule.history.filter((r) => r.kind !== "opening" || toNumber(r.closing_principal) > 0);
  const projected = schedule.projected;
  const planRows = schedule.plan.rows.filter((r) => r.kind === "instalment" || r.kind === "moratorium_interest");
  const dueByDate = new Map(schedule.due.map((d) => [d.due_date, d]));

  const exportCsv = () => download(`/reports/payment_history?format=csv&loan_id=${loan.id}`, "payments.csv");

  return (
    <Panel>
      <PanelHeader
        title="Amortisation schedule"
        description={
          view === "passbook"
            ? "Recorded entries print above the line; the projection from today continues below it."
            : "The original instalment plan with each instalment's payment status."
        }
        actions={
          <>
            <Segmented
              label="Schedule view"
              value={view}
              onChange={setView}
              options={[
                { value: "passbook", label: "Passbook" },
                { value: "plan", label: "Instalments" },
              ]}
            />
            <Segmented
              label="Grouping"
              value={period}
              onChange={setPeriod}
              options={[
                { value: "monthly", label: "Monthly" },
                { value: "yearly", label: "Yearly" },
              ]}
            />
            <Button variant="ghost" size="sm" onClick={exportCsv}>
              <Download /> Payments CSV
            </Button>
          </>
        }
      />

      <dl className="mx-4 mt-4 grid grid-cols-2 gap-x-6 gap-y-2 rounded-md bg-sheet-2/70 px-4 py-3 text-[13px] sm:mx-5 md:grid-cols-4">
        <div>
          <dt className="text-ink-3">Projected EMI</dt>
          <dd className="font-medium text-ink">
            <Amount value={schedule.projection.emi} />
          </dd>
        </div>
        <div>
          <dt className="text-ink-3">Projected closure</dt>
          <dd className="font-medium text-ink">{formatDate(schedule.projection.closure_date, "month")}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Interest still to pay</dt>
          <dd className="font-medium text-interest">
            <Amount value={schedule.projection.total_interest} />
          </dd>
        </div>
        <div>
          <dt className="text-ink-3">Original plan closure</dt>
          <dd className="font-medium text-ink">{formatDate(schedule.plan.closure_date, "month")}</dd>
        </div>
      </dl>

      <div className="mt-4 max-h-[70vh] overflow-auto">
        {view === "passbook" ? (
          period === "monthly" ? (
            <PassbookTable history={history} projected={projected} />
          ) : (
            <YearlyTable history={history} projected={projected} />
          )
        ) : period === "monthly" ? (
          <table className="passbook w-full min-w-[760px] text-sm">
            <thead className="sticky top-0 z-10 bg-sheet">
              <tr className="border-y border-rule bg-sheet-2 text-left text-xs text-ink-3">
                <th className="px-4 py-2 font-medium sm:px-5">#</th>
                <th className="px-3 py-2 font-medium">Due</th>
                <th className="px-3 py-2 text-right font-medium">Opening</th>
                <th className="px-3 py-2 text-right font-medium">Instalment</th>
                <th className="px-3 py-2 text-right font-medium">Interest</th>
                <th className="px-3 py-2 text-right font-medium">Principal</th>
                <th className="px-3 py-2 text-right font-medium">Closing</th>
                <th className="px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {planRows.map((r, i) => {
                const d = dueByDate.get(r.date);
                return (
                  <tr key={r.date + i}>
                    <td className="num px-4 py-2 text-ink-3 sm:px-5">{i + 1}</td>
                    <td className="num px-3 py-2">{formatDate(r.date)}</td>
                    <td className="px-3 py-2 text-right text-ink-2"><Amount value={r.opening_principal} /></td>
                    <td className="px-3 py-2 text-right font-medium"><Amount value={r.payment} /></td>
                    <td className="px-3 py-2 text-right text-interest"><Amount value={r.interest} /></td>
                    <td className="px-3 py-2 text-right text-principal"><Amount value={r.principal} /></td>
                    <td className="px-3 py-2 text-right"><Amount value={r.closing_principal} /></td>
                    <td className="px-3 py-2">
                      <DueBadge status={d?.status ?? "projected"} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <YearlyTable history={[]} projected={planRows} planOnly />
        )}
      </div>
    </Panel>
  );
}

function rowLabel(r: ScheduleRow) {
  if (r.kind === "payment") return TXN_LABELS[(r.txn_type ?? "emi") as TxnType];
  if (r.kind === "instalment") return "EMI";
  if (r.kind === "moratorium_interest") return "Interest (moratorium)";
  if (r.kind === "prepayment") return "Prepayment";
  return r.description ?? titleCase(r.kind);
}

function ToDate({ r, projected }: { r: ScheduleRow; projected?: boolean }) {
  return (
    <span className="block whitespace-nowrap text-right text-xs leading-4">
      <span className={cn("block", !projected && "text-interest")}>
        <span className="opacity-75">Int </span>
        <Amount value={r.cumulative_interest} decimals={0} />
      </span>
      <span className={cn("block", !projected && "text-principal")}>
        <span className="opacity-75">Prin </span>
        <Amount value={r.cumulative_principal} decimals={0} />
      </span>
    </span>
  );
}

function PassbookTable({ history, projected }: { history: ScheduleRow[]; projected: ScheduleRow[] }) {
  const th = "px-2.5 py-2 font-medium";
  const td = "px-2.5 py-2";
  return (
    <table className="passbook w-full min-w-[860px] text-sm">
      <thead className="sticky top-0 z-10">
        <tr className="border-y border-rule bg-sheet-2 text-left text-xs text-ink-3">
          <th className={cn(th, "pl-4 sm:pl-5")}>Date</th>
          <th className={th}>Entry</th>
          <th className={cn(th, "text-right")}>Paid</th>
          <th className={cn(th, "text-right")}>Interest</th>
          <th className={cn(th, "text-right")}>Principal</th>
          <th className={cn(th, "text-right")}>Balance</th>
          <th className={cn(th, "text-right")}>
            Paid to date
            <span className="block font-normal">interest / principal</span>
          </th>
          <th className={cn(th, "pr-4 sm:pr-5")}>Source</th>
        </tr>
      </thead>
      <tbody>
        {history.length === 0 && (
          <tr>
            <td colSpan={COLS} className="px-5 py-6 text-center text-[13px] text-ink-3">
              Nothing recorded yet. Projected instalments start below.
            </td>
          </tr>
        )}
        {history.map((r, i) => {
          const isPayment = r.kind === "payment";
          const credit = r.kind === "disbursement" || r.kind.includes("capitalization");
          return (
            <tr key={`h${i}`} className={cn(!isPayment && "bg-sheet-2/40")}>
              <td className={cn(td, "num whitespace-nowrap pl-4 sm:pl-5")}>{formatDate(r.date)}</td>
              <td className={cn(td, "min-w-40")}>{rowLabel(r)}</td>
              <td className={cn(td, "whitespace-nowrap text-right font-medium")}>
                {isPayment ? <Amount value={r.payment} /> : credit ? <span className="text-ink-2">+ <Amount value={r.amount} /></span> : ""}
              </td>
              <td className={cn(td, "text-right text-interest")}>{isPayment ? <Amount value={r.interest} /> : ""}</td>
              <td className={cn(td, "text-right text-principal")}>{isPayment ? <Amount value={r.principal} /> : ""}</td>
              <td className={cn(td, "text-right font-medium")}><Amount value={r.closing_principal} /></td>
              <td className={cn(td, "text-ink-2")}>{isPayment ? <ToDate r={r} /> : ""}</td>
              <td className={cn(td, "pr-4 sm:pr-5")}>
                {isPayment ? <VerificationMark verified={!!r.verified} /> : <span className="text-xs text-ink-3">Ledger</span>}
              </td>
            </tr>
          );
        })}
        <TodayPerforation colSpan={COLS} />
        {projected.map((r, i) => (
          <tr key={`p${i}`} className="text-projected">
            <td className={cn(td, "num whitespace-nowrap pl-4 sm:pl-5")}>{formatDate(r.date)}</td>
            <td className={td}>
              {rowLabel(r)}
              {r.index > 0 && <span className="num ml-1 text-xs">#{r.index}</span>}
            </td>
            <td className={cn(td, "text-right")}>{toNumber(r.payment) > 0 ? <Amount value={r.payment} /> : ""}</td>
            <td className={cn(td, "text-right")}>{toNumber(r.interest) > 0 ? <Amount value={r.interest} /> : ""}</td>
            <td className={cn(td, "text-right")}>{toNumber(r.principal) !== 0 ? <Amount value={r.principal} /> : ""}</td>
            <td className={cn(td, "text-right")}><Amount value={r.closing_principal} /></td>
            <td className={td}><ToDate r={r} projected /></td>
            <td className={cn(td, "pr-4 sm:pr-5")}>
              <DueBadge status="projected" />
            </td>
          </tr>
        ))}
        {projected.length === 0 && (
          <tr>
            <td colSpan={COLS} className="px-5 py-6 text-center text-[13px] text-ink-3">
              Nothing left to project. This loan is fully repaid.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function YearlyTable({ history, projected, planOnly }: { history: ScheduleRow[]; projected: ScheduleRow[]; planOnly?: boolean }) {
  const [basis, setBasis] = React.useState<"calendar" | "financial">("financial");
  const pay = (rows: ScheduleRow[]) => rows.filter((r) => r.kind === "payment" || r.kind === "instalment" || r.kind === "moratorium_interest" || r.kind === "prepayment");
  const h = aggregateByYear(pay(history), basis);
  const p = aggregateByYear(pay(projected), basis);
  const Row = ({ y, faded }: { y: ReturnType<typeof aggregateByYear>[number]; faded?: boolean }) => (
    <tr className={cn(faded && "text-projected")}>
      <td className="px-4 py-2.5 font-medium sm:px-5">{y.year}</td>
      <td className="num px-3 py-2.5 text-right">{y.count}</td>
      <td className="px-3 py-2.5 text-right font-medium"><Amount value={y.payment} /></td>
      <td className={cn("px-3 py-2.5 text-right", !faded && "text-interest")}><Amount value={y.interest} /></td>
      <td className={cn("px-3 py-2.5 text-right", !faded && "text-principal")}><Amount value={y.principal} /></td>
      <td className="px-3 py-2.5 text-right"><Amount value={y.closing_principal} /></td>
    </tr>
  );
  return (
    <>
      <div className="flex justify-end px-4 pb-3 sm:px-5">
        <Segmented
          label="Year basis"
          value={basis}
          onChange={setBasis}
          options={[
            { value: "financial", label: "Financial year" },
            { value: "calendar", label: "Calendar year" },
          ]}
        />
      </div>
      <table className="passbook w-full min-w-[640px] text-sm">
        <thead className="sticky top-0 z-10">
          <tr className="border-y border-rule bg-sheet-2 text-left text-xs text-ink-3">
            <th className="px-4 py-2 font-medium sm:px-5">Year</th>
            <th className="px-3 py-2 text-right font-medium">Payments</th>
            <th className="px-3 py-2 text-right font-medium">Paid</th>
            <th className="px-3 py-2 text-right font-medium">Interest</th>
            <th className="px-3 py-2 text-right font-medium">Principal</th>
            <th className="px-3 py-2 text-right font-medium">Year-end balance</th>
          </tr>
        </thead>
        <tbody>
          {h.map((y) => (
            <Row key={`h${y.year}`} y={y} />
          ))}
          {!planOnly && <TodayPerforation colSpan={6} />}
          {p.map((y) => (
            <Row key={`p${y.year}`} y={y} faded={!planOnly} />
          ))}
        </tbody>
      </table>
    </>
  );
}

/* ----------------------------------------------------------------- rates / disbursements / charges */

const rateSchema = z.object({
  effective_date: z.string().min(1, "Pick a date"),
  annual_rate: z.string().regex(/^\d{1,3}(\.\d{1,4})?$/, "Use a rate like 9.25").refine((v) => toNumber(v) <= 100, "Rate can't exceed 100%"),
  reason: z.string().max(200),
});

function RateDialog({ loanId, open, onOpenChange, edit }: { loanId: string; open: boolean; onOpenChange: (o: boolean) => void; edit?: RateChange }) {
  const form = useForm<z.infer<typeof rateSchema>>({
    resolver: zodResolver(rateSchema),
    values: edit
      ? { effective_date: edit.effective_date, annual_rate: String(Number(edit.annual_rate)), reason: edit.reason }
      : { effective_date: todayISO(), annual_rate: "", reason: "" },
  });
  const save = useLedgerMutation((v: z.infer<typeof rateSchema>) =>
    edit ? api.put(`/loans/${loanId}/rates/${edit.id}`, v) : api.post(`/loans/${loanId}/rates`, v),
  );
  const err = form.formState.errors;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={edit ? "Edit rate change" : "Record a rate change"} description="Interest from this date uses the new rate. Projections recalculate straight away.">
        <form
          noValidate
          onSubmit={form.handleSubmit((v) =>
            save.mutate(v, {
              onSuccess: () => {
                toast.success("Rate change saved", { description: "Balances and projections were recalculated." });
                onOpenChange(false);
              },
              onError: (e) => toast.error(e.message),
            }),
          )}
          className="grid grid-cols-1 gap-4"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Effective from" htmlFor="rc-date" error={err.effective_date?.message} hint="Future dates are allowed for announced resets.">
              <Input id="rc-date" type="date" {...form.register("effective_date")} />
            </Field>
            <Field label="New annual rate (%)" htmlFor="rc-rate" error={err.annual_rate?.message}>
              <Input id="rc-rate" inputMode="decimal" {...form.register("annual_rate")} />
            </Field>
          </div>
          <Field label="Reason" htmlFor="rc-reason" optional>
            <Input id="rc-reason" placeholder="e.g. Repo rate cut" {...form.register("reason")} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Save rate change
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RatesTab({ loan }: { loan: LoanDetail }) {
  const q = useLoanChildren<RateChange>(loan.id, "rates");
  const [dialog, setDialog] = React.useState<{ open: boolean; edit?: RateChange }>({ open: false });
  const [del, setDel] = React.useState<RateChange | null>(null);
  const remove = useLedgerMutation((id: string) => api.del(`/loans/${loan.id}/rates/${id}`));
  const rows = q.data ?? [];
  const today = todayISO();
  return (
    <Panel>
      <PanelHeader
        title="Interest rate history"
        description={`${loan.config.rate_type === "floating" ? "Floating" : "Fixed"} rate. When the rate changes: ${
          loan.config.rate_change_policy === "adjust_emi" ? "the EMI is recalculated" : "the EMI stays and the tenure changes"
        }.`}
        actions={
          <Button size="sm" onClick={() => setDialog({ open: true })}>
            <Percent /> Record rate change
          </Button>
        }
      />
      <ol className="mt-3 divide-y divide-rule border-t border-rule">
        <li className="flex items-center justify-between gap-4 px-4 py-3 text-sm sm:px-5">
          <span>
            <span className="font-medium">Starting rate</span>
            <span className="block text-xs text-ink-3">From the first disbursement</span>
          </span>
          <span className="num font-semibold">{formatRate(loan.config.annual_rate)}</span>
        </li>
        {rows.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm sm:px-5">
            <span className="min-w-0">
              <span className="font-medium">From {formatDate(r.effective_date, "long")}</span>
              {r.effective_date > today && (
                <Badge tone="stamp" className="ml-2">
                  Upcoming
                </Badge>
              )}
              <span className="block truncate text-xs text-ink-3">{r.reason || "No reason noted"}</span>
            </span>
            <span className="flex items-center gap-1">
              <span className="num mr-2 font-semibold">{formatRate(r.annual_rate)}</span>
              <Button variant="ghost" size="icon-sm" aria-label="Edit rate change" onClick={() => setDialog({ open: true, edit: r })}>
                <Pencil />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="Delete rate change" onClick={() => setDel(r)}>
                <Trash2 />
              </Button>
            </span>
          </li>
        ))}
      </ol>
      {rows.length === 0 && <p className="px-5 pb-5 text-[13px] text-ink-3">No changes recorded. Add one when your lender resets the rate.</p>}
      <RateDialog loanId={loan.id} open={dialog.open} edit={dialog.edit} onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))} />
      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title="Delete this rate change?"
        description="Interest will be recalculated as if this change never happened."
        confirmLabel="Delete rate change"
        destructive
        loading={remove.isPending}
        onConfirm={() => del && remove.mutate(del.id, { onSuccess: () => setDel(null), onError: (e) => toast.error(e.message) })}
      />
    </Panel>
  );
}

const disbSchema = z.object({
  disbursement_date: z.string().min(1, "Pick a date"),
  amount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, "Use a number with up to 2 decimals").refine((v) => toNumber(v) > 0, "Must be more than zero"),
  reference: z.string().max(100),
  notes: z.string().max(5000),
});

const chargeSchema = z.object({
  charge_date: z.string().min(1, "Pick a date").refine((d) => d <= todayISO(), "Charges can't be in the future"),
  kind: z.string(),
  amount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, "Use a number with up to 2 decimals").refine((v) => toNumber(v) > 0, "Must be more than zero"),
  capitalized: z.boolean(),
  notes: z.string().max(5000),
});

function FundsTab({ loan }: { loan: LoanDetail }) {
  const disb = useLoanChildren<Disbursement>(loan.id, "disbursements");
  const charges = useLoanChildren<Charge>(loan.id, "charges");
  const [disbDialog, setDisbDialog] = React.useState<{ open: boolean; edit?: Disbursement }>({ open: false });
  const [chargeOpen, setChargeOpen] = React.useState(false);
  const [delDisb, setDelDisb] = React.useState<Disbursement | null>(null);
  const [revCharge, setRevCharge] = React.useState<Charge | null>(null);

  const saveDisb = useLedgerMutation((v: z.infer<typeof disbSchema>) =>
    disbDialog.edit ? api.put(`/loans/${loan.id}/disbursements/${disbDialog.edit.id}`, v) : api.post(`/loans/${loan.id}/disbursements`, v),
  );
  const removeDisb = useLedgerMutation((id: string) => api.del(`/loans/${loan.id}/disbursements/${id}`));
  const saveCharge = useLedgerMutation((v: z.infer<typeof chargeSchema>) => api.post(`/loans/${loan.id}/charges`, v));
  const reverseCharge = useLedgerMutation((id: string) => api.post(`/loans/${loan.id}/charges/${id}/reverse`));

  const dForm = useForm<z.infer<typeof disbSchema>>({
    resolver: zodResolver(disbSchema),
    values: disbDialog.edit
      ? { disbursement_date: disbDialog.edit.disbursement_date, amount: disbDialog.edit.amount, reference: disbDialog.edit.reference, notes: disbDialog.edit.notes }
      : { disbursement_date: todayISO(), amount: "", reference: "", notes: "" },
  });
  const cForm = useForm<z.infer<typeof chargeSchema>>({
    resolver: zodResolver(chargeSchema),
    defaultValues: { charge_date: todayISO(), kind: "late_fee", amount: "", capitalized: false, notes: "" },
  });
  const total = (disb.data ?? []).reduce((a, d) => a + toNumber(d.amount), 0);

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
      <Panel>
        <PanelHeader
          title="Disbursements"
          description={`${formatMoney(total)} of ${formatMoney(loan.original_principal)} sanctioned`}
          actions={
            <Button size="sm" onClick={() => setDisbDialog({ open: true })}>
              <Plus /> Add disbursement
            </Button>
          }
        />
        <ul className="mt-3 divide-y divide-rule border-t border-rule">
          {(disb.data ?? []).map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm sm:px-5">
              <span>
                <span className="font-medium">{formatDate(d.disbursement_date, "long")}</span>
                {d.disbursement_date > todayISO() && (
                  <Badge tone="stamp" className="ml-2">
                    Planned
                  </Badge>
                )}
                <span className="block text-xs text-ink-3">{d.reference || "No reference"}</span>
              </span>
              <span className="flex items-center gap-1">
                <Amount value={d.amount} className="mr-2 font-semibold" />
                <Button variant="ghost" size="icon-sm" aria-label="Edit disbursement" onClick={() => setDisbDialog({ open: true, edit: d })}>
                  <Pencil />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="Delete disbursement" onClick={() => setDelDisb(d)}>
                  <Trash2 />
                </Button>
              </span>
            </li>
          ))}
          {disb.data?.length === 0 && (
            <li className="px-5 py-6 text-[13px] text-ink-3">
              {loan.config.opening_balance_date ? "Imported from an opening balance. Add tranches still to come here." : "No disbursements yet."}
            </li>
          )}
        </ul>
      </Panel>

      <Panel>
        <PanelHeader
          title="Fees and penalties"
          description="Charges levied during the loan. Payments clear them in the lender's order."
          actions={
            <Button size="sm" variant="secondary" onClick={() => setChargeOpen(true)}>
              <Plus /> Add charge
            </Button>
          }
        />
        <ul className="mt-3 divide-y divide-rule border-t border-rule">
          {toNumber(loan.config.processing_fee) + toNumber(loan.config.other_charges) > 0 && (
            <li className="flex items-center justify-between px-4 py-3 text-sm sm:px-5">
              <span>
                <span className="font-medium">Upfront charges</span>
                <span className="block text-xs text-ink-3">Processing fee and other charges at sanction</span>
              </span>
              <Amount value={toNumber(loan.config.processing_fee) + toNumber(loan.config.other_charges)} className="font-semibold" />
            </li>
          )}
          {(charges.data ?? []).map((c) => (
            <li key={c.id} className={cn("flex items-center justify-between gap-3 px-4 py-3 text-sm sm:px-5", c.status === "reversed" && "text-ink-3")}>
              <span>
                <span className={cn("font-medium", c.status === "reversed" && "line-through")}>{CHARGE_KINDS[c.kind] ?? c.kind}</span>
                {c.capitalized && (
                  <Badge tone="neutral" className="ml-2">
                    Added to principal
                  </Badge>
                )}
                <span className="block text-xs text-ink-3">
                  {formatDate(c.charge_date)}
                  {c.status === "reversed" ? " · reversed" : c.notes ? ` · ${c.notes}` : ""}
                </span>
              </span>
              <span className="flex items-center gap-1">
                <Amount value={c.amount} className={cn("mr-2 font-semibold", c.status !== "reversed" && "text-overdue")} />
                {c.status === "active" && (
                  <Button variant="ghost" size="icon-sm" aria-label="Reverse charge" onClick={() => setRevCharge(c)}>
                    <Undo2 />
                  </Button>
                )}
              </span>
            </li>
          ))}
          {charges.data?.length === 0 && <li className="px-5 py-6 text-[13px] text-ink-3">No penalties or charges recorded.</li>}
        </ul>
      </Panel>

      <Dialog open={disbDialog.open} onOpenChange={(o) => setDisbDialog((d) => ({ ...d, open: o }))}>
        <DialogContent title={disbDialog.edit ? "Edit disbursement" : "Add a disbursement"} description="Principal grows from this date. Future dates are treated as planned tranches.">
          <form
            noValidate
            className="grid grid-cols-1 gap-4"
            onSubmit={dForm.handleSubmit((v) =>
              saveDisb.mutate(v, {
                onSuccess: () => {
                  toast.success("Disbursement saved");
                  setDisbDialog({ open: false });
                },
                onError: (e) => toast.error(e.message),
              }),
            )}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Date" htmlFor="db-date" error={dForm.formState.errors.disbursement_date?.message}>
                <Input id="db-date" type="date" {...dForm.register("disbursement_date")} />
              </Field>
              <Field label="Amount" htmlFor="db-amt" error={dForm.formState.errors.amount?.message}>
                <MoneyInput id="db-amt" {...dForm.register("amount")} />
              </Field>
            </div>
            <Field label="Reference" htmlFor="db-ref" optional>
              <Input id="db-ref" {...dForm.register("reference")} />
            </Field>
            <Field label="Notes" htmlFor="db-notes" optional>
              <Textarea id="db-notes" rows={2} {...dForm.register("notes")} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setDisbDialog({ open: false })}>
                Cancel
              </Button>
              <Button type="submit" loading={saveDisb.isPending}>
                Save disbursement
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={chargeOpen} onOpenChange={setChargeOpen}>
        <DialogContent title="Add a fee or penalty" description="It becomes payable, or is added to principal if your lender capitalised it.">
          <form
            noValidate
            className="grid grid-cols-1 gap-4"
            onSubmit={cForm.handleSubmit((v) =>
              saveCharge.mutate(v, {
                onSuccess: () => {
                  toast.success("Charge recorded");
                  setChargeOpen(false);
                  cForm.reset();
                },
                onError: (e) => toast.error(e.message),
              }),
            )}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Date" htmlFor="ch-date" error={cForm.formState.errors.charge_date?.message}>
                <Input id="ch-date" type="date" max={todayISO()} {...cForm.register("charge_date")} />
              </Field>
              <Field label="Kind" htmlFor="ch-kind">
                <Select id="ch-kind" {...cForm.register("kind")}>
                  {Object.entries(CHARGE_KINDS).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Amount" htmlFor="ch-amt" error={cForm.formState.errors.amount?.message}>
                <MoneyInput id="ch-amt" {...cForm.register("amount")} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={cForm.watch("capitalized")} onCheckedChange={(c) => cForm.setValue("capitalized", !!c)} />
              The lender added it to the principal
            </label>
            <Field label="Notes" htmlFor="ch-notes" optional>
              <Input id="ch-notes" {...cForm.register("notes")} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setChargeOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={saveCharge.isPending}>
                Add charge
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!delDisb}
        onOpenChange={(o) => !o && setDelDisb(null)}
        title="Delete this disbursement?"
        description={delDisb ? `${formatMoney(delDisb.amount)} on ${formatDate(delDisb.disbursement_date)} will be removed and every balance recalculated.` : ""}
        confirmLabel="Delete disbursement"
        destructive
        loading={removeDisb.isPending}
        onConfirm={() => delDisb && removeDisb.mutate(delDisb.id, { onSuccess: () => setDelDisb(null), onError: (e) => toast.error(e.message) })}
      />
      <ConfirmDialog
        open={!!revCharge}
        onOpenChange={(o) => !o && setRevCharge(null)}
        title="Reverse this charge?"
        description="It stops counting toward fees due. It stays listed, marked reversed."
        confirmLabel="Reverse charge"
        destructive
        loading={reverseCharge.isPending}
        onConfirm={() => revCharge && reverseCharge.mutate(revCharge.id, { onSuccess: () => setRevCharge(null), onError: (e) => toast.error(e.message) })}
      />
    </div>
  );
}

/* ----------------------------------------------------------------- settings */

function SettingsTab({ loan }: { loan: LoanDetail }) {
  const navigate = useNavigate();
  const c = loan.config;
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [typed, setTyped] = React.useState("");
  const archive = useLedgerMutation(() => api.post(`/loans/${loan.id}/${loan.archived_at ? "unarchive" : "archive"}`));
  const del = useLedgerMutation(() => api.del(`/loans/${loan.id}`));
  const audit = useQuery({
    queryKey: ["loan", loan.id, "audit"],
    queryFn: () => api.get<{ id: number; entity_type: string; action: string; created_at: string }[]>(`/loans/${loan.id}/audit`),
  });

  const terms: [string, React.ReactNode][] = [
    ["Interest method", METHOD_LABELS[c.interest_method]],
    ["Interest calculated", c.interest_method === "simple" || c.accrual_basis === "daily" ? `Daily (${c.day_count.replace("_", "/").toUpperCase()})` : "Per instalment period"],
    ["Repayment", `${REPAY_METHOD_LABELS[c.repayment_method]}, ${FREQ_LABELS[c.repayment_frequency].toLowerCase()}`],
    ["Tenure", `${c.tenure_months} months (${loan.maturity_instalments} instalments)`],
    ["First EMI", formatDate(c.repayment_start_date, "long")],
    ["Moratorium", c.moratorium_months ? `${c.moratorium_months} months, ends ${formatDate(loan.moratorium_end)}; interest ${c.moratorium_interest === "capitalize" ? "added to principal" : c.moratorium_interest === "pay" ? "paid monthly" : "builds up"}` : "None"],
    ["Payment order", c.payment_allocation_order.map(titleCase).join(" → ")],
    ["After a prepayment", c.prepayment_policy === "reduce_emi" ? "Lower the EMI" : "Finish sooner"],
    ["When the rate changes", c.rate_change_policy === "adjust_emi" ? "Change the EMI" : "Change the tenure"],
    ["Unpaid interest", c.interest_method === "compound" ? "Compounds automatically" : c.capitalize_unpaid_interest ? "Added to principal" : "Kept separate (not capitalised)"],
    ["Grace period", `${c.grace_days} days`],
    ...(c.opening_balance_date
      ? ([["Imported", `Opening balance ${formatMoney(c.opening_principal)} on ${formatDate(c.opening_balance_date)}`]] as [string, React.ReactNode][])
      : []),
  ];

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.3fr_1fr]">
      <Panel>
        <PanelHeader
          title="Loan terms"
          actions={
            <Button asChild size="sm" variant="secondary">
              <Link to={`/loans/${loan.id}/edit`}>
                <Pencil /> Edit terms
              </Link>
            </Button>
          }
        />
        <dl className="mt-3 divide-y divide-rule border-t border-rule">
          {terms.map(([k, v]) => (
            <div key={k} className="grid grid-cols-[160px_1fr] gap-3 px-4 py-2.5 text-sm sm:px-5">
              <dt className="text-ink-3">{k}</dt>
              <dd className="text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <div className="grid grid-cols-1 content-start gap-5">
        <Panel>
          <PanelHeader title="Archive or delete" />
          <div className="grid grid-cols-1 gap-4 p-4 text-sm sm:p-5">
            <div>
              <p className="text-ink-2">
                {loan.archived_at
                  ? "Archived loans are hidden from the dashboard and lists. Restore it to track it again."
                  : "Archiving hides the loan from the dashboard and totals but keeps every record."}
              </p>
              <Button
                variant="secondary"
                className="mt-3"
                loading={archive.isPending}
                onClick={() =>
                  archive.mutate(undefined, {
                    onSuccess: () => toast.success(loan.archived_at ? "Loan restored" : "Loan archived"),
                    onError: (e) => toast.error(e.message),
                  })
                }
              >
                {loan.archived_at ? <ArchiveRestore /> : <Archive />} {loan.archived_at ? "Restore loan" : "Archive loan"}
              </Button>
            </div>
            <div className="border-t border-rule pt-4">
              <p className="text-ink-2">Deleting removes the loan and every transaction recorded against it. This can't be undone.</p>
              <Button variant="danger" className="mt-3" onClick={() => setConfirmDelete(true)}>
                <Trash2 /> Delete loan
              </Button>
            </div>
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Audit trail" description="Every change to this loan's records" />
          <ul className="mt-3 max-h-72 divide-y divide-rule overflow-y-auto border-t border-rule">
            {(audit.data ?? []).map((a) => (
              <li key={a.id} className="flex justify-between gap-3 px-4 py-2 text-[13px] sm:px-5">
                <span className="capitalize text-ink">
                  {a.entity_type.replace("_", " ")} · {a.action.replace("_", " ")}
                </span>
                <span className="num shrink-0 text-ink-3">{formatDate(a.created_at)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={(o) => {
          setConfirmDelete(o);
          if (!o) setTyped("");
        }}
        title={`Delete ${loan.name}?`}
        description="The loan, its disbursements, rate history, charges and every transaction will be permanently deleted."
        confirmLabel="Delete permanently"
        destructive
        loading={del.isPending}
        onConfirm={() => {
          if (typed !== loan.name) {
            toast.error("Type the loan's name exactly to confirm");
            return;
          }
          del.mutate(undefined, {
            onSuccess: () => {
              toast.success("Loan deleted");
              navigate("/loans");
            },
            onError: (e) => toast.error(e.message),
          });
        }}
      >
        <Field label={`Type "${loan.name}" to confirm`} htmlFor="del-confirm" className="mt-4">
          <Input id="del-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </Field>
      </ConfirmDialog>
    </div>
  );
}

/* ----------------------------------------------------------------- page */

const TABS = ["overview", "repayments", "schedule", "rates", "funds", "simulator", "settings"] as const;

export default function LoanDetailPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = (TABS as readonly string[]).includes(params.get("tab") ?? "") ? params.get("tab")! : "overview";
  const loan = useLoan(id);
  const schedule = useSchedule(id);
  const record = useRecordPayment();

  if (loan.isPending)
    return (
      <div className="grid grid-cols-1 gap-5">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64" />
      </div>
    );
  if (loan.isError) return <ErrorState error={loan.error} onRetry={() => loan.refetch()} />;
  const l = loan.data;

  return (
    <>
      <PageHeader
        back={
          <Link to="/loans" className="touch-target mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-ink">
            <ArrowLeft className="size-3.5" /> My Loans
          </Link>
        }
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {l.name} <LoanStatusBadge status={l.status} archived={!!l.archived_at} />
          </span>
        }
        description={[l.lender_name, l.category === "custom" && l.custom_category ? l.custom_category : CATEGORY_LABELS[l.category], `${formatRate(l.metrics.current_rate)} ${l.config.rate_type}`]
          .filter(Boolean)
          .join(" · ")}
        actions={
          l.status === "active" && (
            // The top bar already carries this action on phones.
            <Button onClick={() => record.open({ loanId: l.id })} className="max-sm:hidden">
              <Plus /> Record payment
            </Button>
          )
        }
      />
      <div className="mb-5 flex items-center gap-3 sm:hidden">
        <RepaymentBar percent={toNumber(l.metrics.progress_percent)} />
        <span className="num text-xs text-ink-2">{toNumber(l.metrics.progress_percent).toFixed(0)}%</span>
      </div>

      <Tabs value={tab} onValueChange={(v) => setParams(v === "overview" ? {} : { tab: v }, { replace: true })}>
        <TabsList aria-label="Loan sections">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="repayments">Repayment history</TabsTrigger>
          <TabsTrigger value="schedule">Amortisation schedule</TabsTrigger>
          <TabsTrigger value="rates">Rate history</TabsTrigger>
          <TabsTrigger value="funds">Disbursements</TabsTrigger>
          <TabsTrigger value="simulator">Prepayment simulator</TabsTrigger>
          <TabsTrigger value="settings">Loan settings</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <Overview loan={l} schedule={schedule.data} />
        </TabsContent>
        <TabsContent value="repayments">
          <Repayments loan={l} />
        </TabsContent>
        <TabsContent value="schedule">
          <ScheduleTab loan={l} schedule={schedule.data} />
        </TabsContent>
        <TabsContent value="rates">
          <RatesTab loan={l} />
        </TabsContent>
        <TabsContent value="funds">
          <FundsTab loan={l} />
        </TabsContent>
        <TabsContent value="simulator">
          {l.status === "closed" ? (
            <Panel>
              <EmptyState title="This loan is repaid">There's nothing left to simulate.</EmptyState>
            </Panel>
          ) : (
            <SimulatorPanel loanId={l.id} />
          )}
        </TabsContent>
        <TabsContent value="settings">
          <SettingsTab loan={l} />
        </TabsContent>
      </Tabs>
    </>
  );
}
