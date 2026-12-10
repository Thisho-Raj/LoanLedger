import * as React from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { FileDown, FileSpreadsheet, FileText } from "lucide-react";
import { toast } from "sonner";
import { api, download, qs } from "@/lib/api";
import { formatDate, formatMonthKey, formatNumber } from "@/lib/format";
import { TXN_LABELS } from "@/lib/labels";
import type { Report } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useLoans } from "@/hooks/queries";
import { PageHeader } from "@/components/page";
import { Amount } from "@/components/money";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { EmptyState, ErrorState, Panel, PanelHeader, Skeleton } from "@/components/ui/feedback";

const REPORTS: { key: string; title: string; hint: string }[] = [
  { key: "monthly_summary", title: "Monthly repayment summary", hint: "Payments, principal and interest per month" },
  { key: "annual_summary", title: "Annual repayment summary", hint: "Calendar or financial year totals" },
  { key: "principal_history", title: "Principal repayment history", hint: "Each payment's principal and the balance after" },
  { key: "interest_history", title: "Interest payment history", hint: "Interest paid, for tax certificates (80E, 24b)" },
  { key: "loan_interest", title: "Loan-wise interest expense", hint: "Interest paid and still to pay, by loan" },
  { key: "outstanding_trend", title: "Outstanding debt trend", hint: "Month-end principal, actual and projected" },
  { key: "payment_history", title: "Payment history", hint: "Every payment with its full split" },
  { key: "closure_summary", title: "Loan closure summary", hint: "Status, totals and closure dates" },
  { key: "actual_vs_projected", title: "Actual vs projected", hint: "Scheduled instalments against payments" },
];

function cell(v: unknown, kind: string) {
  if (v === null || v === undefined || v === "") return <span className="text-ink-3">—</span>;
  if (kind === "money") return <Amount value={String(v)} />;
  if (kind === "date") return <span className="num">{formatDate(String(v))}</span>;
  if (kind === "number") return <span className="num">{typeof v === "number" ? v : formatNumber(String(v), String(v).includes(".") ? 2 : 0)}</span>;
  const s = String(v);
  if (/^\d{4}-\d{2}$/.test(s)) return formatMonthKey(s);
  return s;
}

