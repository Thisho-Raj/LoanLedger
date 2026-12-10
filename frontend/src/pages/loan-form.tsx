import * as React from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { ArrowLeft, ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { ApiError, api } from "@/lib/api";
import { addMonthsISO } from "@/lib/dates";
import { formatMoney, todayISO, toNumber } from "@/lib/format";
import { CATEGORY_LABELS, FREQ_LABELS, METHOD_LABELS, REPAY_METHOD_LABELS } from "@/lib/labels";
import type { LoanDetail } from "@/lib/types";
import { useInvalidateLedger, useLoan } from "@/hooks/queries";
import { PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Input, MoneyInput, Select, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Panel, PanelHeader, Skeleton, ErrorState } from "@/components/ui/feedback";
import { Switch } from "@/components/ui/misc";

const moneyRe = /^\d{1,12}(\.\d{1,2})?$/;
const reqMoney = (msg = "Enter an amount") =>
  z.string().trim().min(1, msg).regex(moneyRe, "Use a number with up to 2 decimals");
const optMoney = z.string().trim().refine((v) => v === "" || moneyRe.test(v), "Use a number with up to 2 decimals");
const intIn = (min: number, max: number, label: string) =>
  z.coerce.number({ message: `Enter ${label}` }).int(`${label} must be a whole number`).min(min, `Minimum is ${min}`).max(max, `Maximum is ${max}`);

const schema = z
  .object({
    name: z.string().trim().min(1, "Give the loan a name").max(120),
    category: z.enum(["education", "personal", "home", "vehicle", "business", "custom"]),
    custom_category: z.string().max(60),
    lender_name: z.string().max(200),
    original_principal: reqMoney("Enter the sanctioned amount").refine((v) => toNumber(v) > 0, "Must be more than zero"),
    notes: z.string().max(5000),
    annual_rate: z
      .string()
      .trim()
      .min(1, "Enter the annual rate")
      .regex(/^\d{1,3}(\.\d{1,4})?$/, "Use a rate like 9.25")
      .refine((v) => toNumber(v) <= 100, "Rate can't exceed 100%"),
    rate_type: z.enum(["fixed", "floating"]),
    interest_method: z.enum(["reducing_balance", "flat", "simple", "compound"]),
    accrual_basis: z.enum(["daily", "monthly"]),
    day_count: z.enum(["act_365", "act_act", "act_360"]),
    compounding_frequency: z.string(),
    repayment_method: z.enum(["fixed_emi", "equal_principal", "custom"]),
    repayment_frequency: z.enum(["monthly", "quarterly", "half_yearly", "yearly", "fortnightly", "weekly"]),
    tenure_months: intIn(1, 600, "the tenure"),
    emi_amount: optMoney,
    repayment_start_date: z.string().min(1, "Pick the first EMI date"),
    moratorium_months: intIn(0, 120, "the moratorium"),
    moratorium_interest: z.enum(["accrue", "capitalize", "pay"]),
    capitalize_unpaid_interest: z.boolean(),
    capitalization_frequency: z.string(),
    payment_allocation_order: z.array(z.enum(["fees", "interest", "principal"])),
    prepayment_policy: z.enum(["reduce_tenure", "reduce_emi"]),
    rate_change_policy: z.enum(["adjust_tenure", "adjust_emi"]),
    grace_days: intIn(0, 60, "grace days"),
    processing_fee: optMoney,
    other_charges: optMoney,
    imported: z.boolean(),
    opening_balance_date: z.string(),
    opening_principal: optMoney,
    opening_unpaid_interest: optMoney,
    opening_principal_repaid: optMoney,
    opening_interest_paid: optMoney,
    disbursements: z.array(z.object({ disbursement_date: z.string().min(1, "Pick a date"), amount: reqMoney(), reference: z.string().max(100) })),
  })
  .superRefine((v, ctx) => {
    if (v.repayment_method === "custom" && !v.emi_amount)
      ctx.addIssue({ code: "custom", path: ["emi_amount"], message: "Custom repayment needs an instalment amount" });
    if (v.interest_method === "flat" && v.repayment_method === "equal_principal")
      ctx.addIssue({ code: "custom", path: ["repayment_method"], message: "Flat-rate loans use fixed or custom instalments" });
    if (v.imported) {
      if (!v.opening_balance_date) ctx.addIssue({ code: "custom", path: ["opening_balance_date"], message: "Pick the statement date" });
      else if (v.opening_balance_date > todayISO())
        ctx.addIssue({ code: "custom", path: ["opening_balance_date"], message: "This date can't be in the future" });
      if (!v.opening_principal) ctx.addIssue({ code: "custom", path: ["opening_principal"], message: "Enter the outstanding principal" });
    } else if (v.disbursements.length === 0) {
      ctx.addIssue({ code: "custom", path: ["disbursements"], message: "Add at least one disbursement" });
    }
    const total = v.disbursements.reduce((a, d) => a + toNumber(d.amount), 0);
    if (total > toNumber(v.original_principal) + 0.001)
      ctx.addIssue({ code: "custom", path: ["disbursements"], message: `Disbursements (${formatMoney(total)}) exceed the sanctioned amount` });
    const first = v.disbursements.map((d) => d.disbursement_date).sort()[0];
    if (first && v.repayment_start_date && v.repayment_start_date < first)
      ctx.addIssue({ code: "custom", path: ["repayment_start_date"], message: "Repayments can't start before the first disbursement" });
  });

type Values = z.input<typeof schema>;

function fromLoan(l: LoanDetail): Values {
  const c = l.config;
  const s = (x: string | null | undefined) => (x ?? "") as string;
  return {
    name: l.name,
    category: l.category,
    custom_category: s(l.custom_category),
    lender_name: l.lender_name,
    original_principal: l.original_principal,
    notes: l.notes,
    annual_rate: c.annual_rate,
    rate_type: c.rate_type,
    interest_method: c.interest_method,
    accrual_basis: c.accrual_basis,
    day_count: c.day_count,
    compounding_frequency: s(c.compounding_frequency),
    repayment_method: c.repayment_method,
    repayment_frequency: c.repayment_frequency,
    tenure_months: c.tenure_months,
    emi_amount: s(c.emi_amount),
    repayment_start_date: c.repayment_start_date,
    moratorium_months: c.moratorium_months,
    moratorium_interest: c.moratorium_interest,
    capitalize_unpaid_interest: c.capitalize_unpaid_interest,
    capitalization_frequency: s(c.capitalization_frequency),
    payment_allocation_order: c.payment_allocation_order,
    prepayment_policy: c.prepayment_policy,
    rate_change_policy: c.rate_change_policy,
    grace_days: c.grace_days,
    processing_fee: toNumber(c.processing_fee) ? c.processing_fee : "",
    other_charges: toNumber(c.other_charges) ? c.other_charges : "",
    imported: !!c.opening_balance_date,
    opening_balance_date: s(c.opening_balance_date),
    opening_principal: s(c.opening_principal),
    opening_unpaid_interest: s(c.opening_unpaid_interest),
    opening_principal_repaid: s(c.opening_principal_repaid),
    opening_interest_paid: s(c.opening_interest_paid),
    disbursements: [],
  };
}

function defaults(imported: boolean): Values {
  const t = todayISO();
  return {
    name: "",
    category: "personal",
    custom_category: "",
    lender_name: "",
    original_principal: "",
    notes: "",
    annual_rate: "",
    rate_type: "fixed",
    interest_method: "reducing_balance",
    accrual_basis: "monthly",
    day_count: "act_365",
    compounding_frequency: "",
    repayment_method: "fixed_emi",
    repayment_frequency: "monthly",
    tenure_months: 60,
    emi_amount: "",
    repayment_start_date: addMonthsISO(t, 1),
    moratorium_months: 0,
    moratorium_interest: "accrue",
    capitalize_unpaid_interest: false,
    capitalization_frequency: "",
    payment_allocation_order: ["fees", "interest", "principal"],
    prepayment_policy: "reduce_tenure",
    rate_change_policy: "adjust_tenure",
    grace_days: 0,
    processing_fee: "",
    other_charges: "",
    imported,
    opening_balance_date: imported ? t : "",
    opening_principal: "",
    opening_unpaid_interest: "",
    opening_principal_repaid: "",
    opening_interest_paid: "",
    disbursements: imported ? [] : [{ disbursement_date: t, amount: "", reference: "" }],
  };
}

function toPayload(v: z.output<typeof schema>, editing: boolean) {
  const n = (x: string) => (x === "" ? null : x);
  const config = {
    annual_rate: v.annual_rate,
    rate_type: v.rate_type,
    interest_method: v.interest_method,
    accrual_basis: v.accrual_basis,
    day_count: v.day_count,
    compounding_frequency: v.interest_method === "compound" ? n(v.compounding_frequency) : null,
    repayment_method: v.repayment_method,
    repayment_frequency: v.repayment_frequency,
    tenure_months: v.tenure_months,
    emi_amount: n(v.emi_amount),
    repayment_start_date: v.repayment_start_date,
    emi_due_day: Number(v.repayment_start_date.slice(8, 10)),
    moratorium_months: v.moratorium_months,
    moratorium_interest: v.moratorium_interest,
    capitalize_unpaid_interest: v.interest_method === "reducing_balance" && v.capitalize_unpaid_interest,
    capitalization_frequency: v.capitalize_unpaid_interest ? n(v.capitalization_frequency) : null,
    payment_allocation_order: v.payment_allocation_order,
    prepayment_policy: v.prepayment_policy,
    rate_change_policy: v.rate_change_policy,
    grace_days: v.grace_days,
    processing_fee: v.processing_fee || "0",
    other_charges: v.other_charges || "0",
    opening_balance_date: v.imported ? v.opening_balance_date : null,
    opening_principal: v.imported ? v.opening_principal : null,
    opening_unpaid_interest: v.imported ? v.opening_unpaid_interest || "0" : null,
    opening_principal_repaid: v.imported ? n(v.opening_principal_repaid) : null,
    opening_interest_paid: v.imported ? n(v.opening_interest_paid) : null,
  };
  const base = {
    name: v.name,
    category: v.category,
    custom_category: v.category === "custom" ? v.custom_category || null : null,
    lender_name: v.lender_name,
    original_principal: v.original_principal,
    notes: v.notes,
    config,
  };
  return editing ? base : { ...base, disbursements: v.disbursements.map((d) => ({ ...d, notes: "" })) };
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Panel>
      <PanelHeader title={title} description={description} />
      <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 sm:p-5">{children}</div>
    </Panel>
  );
}

