import * as React from "react";
import { Link } from "react-router";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, ListOrdered, Plus, Search, X } from "lucide-react";
import { download, qs } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { TXN_LABELS, WARNING_TEXT } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { useLoans, useTransactions } from "@/hooks/queries";
import { PageHeader } from "@/components/page";
import { Amount } from "@/components/money";
import { VerificationMark } from "@/components/stamp";
import { TransactionActions } from "@/components/txn-actions";
import { useRecordPayment } from "@/components/record-payment";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { EmptyState, ErrorState, Panel, Skeleton } from "@/components/ui/feedback";

type Sort = "date" | "amount" | "type" | "loan" | "principal" | "interest";

function useDebounced<T>(v: T, ms = 300) {
  const [d, setD] = React.useState(v);
  React.useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

export default function Transactions() {
  const loans = useLoans(true);
  const record = useRecordPayment();
  const [q, setQ] = React.useState("");
  const [loanId, setLoanId] = React.useState("");
  const [type, setType] = React.useState("");
  const [verification, setVerification] = React.useState("");
  const [status, setStatus] = React.useState("active");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [sort, setSort] = React.useState<Sort>("date");
  const [order, setOrder] = React.useState<"asc" | "desc">("desc");
  const [page, setPage] = React.useState(1);
  const pageSize = 25;
  const dq = useDebounced(q);

  const params = {
    q: dq || undefined,
    loan_id: loanId || undefined,
    txn_type: type || undefined,
    verification: verification || undefined,
    status,
    date_from: from || undefined,
    date_to: to || undefined,
    sort,
    order,
    page,
    page_size: pageSize,
  };
  React.useEffect(() => setPage(1), [dq, loanId, type, verification, status, from, to, sort, order]);
  const txns = useTransactions(params);
  const filtersActive = !!(q || loanId || type || verification || from || to || status !== "active");

  const sortBy = (s: Sort) => {
    if (sort === s) setOrder((o) => (o === "asc" ? "desc" : "asc"));
    else {
      setSort(s);
      setOrder(s === "date" || s === "amount" ? "desc" : "asc");
    }
  };
  const SortHead = ({ s, children, right }: { s: Sort; children: React.ReactNode; right?: boolean }) => (
    <th className={cn("px-3 py-2 font-medium", right && "text-right")} aria-sort={sort === s ? (order === "asc" ? "ascending" : "descending") : "none"}>
      <button onClick={() => sortBy(s)} className={cn("touch-target inline-flex items-center gap-1 hover:text-ink", sort === s && "text-ink")}>
        {children}
        {sort === s && (order === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
      </button>
    </th>
  );

  const total = txns.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const exportCsv = () => {
    const p = qs({ format: "csv", loan_id: loanId || undefined, txn_type: type || undefined, date_from: from || undefined, date_to: to || undefined });
    download(`/reports/payment_history${p}`, "transactions.csv");
  };
  const reset = () => {
    setQ("");
    setLoanId("");
    setType("");
    setVerification("");
    setStatus("active");
    setFrom("");
    setTo("");
  };

  return (
    <>
      <PageHeader
        title="Transactions"
        description="Every payment and ledger entry across your loans. Edits and reversals recalculate later balances."
        actions={
          <>
            <Button variant="secondary" onClick={exportCsv}>
              <Download /> Export CSV
            </Button>
            <Button onClick={() => record.open()}>
              <Plus /> Record payment
            </Button>
          </>
        }
      />

      <Panel className="mb-4 p-3 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            <Input aria-label="Search transactions" placeholder="Search reference, notes, loan" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select aria-label="Loan" value={loanId} onChange={(e) => setLoanId(e.target.value)}>
            <option value="">All loans</option>
            {loans.data?.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Transaction type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All types</option>
            {Object.entries(TXN_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
          <Select aria-label="Source" value={verification} onChange={(e) => setVerification(e.target.value)}>
            <option value="">Verified and estimated</option>
            <option value="verified">Verified only</option>
            <option value="estimated">Estimated only</option>
          </Select>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="grid grid-cols-1 gap-1 text-xs text-ink-3">
            From
            <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="w-40" />
          </label>
          <label className="grid grid-cols-1 gap-1 text-xs text-ink-3">
            To
            <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="w-40" />
          </label>
          <label className="grid grid-cols-1 gap-1 text-xs text-ink-3">
            Status
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-40">
              <option value="active">Active</option>
              <option value="reversed">Reversed</option>
              <option value="all">All</option>
            </Select>
          </label>
          {filtersActive && (
            <Button variant="ghost" size="sm" onClick={reset} className="mb-0.5">
              <X /> Clear filters
            </Button>
          )}
          <p className="num ml-auto pb-2 text-[13px] text-ink-3" aria-live="polite">
            {total} {total === 1 ? "entry" : "entries"}
          </p>
        </div>
      </Panel>

      {txns.isPending ? (
        <Skeleton className="h-96" />
      ) : txns.isError ? (
        <ErrorState error={txns.error} onRetry={() => txns.refetch()} />
      ) : txns.data.items.length === 0 ? (
        <Panel>
          {filtersActive ? (
            <EmptyState title="No transactions match" action={<Button variant="secondary" onClick={reset}>Clear filters</Button>}>
              Try a wider date range or another loan.
            </EmptyState>
          ) : (
            <EmptyState icon={<ListOrdered />} title="No transactions yet" action={<Button onClick={() => record.open()}><Plus /> Record payment</Button>}>
              Payments you record appear here with their principal and interest split.
            </EmptyState>
          )}
        </Panel>
      ) : (
        <Panel className={cn("overflow-hidden transition-opacity", txns.isFetching && "opacity-70")}>
          <div className="overflow-x-auto">
            <table className="passbook w-full min-w-[980px] text-sm">
              <thead>
                <tr className="border-b border-rule bg-sheet-2/70 text-left text-xs text-ink-3">
                  <th className="px-4 py-2 font-medium sm:px-5" aria-sort={sort === "date" ? (order === "asc" ? "ascending" : "descending") : "none"}>
                    <button onClick={() => sortBy("date")} className={cn("touch-target inline-flex items-center gap-1 hover:text-ink", sort === "date" && "text-ink")}>
                      Date {sort === "date" && (order === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                    </button>
                  </th>
                  <SortHead s="loan">Loan</SortHead>
                  <SortHead s="type">Type</SortHead>
                  <SortHead s="amount" right>Amount</SortHead>
                  <SortHead s="principal" right>Principal</SortHead>
                  <SortHead s="interest" right>Interest</SortHead>
                  <th className="px-3 py-2 text-right font-medium">Balance after</th>
                  <th className="px-3 py-2 font-medium">Source</th>
                  <th className="w-12 px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {txns.data.items.map((t) => {
                  const rev = t.status === "reversed";
                  return (
                    <tr key={t.id} className={cn("align-top hover:bg-sheet-2/50", rev && "text-ink-3")}>
                      <td className="num whitespace-nowrap px-4 py-3 sm:px-5">{formatDate(t.txn_date)}</td>
                      <td className="max-w-48 px-3 py-3">
                        <Link to={`/loans/${t.loan_id}?tab=repayments`} className="block truncate font-medium text-ink hover:underline">
                          {t.loan_name}
                        </Link>
                        {t.reference && <span className="block truncate text-xs text-ink-3">{t.reference}</span>}
                      </td>
                      <td className="px-3 py-3">
                        <span className={cn(rev && "line-through")}>{TXN_LABELS[t.txn_type]}</span>
                        {rev && <span className="block text-xs text-overdue">Reversed</span>}
                        {!rev && t.warnings.slice(0, 1).map((w) => (
                          <span key={w} className="block max-w-56 text-xs text-interest">{WARNING_TEXT[w] ?? w}</span>
                        ))}
                      </td>
                      <td className={cn("px-3 py-3 text-right font-medium", rev && "line-through")}>
                        <Amount value={t.amount} />
                      </td>
                      <td className="px-3 py-3 text-right text-principal">{rev ? "—" : <Amount value={t.principal_component} />}</td>
                      <td className="px-3 py-3 text-right text-interest">{rev ? "—" : <Amount value={t.interest_component} />}</td>
                      <td className="px-3 py-3 text-right text-ink-2">{t.principal_after === null ? "—" : <Amount value={t.principal_after} />}</td>
                      <td className="px-3 py-3">{!rev && <VerificationMark verified={t.verification === "verified"} />}</td>
                      <td className="px-3 py-2 text-right">
                        <TransactionActions txn={t} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="flex items-center justify-between border-t border-rule px-4 py-3 text-[13px] sm:px-5">
              <span className="num text-ink-3">
                Page {page} of {pages}
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  <ChevronLeft /> Previous
                </Button>
                <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                  Next <ChevronRight />
                </Button>
              </div>
            </div>
          )}
        </Panel>
      )}
    </>
  );
}
