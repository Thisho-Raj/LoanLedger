import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowDownRight, Plus, Trash2 } from "lucide-react";
import { ApiError, api } from "@/lib/api";
import { addMonthsISO, formatTenure } from "@/lib/dates";
import { formatDate, formatMoney, formatRate, todayISO, toNumber } from "@/lib/format";
import { WARNING_TEXT } from "@/lib/labels";
import type { SimulationResult } from "@/lib/types";
import { useInvalidateLedger } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { Amount } from "./money";
import { ComparePaths } from "./charts";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ui/confirm";
import { Input, MoneyInput, Select } from "./ui/input";
import { Field } from "./ui/label";
import { EmptyState, Panel, PanelHeader, Skeleton } from "./ui/feedback";
import { Segmented } from "./ui/tabs";

type Goal = "pay_more" | "lump_sum" | "rate" | "target";

interface Scenario {
  goal: Goal;
  new_emi: string;
  lumps: { date: string; amount: string }[];
  recurring_amount: string;
  recurring_every: number;
  prepayment_mode: "reduce_tenure" | "reduce_emi";
  new_rate: string;
  rate_effective: string;
  rate_change_policy: "adjust_tenure" | "adjust_emi";
  target_kind: "tenure" | "date";
  target_tenure: string;
  target_date: string;
}

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;

function buildBody(s: Scenario): Record<string, unknown> | string {
  switch (s.goal) {
    case "pay_more": {
      const body: Record<string, unknown> = { prepayment_mode: s.prepayment_mode };
      if (s.new_emi) {
        if (!MONEY.test(s.new_emi) || toNumber(s.new_emi) <= 0) return "Enter a valid monthly payment";
        body.new_emi = s.new_emi;
      }
      if (s.recurring_amount) {
        if (!MONEY.test(s.recurring_amount) || toNumber(s.recurring_amount) <= 0) return "Enter a valid extra amount";
        body.recurring_amount = s.recurring_amount;
        body.recurring_every_periods = s.recurring_every;
      }
      if (!body.new_emi && !body.recurring_amount) return "Enter a new monthly payment or a regular extra amount";
      return body;
    }
    case "lump_sum": {
      const lumps = s.lumps.filter((l) => l.amount);
      if (!lumps.length) return "Add at least one lump sum";
      for (const l of lumps) {
        if (!MONEY.test(l.amount) || toNumber(l.amount) <= 0) return "Lump sums need a valid amount";
        if (!l.date || l.date <= todayISO()) return "Lump-sum dates must be after today";
      }
      return { lump_sums: lumps, prepayment_mode: s.prepayment_mode };
    }
    case "rate":
      if (!/^\d{1,3}(\.\d{1,4})?$/.test(s.new_rate) || toNumber(s.new_rate) > 100) return "Enter a rate between 0 and 100";
      return { new_rate: s.new_rate, rate_effective: s.rate_effective || null, rate_change_policy: s.rate_change_policy };
    case "target":
      if (s.target_kind === "tenure") {
        const n = Number(s.target_tenure);
        if (!Number.isInteger(n) || n < 1 || n > 600) return "Enter the months you want to finish in (1–600)";
        return { target_tenure_months: n };
      }
      if (!s.target_date || s.target_date <= todayISO()) return "Pick a closure date after today";
      return { target_closure_date: s.target_date };
  }
}

function Delta({ label, before, after, good }: {
  label: string;
  before: React.ReactNode;
  after: React.ReactNode;
  good?: boolean | null;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 border-b border-rule py-2.5 last:border-0">
      <dt className="text-[13px] text-ink-2">{label}</dt>
      <dd className="text-right">
        <span className="block text-sm font-semibold text-ink">{after}</span>
        <span className={cn("block text-xs", good === true ? "text-principal" : good === false ? "text-overdue" : "text-ink-3")}>
          was {before}
        </span>
      </dd>
    </div>
  );
}