const BUCKET_LABEL = { fees: "Fees & penalties", interest: "Interest", principal: "Principal" } as const;

export default function LoanFormPage() {
  const { id } = useParams();
  const editing = !!id;
  const [params] = useSearchParams();
  const loan = useLoan(id);
  if (editing && loan.isPending) return <Skeleton className="h-96" />;
  if (editing && loan.isError) return <ErrorState error={loan.error} onRetry={() => loan.refetch()} />;
  return <LoanFormInner initial={editing ? fromLoan(loan.data!) : defaults(params.get("import") === "1")} loanId={id} />;
}

function LoanFormInner({ initial, loanId }: { initial: Values; loanId?: string }) {
  const editing = !!loanId;
  const navigate = useNavigate();
  const invalidate = useInvalidateLedger();
  const form = useForm<Values, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema), defaultValues: initial, mode: "onTouched" });
  const { register, control, handleSubmit, setValue, formState } = form;
  const err = formState.errors;
  const disb = useFieldArray({ control, name: "disbursements" });
  const v = useWatch({ control }) as Values;
  const [serverError, setServerError] = React.useState<string | null>(null);

  const onSubmit = async (vals: z.output<typeof schema>) => {
    setServerError(null);
    try {
      const body = toPayload(vals, editing);
      const res = editing
        ? await api.put<LoanDetail>(`/loans/${loanId}`, body)
        : await api.post<LoanDetail>("/loans", body);
      await invalidate();
      toast.success(editing ? "Loan updated" : "Loan added", {
        description: editing ? "The ledger and projections were recalculated." : `Scheduled EMI ${formatMoney(res.metrics.scheduled_emi)}.`,
      });
      navigate(`/loans/${res.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors.length) {
        for (const fe of e.fieldErrors) {
          const key = fe.field.replace(/^config\./, "") as keyof Values;
          form.setError(key, { message: fe.message });
        }
      }
      setServerError(e instanceof Error ? e.message : "Couldn't save the loan");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const order = v.payment_allocation_order ?? [];
  const move = (i: number, d: -1 | 1) => {
    const next = [...order];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setValue("payment_allocation_order", next, { shouldDirty: true });
  };
  const disbTotal = (v.disbursements ?? []).reduce((a, d) => a + toNumber(d?.amount), 0);

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <PageHeader
        back={
          <Link to={editing ? `/loans/${loanId}` : "/loans"} className="touch-target mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-ink">
            <ArrowLeft className="size-3.5" /> {editing ? "Back to loan" : "My Loans"}
          </Link>
        }
        title={editing ? `Edit ${initial.name}` : v.imported ? "Import an existing loan" : "Add a loan"}
        description={
          editing
            ? "Changing terms recalculates every balance from the ledger. Past payments are kept as recorded."
            : v.imported
              ? "Start from the outstanding balance on a recent statement. Payments after that date build the rest."
              : "Enter the terms from your sanction letter. You can refine any of these later."
        }
        actions={
          <>
            <Button type="button" variant="secondary" onClick={() => navigate(-1)}>
              Cancel
            </Button>
            <Button type="submit" loading={formState.isSubmitting}>
              {editing ? "Save changes" : "Save loan"}
            </Button>
          </>
        }
      />

      {serverError && (
        <p role="alert" className="mb-5 rounded-lg border border-overdue/30 bg-overdue-soft px-4 py-3 text-sm text-overdue">
          {serverError}
        </p>
      )}

      <div className="grid grid-cols-1 gap-5">
        <Section title="The loan">
          <Field label="Loan name" htmlFor="name" error={err.name?.message} className="sm:col-span-2">
            <Input id="name" placeholder="e.g. Home loan — Whitefield flat" aria-invalid={!!err.name} {...register("name")} />
          </Field>
          <Field label="Category" htmlFor="category">
            <Select id="category" {...register("category")}>
              {Object.entries(CATEGORY_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          {v.category === "custom" ? (
            <Field label="Custom category" htmlFor="custom_category">
              <Input id="custom_category" {...register("custom_category")} />
            </Field>
          ) : (
            <div className="hidden sm:block" />
          )}
          <Field label="Bank or lender" htmlFor="lender_name" optional>
            <Input id="lender_name" {...register("lender_name")} />
          </Field>
          <Field label="Sanctioned principal" htmlFor="original_principal" error={err.original_principal?.message}>
            <MoneyInput id="original_principal" aria-invalid={!!err.original_principal} {...register("original_principal")} />
          </Field>
          <Field label="Notes" htmlFor="notes" optional className="sm:col-span-2">
            <Textarea id="notes" rows={2} {...register("notes")} />
          </Field>
        </Section>

        {!editing && (
          <Panel>
            <PanelHeader
              title="How the loan started"
              description={
                v.imported
                  ? "Use a statement balance when you don't have every payment since the loan began."
                  : "Each amount the lender released. Education loans often come in several tranches."
              }
              actions={
                <label className="flex items-center gap-2 text-[13px] text-ink-2">
                  <Switch checked={!!v.imported} onCheckedChange={(c) => setValue("imported", c)} />
                  Start from a statement balance
                </label>
              }
            />
            <div className="p-4 sm:p-5">
              {v.imported ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Statement date" htmlFor="opening_balance_date" error={err.opening_balance_date?.message}>
                    <Input id="opening_balance_date" type="date" max={todayISO()} {...register("opening_balance_date")} />
                  </Field>
                  <Field label="Outstanding principal on that date" htmlFor="opening_principal" error={err.opening_principal?.message}>
                    <MoneyInput id="opening_principal" {...register("opening_principal")} />
                  </Field>
                  <Field label="Unpaid interest on that date" htmlFor="opening_unpaid_interest" optional error={err.opening_unpaid_interest?.message}>
                    <MoneyInput id="opening_unpaid_interest" {...register("opening_unpaid_interest")} />
                  </Field>
                  <div className="hidden sm:block" />
                  <Field label="Principal repaid before then" htmlFor="opening_principal_repaid" optional hint="For lifetime totals only">
                    <MoneyInput id="opening_principal_repaid" {...register("opening_principal_repaid")} />
                  </Field>
                  <Field label="Interest paid before then" htmlFor="opening_interest_paid" optional hint="For lifetime totals only">
                    <MoneyInput id="opening_interest_paid" {...register("opening_interest_paid")} />
                  </Field>
                </div>
              ) : null}
              <div className={v.imported ? "mt-6 border-t border-rule pt-5" : ""}>
                {v.imported && <p className="mb-3 text-[13px] font-medium text-ink">Future tranches still to be released (optional)</p>}
                <div className="grid grid-cols-1 gap-3">
                  {disb.fields.map((f, i) => (
                    <div key={f.id} className="grid grid-cols-[1fr_1fr_auto] items-end gap-3 sm:grid-cols-[180px_1fr_1fr_auto]">
                      <Field label="Date" htmlFor={`d-date-${i}`} error={err.disbursements?.[i]?.disbursement_date?.message}>
                        <Input id={`d-date-${i}`} type="date" {...register(`disbursements.${i}.disbursement_date`)} />
                      </Field>
                      <Field label="Amount" htmlFor={`d-amt-${i}`} error={err.disbursements?.[i]?.amount?.message}>
                        <MoneyInput id={`d-amt-${i}`} {...register(`disbursements.${i}.amount`)} />
                      </Field>
                      <Field label="Reference" htmlFor={`d-ref-${i}`} optional className="max-sm:hidden">
                        <Input id={`d-ref-${i}`} {...register(`disbursements.${i}.reference`)} />
                      </Field>
                      <Button type="button" variant="ghost" size="icon" onClick={() => disb.remove(i)} aria-label={`Remove disbursement ${i + 1}`}>
                        <Trash2 />
                      </Button>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => disb.append({ disbursement_date: todayISO(), amount: "", reference: "" })}
                  >
                    <Plus /> Add disbursement
                  </Button>
                  {disb.fields.length > 0 && (
                    <p className="num text-[13px] text-ink-3">
                      {formatMoney(disbTotal)} of {formatMoney(v.original_principal)} sanctioned
                    </p>
                  )}
                </div>
                {err.disbursements?.message && (
                  <p role="alert" className="mt-2 text-xs text-overdue">
                    {err.disbursements.message}
                  </p>
                )}
                {err.disbursements?.root?.message && (
                  <p role="alert" className="mt-2 text-xs text-overdue">
                    {err.disbursements.root.message}
                  </p>
                )}
              </div>
            </div>
          </Panel>
        )}

        <Section title="Interest" description="How the lender charges interest.">
          <Field label="Annual interest rate (%)" htmlFor="annual_rate" error={err.annual_rate?.message} hint={editing ? "The starting rate. Record later changes under Rate history." : undefined}>
            <Input id="annual_rate" inputMode="decimal" placeholder="e.g. 9.25" aria-invalid={!!err.annual_rate} {...register("annual_rate")} />
          </Field>
          <Field label="Rate type" htmlFor="rate_type">
            <Select id="rate_type" {...register("rate_type")}>
              <option value="fixed">Fixed</option>
              <option value="floating">Floating</option>
            </Select>
          </Field>
          <Field label="Interest method" htmlFor="interest_method" hint={
            v.interest_method === "flat" ? "Charged on the full amount borrowed for the whole tenure." :
            v.interest_method === "compound" ? "Unpaid interest is added to principal each compounding period." :
            v.interest_method === "simple" ? "Charged daily on principal only; never compounds." :
            "Charged on what you still owe. Most bank loans work this way."
          }>
            <Select id="interest_method" {...register("interest_method")}>
              {Object.entries(METHOD_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Interest calculated" htmlFor="accrual_basis" hint={v.accrual_basis === "daily" ? "On the daily balance, like most education loans." : "Once per instalment period, like most home and car loans."}>
            <Select id="accrual_basis" disabled={v.interest_method === "simple"} {...register("accrual_basis")}>
              <option value="monthly">Per instalment period</option>
              <option value="daily">Daily</option>
            </Select>
          </Field>
          {(v.accrual_basis === "daily" || v.interest_method === "simple") && (
            <Field label="Day count" htmlFor="day_count">
              <Select id="day_count" {...register("day_count")}>
                <option value="act_365">Actual / 365</option>
                <option value="act_act">Actual / actual (leap years)</option>
                <option value="act_360">Actual / 360</option>
              </Select>
            </Field>
          )}
          {v.interest_method === "compound" && (
            <Field label="Compounding" htmlFor="compounding_frequency">
              <Select id="compounding_frequency" {...register("compounding_frequency")}>
                <option value="">Every instalment period</option>
                {["monthly", "quarterly", "half_yearly", "yearly"].map((f) => (
                  <option key={f} value={f}>
                    {FREQ_LABELS[f]}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </Section>

        <Section title="Repayment" description="When and how you pay it back.">
          <Field label="Repayment type" htmlFor="repayment_method" error={err.repayment_method?.message}>
            <Select id="repayment_method" {...register("repayment_method")}>
              {Object.entries(REPAY_METHOD_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Frequency" htmlFor="repayment_frequency">
            <Select id="repayment_frequency" {...register("repayment_frequency")}>
              {Object.entries(FREQ_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Tenure (months)" htmlFor="tenure_months" error={err.tenure_months?.message} hint="Repayment period, not counting any moratorium.">
            <Input id="tenure_months" type="number" min={1} max={600} {...register("tenure_months")} />
          </Field>
          <Field
            label={v.repayment_method === "custom" ? "Instalment amount" : "EMI from your lender"}
            htmlFor="emi_amount"
            optional={v.repayment_method !== "custom"}
            error={err.emi_amount?.message}
            hint={v.repayment_method === "custom" ? undefined : "Leave empty to calculate it. Enter the bank's figure if it differs."}
          >
            <MoneyInput id="emi_amount" {...register("emi_amount")} />
          </Field>
          <Field label="First EMI date" htmlFor="repayment_start_date" error={err.repayment_start_date?.message} hint="Later EMIs fall on the same day each period.">
            <Input id="repayment_start_date" type="date" {...register("repayment_start_date")} />
          </Field>
          <Field label="Grace period (days)" htmlFor="grace_days" error={err.grace_days?.message} hint="Days after the due date before an instalment counts as late.">
            <Input id="grace_days" type="number" min={0} max={60} {...register("grace_days")} />
          </Field>
        </Section>

        <Section title="Moratorium" description="A period after disbursement with no EMIs, common on education loans.">
          <Field label="Moratorium (months)" htmlFor="moratorium_months" error={err.moratorium_months?.message}>
            <Input id="moratorium_months" type="number" min={0} max={120} {...register("moratorium_months")} />
          </Field>
          <Field label="Interest during the moratorium" htmlFor="moratorium_interest">
            <Select id="moratorium_interest" disabled={!Number(v.moratorium_months)} {...register("moratorium_interest")}>
              <option value="accrue">Builds up, paid off later</option>
              <option value="capitalize">Added to principal when it ends</option>
              <option value="pay">Paid monthly (interest only)</option>
            </Select>
          </Field>
        </Section>

        <Section title="Fees and lender rules" description="Upfront charges and how the lender applies your payments.">
          <Field label="Processing fee" htmlFor="processing_fee" optional error={err.processing_fee?.message}>
            <MoneyInput id="processing_fee" {...register("processing_fee")} />
          </Field>
          <Field label="Other upfront charges" htmlFor="other_charges" optional error={err.other_charges?.message}>
            <MoneyInput id="other_charges" {...register("other_charges")} />
          </Field>
          <div className="grid grid-cols-1 gap-1.5 sm:col-span-2">
            <p className="text-[13px] font-medium text-ink-2">Payments are applied to</p>
            <ol className="grid grid-cols-1 gap-1.5 sm:max-w-md">
              {order.map((b, i) => (
                <li key={b} className="flex items-center gap-2 rounded-md border border-rule bg-sheet-2/60 px-3 py-1.5 text-sm">
                  <span className="num w-4 text-ink-3">{i + 1}</span>
                  <span className="flex-1">{BUCKET_LABEL[b]}</span>
                  <Button type="button" variant="ghost" size="icon-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${BUCKET_LABEL[b]} up`}>
                    <ArrowUp />
                  </Button>
                  <Button type="button" variant="ghost" size="icon-sm" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${BUCKET_LABEL[b]} down`}>
                    <ArrowDown />
                  </Button>
                </li>
              ))}
            </ol>
            <p className="text-xs text-ink-3">Most lenders take fees first, then interest, then principal.</p>
          </div>
          <Field label="After a prepayment" htmlFor="prepayment_policy">
            <Select id="prepayment_policy" {...register("prepayment_policy")}>
              <option value="reduce_tenure">Keep the EMI, finish sooner</option>
              <option value="reduce_emi">Keep the end date, lower the EMI</option>
            </Select>
          </Field>
          <Field label="When the rate changes" htmlFor="rate_change_policy">
            <Select id="rate_change_policy" {...register("rate_change_policy")}>
              <option value="adjust_tenure">Keep the EMI, change the tenure</option>
              <option value="adjust_emi">Keep the tenure, change the EMI</option>
            </Select>
          </Field>
          {v.interest_method === "reducing_balance" && (
            <div className="flex items-start gap-3 sm:col-span-2">
              <Switch
                id="capitalize_unpaid_interest"
                checked={!!v.capitalize_unpaid_interest}
                onCheckedChange={(c) => setValue("capitalize_unpaid_interest", c)}
              />
              <label htmlFor="capitalize_unpaid_interest" className="text-sm">
                <span className="font-medium text-ink">Add unpaid interest to principal</span>
                <span className="block text-xs text-ink-3">Only if your loan agreement says so. Off by default.</span>
              </label>
            </div>
          )}
          {v.capitalize_unpaid_interest && v.interest_method === "reducing_balance" && (
            <Field label="How often" htmlFor="capitalization_frequency">
              <Select id="capitalization_frequency" {...register("capitalization_frequency")}>
                <option value="">Every instalment period</option>
                {["monthly", "quarterly", "half_yearly", "yearly"].map((f) => (
                  <option key={f} value={f}>
                    {FREQ_LABELS[f]}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </Section>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => navigate(-1)}>
            Cancel
          </Button>
          <Button type="submit" loading={formState.isSubmitting}>
            {editing ? "Save changes" : "Save loan"}
          </Button>
        </div>
      </div>
    </form>
  );
}
