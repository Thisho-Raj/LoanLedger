import * as React from "react";
import * as Slider from "@radix-ui/react-slider";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/api";
import { aggregateByYear } from "@/lib/aggregate";
import { formatTenure } from "@/lib/dates";
import { formatCompact, formatMoney, formatRate, toNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page";
import { Amount, SplitBar } from "@/components/money";
import { ComparePaths } from "@/components/charts";
import { EmptyState, Panel, PanelHeader, Skeleton } from "@/components/ui/feedback";
import { Input, Select } from "@/components/ui/input";
import { Segmented, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface SchedRow {
  index: number;
  date: string;
  opening: string;
  payment: string;
  interest: string;
  principal: string;
  closing: string;
  cumulative_interest: string;
}
interface LoanCalc {
  emi?: string;
  principal?: string;
  instalments: number;
  months?: number;
  final_payment?: string;
  first_payment?: string;
  last_payment?: string;
  total_interest: string;
  total_payment: string;
  schedule: SchedRow[];
}
interface InterestCalc {
  simple_interest: string;
  simple_total: string;
  compound_interest: string;
  compound_total: string;
  effective_annual_rate: string;
  yearly: { year: number; simple_total: string; compound_total: string }[];
  effective_rates: Record<string, string>;
}

/** Slider paired with a typed input; both edit the same value. */
function SliderField({
  id,
  label,
  value,
  onChange,
  min,
  max,
  step,
  format,
  suffix,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  suffix?: string;
}) {
  const [text, setText] = React.useState(String(value));
  React.useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Number(text.replace(/,/g, ""));
    if (Number.isFinite(n) && n >= 0) onChange(Math.min(Math.max(n, 0), max * 10));
    else setText(String(value));
  };
  return (
    <div className="grid grid-cols-1 gap-2.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-medium text-ink-2">
          {label}
        </label>
        <div className="relative w-40">
          <Input
            id={id}
            inputMode="decimal"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === "Enter" && commit()}
            className={cn("num h-8 text-right", suffix && (suffix.length > 2 ? "pr-[4.25rem]" : "pr-8"))}
          />
          {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-ink-3">{suffix}</span>}
        </div>
      </div>
      <Slider.Root
        className="relative flex h-5 touch-none select-none items-center"
        value={[Math.min(value, max)]}
        min={min}
        max={max}
        step={step}
        onValueChange={([v]) => onChange(v)}
        aria-label={label}
      >
        <Slider.Track className="relative h-1 grow rounded-full bg-rule">
          <Slider.Range className="absolute h-full rounded-full bg-stamp" />
        </Slider.Track>
        <Slider.Thumb
          aria-label={label}
          aria-valuetext={format(value)}
          className="touch-target block size-4 rounded-full border-2 border-stamp bg-sheet shadow-sheet transition-transform duration-150 hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stamp active:scale-95"
        />
      </Slider.Root>
      <div className="flex justify-between text-[11px] text-ink-3">
        <span>{format(min)}</span>
        <span>{format(max)}</span>
      </div>
    </div>
  );
}

function useCalc<T>(path: string, body: Record<string, unknown>, enabled = true) {
  const [debounced, setDebounced] = React.useState(body);
  const key = JSON.stringify(body);
  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(JSON.parse(key)), 250);
    return () => clearTimeout(t);
  }, [key]);
  return useQuery({
    queryKey: ["calc", path, debounced],
    queryFn: () => api.post<T>(path, debounced),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

function ResultPlate({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <section aria-live="polite" className="cloth @container rounded-lg p-5 text-cloth-ink sm:p-6">
      <h2 className="text-[13px] font-medium text-cloth-ink-2">{label}</h2>
      <p className="mt-1.5 text-[clamp(1.25rem,10.5cqi,38px)] font-semibold leading-none tracking-[-0.02em]">{value}</p>
      {sub && <div className="mt-3 text-[13px] text-cloth-ink-2">{sub}</div>}
    </section>
  );
}

function Breakdown({ data, principal }: { data: LoanCalc; principal: number }) {
  const [view, setView] = React.useState<"yearly" | "monthly">("yearly");
  const rows = data.schedule.map((r) => ({ ...r, closing_principal: r.closing, fees: 0 }));
  const years = aggregateByYear(rows);
  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <Panel>
        <PanelHeader title="Where the money goes" as="h3" />
        <div className="px-4 pb-4 pt-3 sm:px-5">
          <SplitBar principal={principal} interest={data.total_interest} />
        </div>
        <div className="px-2 pb-3 sm:px-3">
          <ComparePaths
            aLabel="Interest paid so far"
            bLabel="Balance"
            data={data.schedule.map((r) => ({
              date: r.date,
              a: toNumber(r.cumulative_interest),
              b: toNumber(r.closing),
            }))}
            height={200}
          />
        </div>
      </Panel>
      <Panel>
        <PanelHeader
          title="Repayment breakdown"
          as="h3"
          actions={
            <Segmented
              label="Breakdown period"
              value={view}
              onChange={setView}
              options={[
                { value: "yearly", label: "Yearly" },
                { value: "monthly", label: "Monthly" },
              ]}
            />
          }
        />
        <div className="mt-3 max-h-[420px] overflow-auto">
          <table className="passbook w-full min-w-[520px] text-sm">
            <thead className="sticky top-0">
              <tr className="border-y border-rule bg-sheet-2 text-left text-xs text-ink-3">
                <th className="px-4 py-2 font-medium sm:px-5">{view === "yearly" ? "Year" : "#"}</th>
                <th className="px-3 py-2 text-right font-medium">Paid</th>
                <th className="px-3 py-2 text-right font-medium">Interest</th>
                <th className="px-3 py-2 text-right font-medium">Principal</th>
                <th className="px-4 py-2 text-right font-medium sm:px-5">Balance</th>
              </tr>
            </thead>
            <tbody>
              {view === "yearly"
                ? years.map((y, i) => (
                    <tr key={y.year}>
                      <td className="num whitespace-nowrap px-4 py-2 sm:px-5">Year {i + 1}</td>
                      <td className="px-3 py-2 text-right"><Amount value={y.payment} decimals={0} /></td>
                      <td className="px-3 py-2 text-right text-interest"><Amount value={y.interest} decimals={0} /></td>
                      <td className="px-3 py-2 text-right text-principal"><Amount value={y.principal} decimals={0} /></td>
                      <td className="px-4 py-2 text-right sm:px-5"><Amount value={y.closing_principal} decimals={0} /></td>
                    </tr>
                  ))
                : data.schedule.map((r) => (
                    <tr key={r.index}>
                      <td className="num px-4 py-2 text-ink-3 sm:px-5">{r.index}</td>
                      <td className="px-3 py-2 text-right"><Amount value={r.payment} /></td>
                      <td className="px-3 py-2 text-right text-interest"><Amount value={r.interest} /></td>
                      <td className="px-3 py-2 text-right text-principal"><Amount value={r.principal} /></td>
                      <td className="px-4 py-2 text-right sm:px-5"><Amount value={r.closing} /></td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

const money = (v: number) => formatCompact(v);

function EmiTab() {
  const [p, setP] = React.useState(2500000);
  const [r, setR] = React.useState(8.75);
  const [n, setN] = React.useState(240);
  const [method, setMethod] = React.useState<"fixed_emi" | "equal_principal" | "flat">("fixed_emi");
  const q = useCalc<LoanCalc>("/calculator/emi", {
    principal: p.toFixed(2),
    annual_rate: String(r),
    tenure_months: Math.round(n),
    interest_method: method === "flat" ? "flat" : "reducing_balance",
    repayment_method: method === "equal_principal" ? "equal_principal" : "fixed_emi",
  }, p > 0 && n >= 1);
  const d = q.data;
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
      <Panel className="self-start">
        <div className="grid grid-cols-1 gap-6 p-4 sm:p-5">
          <SliderField id="emi-p" label="Loan amount" value={p} onChange={setP} min={10000} max={20000000} step={10000} format={money} suffix="₹" />
          <SliderField id="emi-r" label="Interest rate" value={r} onChange={setR} min={0} max={30} step={0.05} format={(v) => `${v}%`} suffix="% p.a." />
          <SliderField id="emi-n" label="Tenure" value={n} onChange={setN} min={6} max={360} step={6} format={(v) => formatTenure(v)} suffix="months" />
          <label className="grid grid-cols-1 gap-1.5 text-[13px] font-medium text-ink-2">
            Repayment type
            <Select value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
              <option value="fixed_emi">Fixed EMI (reducing balance)</option>
              <option value="equal_principal">Equal principal (falling instalments)</option>
              <option value="flat">Flat rate</option>
            </Select>
          </label>
        </div>
      </Panel>
      <div className="grid grid-cols-1 min-w-0 content-start gap-5">
        {q.error ? (
          <Panel><EmptyState title="Can't calculate this">{(q.error as ApiError).message}</EmptyState></Panel>
        ) : !d ? (
          <Skeleton className="h-40" />
        ) : (
          <>
            <ResultPlate
              label={method === "equal_principal" ? "First instalment" : "Monthly EMI"}
              value={<Amount value={d.emi} />}
              sub={
                <span className="flex flex-wrap gap-x-5 gap-y-1">
                  <span>Interest <span className="num text-cloth-ink">{formatMoney(d.total_interest, { decimals: 0 })}</span></span>
                  <span>Total repaid <span className="num text-cloth-ink">{formatMoney(d.total_payment, { decimals: 0 })}</span></span>
                  {method === "equal_principal" && d.last_payment && (
                    <span>Last instalment <span className="num text-cloth-ink">{formatMoney(d.last_payment)}</span></span>
                  )}
                  {method === "flat" && <span>Flat {formatRate(r)} is costlier than it looks: compare with reducing balance.</span>}
                </span>
              }
            />
            <Breakdown data={d} principal={p} />
          </>
        )}
      </div>
    </div>
  );
}

function TenureTab() {
  const [p, setP] = React.useState(1500000);
  const [r, setR] = React.useState(9.25);
  const [a, setA] = React.useState(25000);
  const q = useCalc<LoanCalc>("/calculator/tenure", { principal: p.toFixed(2), annual_rate: String(r), payment: a.toFixed(2) }, p > 0 && a > 0);
  const d = q.data;
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
      <Panel className="self-start">
        <div className="grid grid-cols-1 gap-6 p-4 sm:p-5">
          <SliderField id="t-p" label="Loan amount" value={p} onChange={setP} min={10000} max={20000000} step={10000} format={money} suffix="₹" />
          <SliderField id="t-r" label="Interest rate" value={r} onChange={setR} min={0} max={30} step={0.05} format={(v) => `${v}%`} suffix="% p.a." />
          <SliderField id="t-a" label="Monthly payment" value={a} onChange={setA} min={1000} max={500000} step={500} format={money} suffix="₹" />
        </div>
      </Panel>
      <div className="grid grid-cols-1 min-w-0 content-start gap-5">
        {q.error ? (
          <Panel><EmptyState title="This payment never repays the loan">{(q.error as ApiError).message}. Raise the monthly payment.</EmptyState></Panel>
        ) : !d ? (
          <Skeleton className="h-40" />
        ) : (
          <>
            <ResultPlate
              label="Time to repay"
              value={formatTenure(d.months ?? d.instalments)}
              sub={
                <span className="flex flex-wrap gap-x-5 gap-y-1">
                  <span>{d.instalments} payments</span>
                  <span>Final payment <span className="num text-cloth-ink">{formatMoney(d.final_payment)}</span></span>
                  <span>Interest <span className="num text-cloth-ink">{formatMoney(d.total_interest, { decimals: 0 })}</span></span>
                </span>
              }
            />
            <Breakdown data={d} principal={p} />
          </>
        )}
      </div>
    </div>
  );
}

function AffordTab() {
  const [a, setA] = React.useState(30000);
  const [r, setR] = React.useState(8.5);
  const [n, setN] = React.useState(180);
  const q = useCalc<LoanCalc>("/calculator/affordability", { payment: a.toFixed(2), annual_rate: String(r), tenure_months: Math.round(n) }, a > 0 && n >= 1);
  const d = q.data;
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
      <Panel className="self-start">
        <div className="grid grid-cols-1 gap-6 p-4 sm:p-5">
          <SliderField id="a-a" label="EMI you can afford" value={a} onChange={setA} min={1000} max={500000} step={500} format={money} suffix="₹" />
          <SliderField id="a-r" label="Interest rate" value={r} onChange={setR} min={0} max={30} step={0.05} format={(v) => `${v}%`} suffix="% p.a." />
          <SliderField id="a-n" label="Tenure" value={n} onChange={setN} min={6} max={360} step={6} format={(v) => formatTenure(v)} suffix="months" />
        </div>
      </Panel>
      <div className="grid grid-cols-1 min-w-0 content-start gap-5">
        {q.error ? (
          <Panel><EmptyState title="Can't calculate this">{(q.error as ApiError).message}</EmptyState></Panel>
        ) : !d ? (
          <Skeleton className="h-40" />
        ) : (
          <>
            <ResultPlate
              label="You can borrow up to"
              value={<Amount value={d.principal} decimals={0} />}
              sub={
                <span className="flex flex-wrap gap-x-5 gap-y-1">
                  <span>Interest <span className="num text-cloth-ink">{formatMoney(d.total_interest, { decimals: 0 })}</span></span>
                  <span>Total repaid <span className="num text-cloth-ink">{formatMoney(d.total_payment, { decimals: 0 })}</span></span>
                </span>
              }
            />
            <Breakdown data={d} principal={toNumber(d.principal)} />
          </>
        )}
      </div>
    </div>
  );
}

const COMPOUNDING_LABELS: Record<string, string> = {
  yearly: "Yearly",
  half_yearly: "Half-yearly",
  quarterly: "Quarterly",
  monthly: "Monthly",
  daily: "Daily",
  continuous: "Continuous",
};

function InterestTab() {
  const [p, setP] = React.useState(500000);
  const [r, setR] = React.useState(10);
  const [y, setY] = React.useState(5);
  const [c, setC] = React.useState("quarterly");
  const q = useCalc<InterestCalc>("/calculator/interest", { principal: p.toFixed(2), annual_rate: String(r), years: String(y), compounding: c }, p > 0 && y > 0);
  const d = q.data;
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
      <Panel className="self-start">
        <div className="grid grid-cols-1 gap-6 p-4 sm:p-5">
          <SliderField id="i-p" label="Principal" value={p} onChange={setP} min={1000} max={10000000} step={1000} format={money} suffix="₹" />
          <SliderField id="i-r" label="Annual rate" value={r} onChange={setR} min={0} max={30} step={0.05} format={(v) => `${v}%`} suffix="%" />
          <SliderField id="i-y" label="Period" value={y} onChange={setY} min={0.5} max={30} step={0.5} format={(v) => `${v} yrs`} suffix="years" />
          <label className="grid grid-cols-1 gap-1.5 text-[13px] font-medium text-ink-2">
            Compounding
            <Select value={c} onChange={(e) => setC(e.target.value)}>
              {Object.entries(COMPOUNDING_LABELS).map(([k, l]) => (
                <option key={k} value={k}>{l}</option>
              ))}
            </Select>
          </label>
        </div>
      </Panel>
      <div className="grid grid-cols-1 min-w-0 content-start gap-5">
        {!d ? (
          <Skeleton className="h-40" />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <ResultPlate label="Compound interest" value={<Amount value={d.compound_interest} decimals={0} />} sub={<>Grows to <span className="num text-cloth-ink">{formatMoney(d.compound_total, { decimals: 0 })}</span></>} />
              <Panel className="@container p-5 sm:p-6">
                <h2 className="text-[13px] font-medium text-ink-3">Simple interest</h2>
                <p className="mt-1.5 text-[clamp(1.25rem,10.5cqi,30px)] font-semibold leading-none tracking-[-0.02em]"><Amount value={d.simple_interest} decimals={0} /></p>
                <p className="mt-3 text-[13px] text-ink-3">
                  Compounding adds <span className="num font-medium text-interest">{formatMoney(toNumber(d.compound_interest) - toNumber(d.simple_interest), { decimals: 0 })}</span>
                </p>
              </Panel>
            </div>
            <Panel>
              <PanelHeader title="Effective annual rate" description={`What ${formatRate(r)} nominal really costs, by compounding frequency`} as="h3" />
              <dl className="grid grid-cols-2 gap-px bg-rule p-px sm:grid-cols-3">
                {Object.entries(d.effective_rates).map(([k, v]) => (
                  <div key={k} className={cn("bg-sheet px-4 py-3", k === c && "bg-stamp-soft")}>
                    <dt className="text-xs text-ink-3">{COMPOUNDING_LABELS[k]}</dt>
                    <dd className="num text-base font-semibold text-ink">{toNumber(v).toFixed(3)}%</dd>
                  </div>
                ))}
              </dl>
            </Panel>
            {d.yearly.length > 0 && (
              <Panel>
                <PanelHeader title="Year by year" as="h3" />
                <div className="mt-3 overflow-x-auto">
                  <table className="passbook w-full min-w-[420px] text-sm">
                    <thead>
                      <tr className="border-y border-rule bg-sheet-2 text-left text-xs text-ink-3">
                        <th className="px-4 py-2 font-medium sm:px-5">Year</th>
                        <th className="px-3 py-2 text-right font-medium">Simple total</th>
                        <th className="px-4 py-2 text-right font-medium sm:px-5">Compound total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.yearly.map((row) => (
                        <tr key={row.year}>
                          <td className="num px-4 py-2 sm:px-5">{row.year}</td>
                          <td className="px-3 py-2 text-right"><Amount value={row.simple_total} decimals={0} /></td>
                          <td className="px-4 py-2 text-right font-medium sm:px-5"><Amount value={row.compound_total} decimals={0} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function CalculatorPage() {
  return (
    <>
      <PageHeader title="Loan Calculator" description="Try numbers without creating a loan. Nothing here is saved." />
      <Tabs defaultValue="emi">
        <TabsList aria-label="Calculator type">
          <TabsTrigger value="emi">EMI</TabsTrigger>
          <TabsTrigger value="tenure">Tenure</TabsTrigger>
          <TabsTrigger value="afford">How much can I borrow</TabsTrigger>
          <TabsTrigger value="interest">Simple vs compound</TabsTrigger>
        </TabsList>
        <TabsContent value="emi"><EmiTab /></TabsContent>
        <TabsContent value="tenure"><TenureTab /></TabsContent>
        <TabsContent value="afford"><AffordTab /></TabsContent>
        <TabsContent value="interest"><InterestTab /></TabsContent>
      </Tabs>
    </>
  );
}