export default function Reports() {
  const loans = useLoans(true);
  const [key, setKey] = React.useState("monthly_summary");
  const [loanId, setLoanId] = React.useState("");
  const [type, setType] = React.useState("");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [basis, setBasis] = React.useState<"calendar" | "financial">("financial");
  const [busy, setBusy] = React.useState<"csv" | "pdf" | null>(null);

  const params = { loan_id: loanId || undefined, txn_type: type || undefined, date_from: from || undefined, date_to: to || undefined, year_basis: basis };
  const q = useQuery({
    queryKey: ["report", key, params],
    queryFn: () => api.get<Report>(`/reports/${key}${qs(params)}`),
    placeholderData: keepPreviousData,
  });
  const current = REPORTS.find((r) => r.key === key)!;
  const usesType = !["outstanding_trend", "closure_summary", "actual_vs_projected"].includes(key);

  const exportAs = async (format: "csv" | "pdf") => {
    setBusy(format);
    try {
      await download(`/reports/${key}${qs({ ...params, format })}`, `${key}.${format}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Reports"
        description="Filter, review and export your repayment records."
        actions={
          <>
            <Button variant="secondary" loading={busy === "csv"} onClick={() => exportAs("csv")}>
              <FileSpreadsheet /> Export CSV
            </Button>
            <Button loading={busy === "pdf"} onClick={() => exportAs("pdf")}>
              <FileDown /> Export PDF
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
        <nav aria-label="Reports" className="self-start">
          <ul className="grid grid-cols-1 gap-1 max-lg:flex max-lg:overflow-x-auto max-lg:pb-1">
            {REPORTS.map((r) => (
              <li key={r.key} className="max-lg:shrink-0">
                <button
                  onClick={() => setKey(r.key)}
                  aria-current={key === r.key ? "page" : undefined}
                  className={cn(
                    "pressable w-full rounded-md border px-3 py-2.5 text-left pointer-coarse:min-h-11",
                    key === r.key ? "border-rule-2 bg-sheet shadow-sheet" : "border-transparent hover:bg-sheet/60",
                  )}
                >
                  <span className={cn("flex items-center gap-2 text-[13px] font-medium", key === r.key ? "text-ink" : "text-ink-2")}>
                    <FileText className="size-3.5 shrink-0 text-ink-3" aria-hidden /> {r.title}
                  </span>
                  <span className="mt-0.5 block pl-5.5 text-xs text-ink-3 max-lg:hidden">{r.hint}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <Panel className="min-w-0">
          <PanelHeader title={current.title} description={current.hint} />
          <div className="mt-3 flex flex-wrap items-end gap-3 border-y border-rule bg-sheet-2/60 px-4 py-3 sm:px-5">
            <label className="grid grid-cols-1 gap-1 text-xs text-ink-3">
              Loan
              <Select value={loanId} onChange={(e) => setLoanId(e.target.value)} className="w-48">
                <option value="">All loans</option>
                {loans.data?.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </Select>
            </label>
            {usesType && (
              <label className="grid grid-cols-1 gap-1 text-xs text-ink-3">
                Type
                <Select value={type} onChange={(e) => setType(e.target.value)} className="w-48">
                  <option value="">All types</option>
                  {Object.entries(TXN_LABELS).filter(([k]) => k !== "interest_capitalization").map(([k, l]) => (
                    <option key={k} value={k}>{l}</option>
                  ))}
                </Select>
              </label>
            )}
            <label className="grid grid-cols-1 gap-1 text-xs text-ink-3">
              From
              <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="w-40" />
            </label>
            <label className="grid grid-cols-1 gap-1 text-xs text-ink-3">
              To
              <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="w-40" />
            </label>
            {key === "annual_summary" && (
              <label className="grid grid-cols-1 gap-1 text-xs text-ink-3">
                Year
                <Select value={basis} onChange={(e) => setBasis(e.target.value as typeof basis)} className="w-44">
                  <option value="financial">Financial (Apr–Mar)</option>
                  <option value="calendar">Calendar (Jan–Dec)</option>
                </Select>
              </label>
            )}
          </div>

          {q.isPending ? (
            <Skeleton className="m-5 h-64" />
          ) : q.isError ? (
            <div className="p-5"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>
          ) : q.data.rows.length === 0 ? (
            <EmptyState title="No data for these filters">Widen the date range or choose All loans.</EmptyState>
          ) : (
            <div className={cn("max-h-[65vh] overflow-auto transition-opacity", q.isFetching && "opacity-70")}>
              <table className="passbook w-full min-w-[640px] text-sm">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-rule bg-sheet-2 text-left text-xs text-ink-3">
                    {q.data.columns.map((c) => (
                      <th key={c.key} className={cn("px-4 py-2 font-medium first:sm:pl-5", ["money", "number"].includes(c.kind) && "text-right")}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {q.data.rows.map((r, i) => (
                    <tr key={i} className={cn(r.kind === "projected" && "text-projected")}>
                      {q.data.columns.map((c) => (
                        <td key={c.key} className={cn("whitespace-nowrap px-4 py-2 first:sm:pl-5", ["money", "number"].includes(c.kind) && "text-right")}>
                          {cell(r[c.key], c.kind)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                {q.data.totals && (
                  <tfoot className="sticky bottom-0">
                    <tr className="border-t-2 border-ink/70 bg-sheet font-semibold">
                      {q.data.columns.map((c, i) => (
                        <td key={c.key} className={cn("px-4 py-2.5 first:sm:pl-5", ["money", "number"].includes(c.kind) && "text-right")}>
                          {i === 0 ? "Total" : c.key in q.data.totals! ? cell(q.data.totals![c.key], c.kind) : ""}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