export function SimulatorPanel({ loanId }: { loanId: string }) {
  const invalidate = useInvalidateLedger();
  const [s, setS] = React.useState<Scenario>({
    goal: "lump_sum",
    new_emi: "",
    lumps: [{ date: addMonthsISO(todayISO(), 1), amount: "100000" }],
    recurring_amount: "",
    recurring_every: 1,
    prepayment_mode: "reduce_tenure",
    new_rate: "",
    rate_effective: todayISO(),
    rate_change_policy: "adjust_tenure",
    target_kind: "tenure",
    target_tenure: "",
    target_date: addMonthsISO(todayISO(), 60),
  });
  const set = <K extends keyof Scenario>(k: K, v: Scenario[K]) => setS((x) => ({ ...x, [k]: v }));
  const [inputError, setInputError] = React.useState<string | null>(null);
  const [applyOpen, setApplyOpen] = React.useState(false);

  const sim = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post<SimulationResult>(`/loans/${loanId}/simulate`, body),
  });
  const apply = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post(`/loans/${loanId}/simulate/apply`, body),
    onSuccess: async () => {
      await invalidate();
      setApplyOpen(false);
      toast.success("Loan terms updated", { description: "The schedule was recalculated with the new EMI." });
    },
    onError: (e) => toast.error(e.message),
  });

  // Recalculate as the user types (debounced). Simulations never write anything.
  React.useEffect(() => {
    const body = buildBody(s);
    if (typeof body === "string") {
      setInputError(body);
      return;
    }
    setInputError(null);
    const t = setTimeout(() => sim.mutate(body), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, loanId]);

  const r = sim.data;
  const err = sim.error instanceof ApiError ? sim.error.message : null;
  const monthsSaved = r?.months_saved ?? null;
  const emiChanged = r && r.scenario.emi && r.baseline.emi && toNumber(r.scenario.emi) !== toNumber(r.baseline.emi);
  const applicable = r && emiChanged && (s.goal === "target" || (s.goal === "pay_more" && s.new_emi) || s.prepayment_mode === "reduce_emi");

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
      <Panel className="self-start">
        <PanelHeader title="What if…" description="Nothing here changes your records." />
        <div className="grid grid-cols-1 gap-4 p-4 sm:p-5">
          <div role="radiogroup" aria-label="Scenario" className="grid grid-cols-2 gap-1.5">
            {(
              [
                ["lump_sum", "One-time lump sum"],
                ["pay_more", "Pay more each month"],
                ["rate", "Interest rate changes"],
                ["target", "Finish by a date"],
              ] as const
            ).map(([g, label]) => (
              <button
                key={g}
                role="radio"
                aria-checked={s.goal === g}
                onClick={() => set("goal", g)}
                className={cn(
                  "pressable touch-target rounded-md border px-3 py-2 text-left text-[13px] font-medium",
                  s.goal === g ? "border-stamp bg-stamp-soft text-stamp" : "border-rule-2 text-ink-2 hover:border-ink-3/60 hover:text-ink",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {s.goal === "lump_sum" && (
            <>
              {s.lumps.map((l, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                  <Field label="On" htmlFor={`lump-d-${i}`}>
                    <Input
                      id={`lump-d-${i}`}
                      type="date"
                      min={addMonthsISO(todayISO(), 0)}
                      value={l.date}
                      onChange={(e) => set("lumps", s.lumps.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))}
                    />
                  </Field>
                  <Field label="Amount" htmlFor={`lump-a-${i}`}>
                    <MoneyInput
                      id={`lump-a-${i}`}
                      value={l.amount}
                      placeholder="100000"
                      onChange={(e) => set("lumps", s.lumps.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                    />
                  </Field>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={s.lumps.length === 1}
                    onClick={() => set("lumps", s.lumps.filter((_, j) => j !== i))}
                    aria-label="Remove lump sum"
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
              <Button
                variant="secondary"
                size="sm"
                className="justify-self-start"
                onClick={() => set("lumps", [...s.lumps, { date: addMonthsISO(s.lumps.at(-1)?.date ?? todayISO(), 12), amount: "" }])}
              >
                <Plus /> Add another
              </Button>
            </>
          )}

          {s.goal === "pay_more" && (
            <>
              <Field label="New monthly payment" htmlFor="sim-emi" optional hint="Replaces your EMI. Lower it to see the cost of paying less.">
                <MoneyInput id="sim-emi" value={s.new_emi} onChange={(e) => set("new_emi", e.target.value)} />
              </Field>
              <div className="grid grid-cols-[1fr_120px] items-end gap-2">
                <Field label="Extra towards principal" htmlFor="sim-rec" optional>
                  <MoneyInput id="sim-rec" value={s.recurring_amount} onChange={(e) => set("recurring_amount", e.target.value)} />
                </Field>
                <Field label="Every" htmlFor="sim-every">
                  <Select id="sim-every" value={s.recurring_every} onChange={(e) => set("recurring_every", Number(e.target.value))}>
                    <option value={1}>instalment</option>
                    <option value={3}>3 instalments</option>
                    <option value={6}>6 instalments</option>
                    <option value={12}>12 instalments</option>
                  </Select>
                </Field>
              </div>
            </>
          )}

          {s.goal === "rate" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Field label="New rate (%)" htmlFor="sim-rate">
                  <Input id="sim-rate" inputMode="decimal" value={s.new_rate} onChange={(e) => set("new_rate", e.target.value)} placeholder={r ? String(r.current.rate) : "9.5"} />
                </Field>
                <Field label="From" htmlFor="sim-rate-d">
                  <Input id="sim-rate-d" type="date" value={s.rate_effective} onChange={(e) => set("rate_effective", e.target.value)} />
                </Field>
              </div>
              <Field label="Lender response" htmlFor="sim-rate-pol">
                <Select id="sim-rate-pol" value={s.rate_change_policy} onChange={(e) => set("rate_change_policy", e.target.value as Scenario["rate_change_policy"])}>
                  <option value="adjust_tenure">Keep the EMI, change the tenure</option>
                  <option value="adjust_emi">Keep the tenure, change the EMI</option>
                </Select>
              </Field>
            </>
          )}

          {s.goal === "target" && (
            <>
              <Segmented
                label="Target type"
                value={s.target_kind}
                onChange={(v) => set("target_kind", v)}
                options={[
                  { value: "tenure", label: "In N months" },
                  { value: "date", label: "By a date" },
                ]}
              />
              {s.target_kind === "tenure" ? (
                <Field label="Finish in (months from now)" htmlFor="sim-tenure">
                  <Input id="sim-tenure" type="number" min={1} max={600} value={s.target_tenure} onChange={(e) => set("target_tenure", e.target.value)} placeholder="e.g. 84" />
                </Field>
              ) : (
                <Field label="Close the loan by" htmlFor="sim-date">
                  <Input id="sim-date" type="date" value={s.target_date} onChange={(e) => set("target_date", e.target.value)} />
                </Field>
              )}
            </>
          )}

          {(s.goal === "lump_sum" || (s.goal === "pay_more" && s.recurring_amount)) && (
            <Field label="Use the prepayment to" htmlFor="sim-mode">
              <Select id="sim-mode" value={s.prepayment_mode} onChange={(e) => set("prepayment_mode", e.target.value as Scenario["prepayment_mode"])}>
                <option value="reduce_tenure">Finish sooner (same EMI)</option>
                <option value="reduce_emi">Lower the EMI (same end date)</option>
              </Select>
            </Field>
          )}

          {inputError && <p className="text-[13px] text-ink-3">{inputError}</p>}
        </div>
      </Panel>

      <div className="grid grid-cols-1 min-w-0 content-start gap-5">
        {err ? (
          <Panel>
            <EmptyState icon={<AlertTriangle />} title="Can't simulate this">
              {err}
            </EmptyState>
          </Panel>
        ) : !r ? (
          sim.isPending ? (
            <Skeleton className="h-80" />
          ) : (
            <Panel>
              <EmptyState title="Set up a scenario">Fill in the left side; results update as you type.</EmptyState>
            </Panel>
          )
        ) : (
          <>
            <section
              aria-live="polite"
              className={cn("cloth @container rounded-lg p-5 text-cloth-ink transition-opacity sm:p-6", sim.isPending && "opacity-70")}
            >
              <h2 className="text-[13px] font-medium text-cloth-ink-2">
                {toNumber(r.interest_saved) >= 0 ? "Interest you'd save" : "Extra interest you'd pay"}
              </h2>
              <p className="mt-1 text-[clamp(1.25rem,10.5cqi,36px)] font-semibold leading-none tracking-[-0.02em]">
                <Amount value={Math.abs(toNumber(r.interest_saved))} decimals={0} />
              </p>
              <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-cloth-ink-2">
                {monthsSaved !== null && monthsSaved !== 0 && (
                  <span className="flex items-center gap-1 text-cloth-ink">
                    <ArrowDownRight className="size-3.5" aria-hidden />
                    {monthsSaved > 0 ? `${formatTenure(monthsSaved)} sooner` : `${formatTenure(-monthsSaved)} longer`}
                  </span>
                )}
                <span>Closes {formatDate(r.scenario.closure_date, "month")}</span>
                {emiChanged && (
                  <span>
                    EMI <Amount value={r.scenario.emi} decimals={0} className="text-cloth-ink" />
                  </span>
                )}
              </p>
            </section>

            <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
              <Panel>
                <PanelHeader title="Current plan vs scenario" as="h3" />
                <dl className="px-4 pb-3 pt-1 sm:px-5">
                  <Delta
                    label="Closure date"
                    before={formatDate(r.baseline.closure_date, "month")}
                    after={formatDate(r.scenario.closure_date, "month")}
                    good={monthsSaved === null || monthsSaved === 0 ? null : monthsSaved > 0}
                  />
                  <Delta
                    label="Instalment"
                    before={formatMoney(r.baseline.emi, { decimals: 0 })}
                    after={formatMoney(r.scenario.emi, { decimals: 0 })}
                    good={null}
                  />
                  <Delta
                    label="Remaining interest"
                    before={formatMoney(r.baseline.total_interest, { decimals: 0 })}
                    after={formatMoney(r.scenario.total_interest, { decimals: 0 })}
                    good={toNumber(r.interest_saved) === 0 ? null : toNumber(r.interest_saved) > 0}
                  />
                  <Delta
                    label="Total still to pay"
                    before={formatMoney(r.baseline.total_payment, { decimals: 0 })}
                    after={formatMoney(r.scenario.total_payment, { decimals: 0 })}
                    good={toNumber(r.payment_saved) === 0 ? null : toNumber(r.payment_saved) > 0}
                  />
                  <Delta label="Instalments left" before={String(r.baseline.instalments)} after={String(r.scenario.instalments)} good={null} />
                </dl>
                <p className="border-t border-rule px-4 py-3 text-xs text-ink-3 sm:px-5">
                  From today's balance of {formatMoney(r.current.outstanding_principal, { decimals: 0 })} at {formatRate(r.current.rate)}.
                </p>
              </Panel>
              <Panel>
                <PanelHeader title="Outstanding balance" as="h3" />
                <div className="px-2 pb-4 pt-2 sm:px-3">
                  <ComparePaths
                    aLabel="Current plan"
                    bLabel="Scenario"
                    data={r.balance_series.map((p) => ({ date: p.date, a: toNumber(p.baseline), b: toNumber(p.scenario) }))}
                  />
                </div>
              </Panel>
            </div>

            {[...new Set([...r.scenario.warnings])].map((w) => (
              <p key={w} className="flex items-center gap-2 rounded-lg border border-interest/40 bg-interest-soft px-4 py-3 text-sm text-ink">
                <AlertTriangle className="size-4 text-interest" aria-hidden /> {WARNING_TEXT[w] ?? w}
              </p>
            ))}

            {applicable && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rule bg-sheet px-4 py-3">
                <p className="text-sm text-ink-2">
                  Your lender agreed to the new EMI of <Amount value={r.scenario.emi} className="font-semibold text-ink" />?
                </p>
                <Button variant="secondary" onClick={() => setApplyOpen(true)}>
                  Update the loan's EMI
                </Button>
              </div>
            )}

            <ConfirmDialog
              open={applyOpen}
              onOpenChange={setApplyOpen}
              title="Change this loan's EMI?"
              description={
                <>
                  The loan's scheduled EMI becomes {formatMoney(r.scenario.emi)}. Projections are recalculated; payments you've already
                  recorded don't change. Only do this once your lender has confirmed the new amount.
                </>
              }
              confirmLabel="Update EMI"
              loading={apply.isPending}
              onConfirm={() =>
                apply.mutate({
                  emi_amount: r.scenario.emi,
                  ...(s.goal === "lump_sum" || s.recurring_amount ? { prepayment_policy: s.prepayment_mode } : {}),
                  confirm: true,
                })
              }
            />
          </>
        )}
      </div>
    </div>
  );
}
