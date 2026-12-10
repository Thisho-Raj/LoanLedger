import * as React from "react";
import { Link } from "react-router";
import { AlertTriangle, Plus, Search, Wallet, FileInput } from "lucide-react";
import { useLoans } from "@/hooks/queries";
import { formatDate, formatRate, toNumber } from "@/lib/format";
import { CATEGORY_LABELS } from "@/lib/labels";
import { PageHeader } from "@/components/page";
import { Amount } from "@/components/money";
import { LoanStatusBadge } from "@/components/status";
import { EmptyState, ErrorState, Panel, RepaymentBar, Skeleton } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/tabs";
import type { LoanCard } from "@/lib/types";

type Filter = "all" | "active" | "closed";

function LoanTile({ l }: { l: LoanCard }) {
  const progress = toNumber(l.progress_percent);
  return (
    <Link
      to={`/loans/${l.id}`}
      className="lift group flex flex-col rounded-lg border border-rule bg-sheet p-5 hover:border-rule-2 focus-visible:outline-offset-2"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-[15px] font-semibold text-ink group-hover:underline">{l.name}</h2>
          <p className="truncate text-xs text-ink-3">
            {l.lender_name || "No lender set"} · {l.category === "custom" && l.custom_category ? l.custom_category : CATEGORY_LABELS[l.category]}
          </p>
        </div>
        <LoanStatusBadge status={l.status} archived={l.archived} />
      </div>

      <div className="mt-5 flex items-end justify-between gap-3">
        <div>
          <p className="text-xs text-ink-3">Outstanding</p>
          <p className="text-[22px] font-semibold leading-tight tracking-[-0.01em]">
            <Amount value={l.outstanding_principal} decimals={0} />
          </p>
        </div>
        <p className="num text-right text-xs text-ink-3">
          of <Amount value={l.original_amount} decimals={0} />
          <br />
          {formatRate(l.current_rate)} p.a.
        </p>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <RepaymentBar percent={progress} label={`${l.name}: principal repaid`} />
        <span className="num w-10 text-right text-xs text-ink-2">{progress.toFixed(0)}%</span>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-rule pt-3 text-[13px]">
        {l.status === "closed" ? (
          <span className="text-ink-3">Closed {formatDate(l.estimated_closure_date)}</span>
        ) : l.overdue_count > 0 ? (
          <span className="flex items-center gap-1 font-medium text-overdue">
            <AlertTriangle className="size-3.5" aria-hidden /> {l.overdue_count} overdue
          </span>
        ) : (
          <span className="text-ink-2">
            Next <Amount value={l.next_payment_amount} decimals={0} /> on {formatDate(l.next_payment_date)}
          </span>
        )}
        <span className="text-xs text-ink-3">
          {l.estimated_closure_date && l.status !== "closed" ? `Closes ${formatDate(l.estimated_closure_date, "month")}` : ""}
        </span>
      </div>
    </Link>
  );
}

export default function Loans() {
  const [archived, setArchived] = React.useState(false);
  const [filter, setFilter] = React.useState<Filter>("all");
  const [q, setQ] = React.useState("");
  const loans = useLoans(archived);

  const list = (loans.data ?? []).filter((l) => {
    if (filter === "active" && l.status !== "active") return false;
    if (filter === "closed" && l.status !== "closed") return false;
    const s = q.trim().toLowerCase();
    return !s || l.name.toLowerCase().includes(s) || l.lender_name.toLowerCase().includes(s);
  });

  return (
    <>
      <PageHeader
        title="My Loans"
        description="Every loan you're tracking. Balances come from the payments recorded against each one."
        actions={
          <>
            <Button asChild variant="secondary">
              <Link to="/loans/new?import=1">
                <FileInput /> Import existing
              </Link>
            </Button>
            <Button asChild>
              <Link to="/loans/new">
                <Plus /> Add loan
              </Link>
            </Button>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <Input placeholder="Search loans or lenders" aria-label="Search loans" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Segmented
          label="Loan status"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            { value: "active", label: "Active" },
            { value: "closed", label: "Closed" },
          ]}
        />
        <label className="ml-auto flex items-center gap-2 text-[13px] text-ink-2">
          <Switch checked={archived} onCheckedChange={setArchived} /> Show archived
        </label>
      </div>

      {loans.isPending ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[214px]" />
          ))}
        </div>
      ) : loans.isError ? (
        <ErrorState error={loans.error} onRetry={() => loans.refetch()} />
      ) : list.length === 0 ? (
        <Panel>
          {loans.data.length === 0 ? (
            <EmptyState
              icon={<Wallet />}
              title="No loans yet"
              action={
                <Button asChild>
                  <Link to="/loans/new">
                    <Plus /> Add your first loan
                  </Link>
                </Button>
              }
            >
              Add the loan's amount, rate and tenure. LoanLedger builds the schedule and tracks every payment against it.
            </EmptyState>
          ) : (
            <EmptyState title="No loans match">Try a different search, or switch the status filter to All.</EmptyState>
          )}
        </Panel>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((l) => (
            <LoanTile key={l.id} l={l} />
          ))}
        </div>
      )}
    </>
  );
}
