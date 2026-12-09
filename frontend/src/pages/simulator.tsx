import * as React from "react";
import { Link, useSearchParams } from "react-router";
import { TrendingDown, Plus } from "lucide-react";
import { useLoans } from "@/hooks/queries";
import { formatRate } from "@/lib/format";
import { PageHeader } from "@/components/page";
import { SimulatorPanel } from "@/components/simulator-panel";
import { Amount } from "@/components/money";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { EmptyState, Panel, Skeleton } from "@/components/ui/feedback";

export default function SimulatorPage() {
  const loans = useLoans();
  const [params, setParams] = useSearchParams();
  const active = (loans.data ?? []).filter((l) => l.status === "active");
  const selected = params.get("loan") ?? active[0]?.id ?? "";
  const loan = active.find((l) => l.id === selected);
  React.useEffect(() => {
    if (!params.get("loan") && active[0]) setParams({ loan: active[0].id }, { replace: true });
  }, [active, params, setParams]);

  return (
    <>
      <PageHeader
        title="Prepayment Simulator"
        description="See what a prepayment, a higher EMI or a rate change does to one of your loans. Your records only change if you confirm."
        actions={
          active.length > 0 && (
            <Select aria-label="Loan to simulate" value={selected} onChange={(e) => setParams({ loan: e.target.value })} className="w-64">
              {active.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          )
        }
      />
      {loans.isPending ? (
        <Skeleton className="h-96" />
      ) : active.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<TrendingDown />}
            title="No active loans to simulate"
            action={
              <Button asChild>
                <Link to="/loans/new"><Plus /> Add a loan</Link>
              </Button>
            }
          >
            The simulator works on a loan's real balance. To try numbers without one, use the Loan Calculator.
          </EmptyState>
        </Panel>
      ) : (
        <>
          {loan && (
            <p className="mb-4 text-[13px] text-ink-3">
              {loan.name}: <Amount value={loan.outstanding_principal} decimals={0} className="text-ink" /> outstanding at {formatRate(loan.current_rate)}, EMI{" "}
              <Amount value={loan.scheduled_emi} decimals={0} className="text-ink" />.
            </p>
          )}
          {selected && <SimulatorPanel key={selected} loanId={selected} />}
        </>
      )}
    </>
  );
}
