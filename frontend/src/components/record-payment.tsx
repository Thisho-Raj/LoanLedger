import * as React from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { AlertTriangle, FileCheck2, Sparkles } from "lucide-react";
import { ApiError, api, newIdempotencyKey } from "@/lib/api";
import { formatMoney, todayISO, toNumber } from "@/lib/format";
import { PAYMENT_METHODS, TXN_HINTS, TXN_LABELS, WARNING_TEXT } from "@/lib/labels";
import type { Preview, Transaction, TxnType } from "@/lib/types";
import { useInvalidateLedger, useLoans } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogFooter } from "./ui/dialog";
import { Input, MoneyInput, Select, Textarea } from "./ui/input";
import { Field } from "./ui/label";
import { Segmented } from "./ui/tabs";

const money = (required: boolean) =>
  z
    .string()
    .trim()
    .refine((v) => (required ? v !== "" : true), "Enter an amount")
    .refine((v) => v === "" || /^\d{1,12}(\.\d{1,2})?$/.test(v), "Use a number with up to 2 decimals, e.g. 18450.75");

const schema = z
  .object({
    loan_id: z.string().min(1, "Choose a loan"),
    txn_date: z
      .string()
      .min(1, "Pick a date")
      .refine((d) => d <= todayISO(), "Payments can't be dated in the future"),
    txn_type: z.string(),
    amount: money(true),
    allocation_mode: z.enum(["auto", "manual"]),
    principal_component: money(false),
    interest_component: money(false),
    fees_component: money(false),
    reported_principal_after: money(false),
    payment_method: z.string(),
    reference: z.string().max(100, "Keep the reference under 100 characters"),
    notes: z.string().max(5000),
  })
  .superRefine((v, ctx) => {
    if (v.txn_type !== "interest_capitalization" && toNumber(v.amount) <= 0)
      ctx.addIssue({ code: "custom", path: ["amount"], message: "Amount must be more than zero" });
    if (v.allocation_mode === "manual") {
      for (const k of ["principal_component", "interest_component", "fees_component"] as const)
        if (v[k] === "") ctx.addIssue({ code: "custom", path: [k], message: "Enter the figure from your statement (0 if none)" });
      const sum =
        Math.round((toNumber(v.principal_component) + toNumber(v.interest_component) + toNumber(v.fees_component)) * 100) / 100;
      if (v.principal_component !== "" && v.interest_component !== "" && v.fees_component !== "" && sum !== toNumber(v.amount))
        ctx.addIssue({
          code: "custom",
          path: ["fees_component"],
          message: `These add up to ${formatMoney(sum)}, but the payment is ${formatMoney(v.amount)}`,
        });
    }
  });

type FormValues = z.infer<typeof schema>;

interface OpenOpts {
  loanId?: string;
  type?: TxnType;
  edit?: Transaction;
  amount?: string;
}

const Ctx = React.createContext<{ open: (o?: OpenOpts) => void }>({ open: () => {} });
export const useRecordPayment = () => React.useContext(Ctx);

export function RecordPaymentProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<{ open: boolean; opts: OpenOpts; key: string }>({
    open: false,
    opts: {},
    key: "",
  });
  const open = React.useCallback((o: OpenOpts = {}) => setState({ open: true, opts: o, key: newIdempotencyKey() }), []);
  return (
    <Ctx.Provider value={{ open }}>
      {children}
      <Dialog open={state.open} onOpenChange={(o) => setState((s) => ({ ...s, open: o }))}>
        {state.open && (
          <DialogContent
            wide
            title={state.opts.edit ? "Edit transaction" : "Record a payment"}
            description={
              state.opts.edit
                ? "Balances after this date are recalculated. The previous version stays in the audit history."
                : "Log what was paid. LoanLedger splits it into principal and interest, or you can enter your bank's split."
            }
          >
            <PaymentForm
              key={state.key}
              opts={state.opts}
              idempotencyKey={state.key}
              onDone={() => setState((s) => ({ ...s, open: false }))}
            />
          </DialogContent>
        )}
      </Dialog>
    </Ctx.Provider>
  );
}

function PaymentForm({ opts, idempotencyKey, onDone }: { opts: OpenOpts; idempotencyKey: string; onDone: () => void }) {
  const loans = useLoans();
  const invalidate = useInvalidateLedger();
  const edit = opts.edit;
  const activeLoans = (loans.data ?? []).filter((l) => l.status === "active" || l.id === (edit?.loan_id ?? opts.loanId));
  const firstLoan = edit?.loan_id ?? opts.loanId ?? (activeLoans.length === 1 ? activeLoans[0].id : "");
  const defaultAmount =
    opts.amount ?? (activeLoans.find((l) => l.id === firstLoan)?.next_payment_amount ?? "");

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: edit
      ? {
          loan_id: edit.loan_id,
          txn_date: edit.txn_date,
          txn_type: edit.txn_type,
          amount: edit.amount,
          allocation_mode: edit.allocation_mode,
          principal_component: edit.allocation_mode === "manual" ? edit.principal_component : "",
          interest_component: edit.allocation_mode === "manual" ? edit.interest_component : "",
          fees_component: edit.allocation_mode === "manual" ? edit.fees_component : "",
          reported_principal_after: edit.reported_principal_after ?? "",
          payment_method: edit.payment_method,
          reference: edit.reference,
          notes: edit.notes,
        }
      : {
          loan_id: firstLoan,
          txn_date: todayISO(),
          txn_type: opts.type ?? "emi",
          amount: defaultAmount ? toNumber(defaultAmount).toFixed(2) : "",
          allocation_mode: "auto",
          principal_component: "",
          interest_component: "",
          fees_component: "",
          reported_principal_after: "",
          payment_method: "auto_debit",
          reference: "",
          notes: "",
        },
  });
  const { register, handleSubmit, formState, setValue, control } = form;
  const v = useWatch({ control });
  const [duplicate, setDuplicate] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const isCap = v.txn_type === "interest_capitalization";

  // With a single active loan, select it once the list arrives (it may load after the dialog opens).
  React.useEffect(() => {
    if (!edit && !form.getValues("loan_id") && activeLoans.length === 1) {
      setValue("loan_id", activeLoans[0].id);
    }
  }, [edit, activeLoans, form, setValue]);

  // Prefill the next instalment when the loan changes on a new entry.
  const prevLoan = React.useRef(firstLoan);
  React.useEffect(() => {
    if (edit || !v.loan_id || v.loan_id === prevLoan.current) return;
    prevLoan.current = v.loan_id;
    const l = activeLoans.find((x) => x.id === v.loan_id);
    if (l?.next_payment_amount) setValue("amount", toNumber(l.next_payment_amount).toFixed(2));
  }, [v.loan_id, edit, activeLoans, setValue]);

  // Live preview of the automatic split (debounced).
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [previewErr, setPreviewErr] = React.useState<string | null>(null);
  React.useEffect(() => {
    setPreview(null);
    setPreviewErr(null);
    if (edit || v.allocation_mode !== "auto" || !v.loan_id || !v.txn_date || !/^\d+(\.\d{1,2})?$/.test(v.amount ?? "")) return;
    if (!isCap && toNumber(v.amount) <= 0) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const p = await api.post<Preview>("/transactions/preview", {
          loan_id: v.loan_id,
          txn_date: v.txn_date,
          txn_type: v.txn_type,
          amount: v.amount,
        });
        if (!ctrl.signal.aborted) setPreview(p);
      } catch (e) {
        if (!ctrl.signal.aborted && e instanceof ApiError) setPreviewErr(e.message);
      }
    }, 350);
    return () => {
      ctrl.abort();
      clearTimeout(t);
    };
  }, [v.loan_id, v.txn_date, v.txn_type, v.amount, v.allocation_mode, edit, isCap]);

  const submit = async (vals: FormValues, allowDuplicate = false) => {
    setSubmitting(true);
    const manual = vals.allocation_mode === "manual";
    const body = {
      txn_date: vals.txn_date,
      txn_type: vals.txn_type,
      amount: vals.amount || "0",
      allocation_mode: vals.allocation_mode,
      principal_component: manual ? vals.principal_component : null,
      interest_component: manual ? vals.interest_component : null,
      fees_component: manual ? vals.fees_component : null,
      reported_principal_after: vals.reported_principal_after || null,
      payment_method: vals.payment_method,
      reference: vals.reference,
      notes: vals.notes,
    };
    try {
      if (edit) {
        await api.put(`/transactions/${edit.id}`, { ...body, expected_version: edit.version });
        toast.success("Transaction updated", { description: "Later balances were recalculated." });
      } else {
        const t = await api.post<Transaction>(
          "/transactions",
          { ...body, loan_id: vals.loan_id, allow_duplicate: allowDuplicate },
          { "Idempotency-Key": idempotencyKey },
        );
        toast.success(`${TXN_LABELS[t.txn_type]} recorded`, {
          description: isCap
            ? `${formatMoney(t.principal_after)} principal after capitalisation.`
            : `${formatMoney(t.principal_component)} to principal, ${formatMoney(t.interest_component)} to interest.`,
        });
      }
      await invalidate();
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.code === "possible_duplicate") {
        setDuplicate(true);
      } else if (e instanceof ApiError && e.fieldErrors.length) {
        for (const fe of e.fieldErrors) form.setError(fe.field as keyof FormValues, { message: fe.message });
        toast.error(e.message);
      } else {
        toast.error(e instanceof Error ? e.message : "Couldn't save the payment");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const err = formState.errors;
  const types = Object.keys(TXN_LABELS) as TxnType[];

  if (loans.isSuccess && activeLoans.length === 0) {
    return <p className="py-6 text-sm text-ink-2">Add a loan first. Payments are always recorded against a loan.</p>;
  }

  return (
    <form onSubmit={handleSubmit((vals) => submit(vals))} noValidate className="grid grid-cols-1 gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Loan" htmlFor="loan_id" error={err.loan_id?.message}>
          <Select id="loan_id" disabled={!!edit} aria-invalid={!!err.loan_id} {...register("loan_id")}>
            <option value="">Choose a loan…</option>
            {activeLoans.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Date paid" htmlFor="txn_date" error={err.txn_date?.message}>
          <Input id="txn_date" type="date" max={todayISO()} aria-invalid={!!err.txn_date} {...register("txn_date")} />
        </Field>
        <Field label="Type" htmlFor="txn_type" hint={TXN_HINTS[(v.txn_type as TxnType) ?? "emi"]}>
          <Select id="txn_type" {...register("txn_type")}>
            {types.map((t) => (
              <option key={t} value={t}>
                {TXN_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={isCap ? "Interest capitalised" : "Amount paid"} htmlFor="amount" error={err.amount?.message}>
          <MoneyInput id="amount" placeholder="0.00" aria-invalid={!!err.amount} {...register("amount")} />
        </Field>
      </div>

      {!isCap && (
        <div className="rounded-lg border border-rule bg-sheet-2/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] font-medium text-ink">Principal and interest split</p>
            <Segmented
              label="How to split this payment"
              value={(v.allocation_mode ?? "auto") as "auto" | "manual"}
              onChange={(m) => setValue("allocation_mode", m, { shouldValidate: formState.isSubmitted })}
              options={[
                { value: "auto", label: "Estimate for me" },
                { value: "manual", label: "From bank statement" },
              ]}
            />
          </div>

          {v.allocation_mode === "auto" ? (
            <div className="mt-3 min-h-[68px]" aria-live="polite">
              {edit ? (
                <p className="text-[13px] text-ink-3">The split is recalculated when you save.</p>
              ) : preview ? (
                <div className="grid grid-cols-1 gap-2">
                  <dl className="grid grid-cols-3 gap-3 text-[13px]">
                    <div>
                      <dt className="text-ink-3">To principal</dt>
                      <dd className="num font-semibold text-principal">{formatMoney(preview.principal_component)}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-3">To interest</dt>
                      <dd className="num font-semibold text-interest">{formatMoney(preview.interest_component)}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-3">Balance after</dt>
                      <dd className="num font-semibold text-ink">{formatMoney(preview.principal_after)}</dd>
                    </div>
                  </dl>
                  {toNumber(preview.fees_component) > 0 && (
                    <p className="text-xs text-ink-3">Includes {formatMoney(preview.fees_component)} towards fees and penalties.</p>
                  )}
                  {preview.warnings.map((w) => (
                    <p key={w} className="flex items-center gap-1.5 text-xs text-interest">
                      <AlertTriangle className="size-3.5" aria-hidden /> {WARNING_TEXT[w] ?? w}
                    </p>
                  ))}
                  <p className="flex items-center gap-1.5 text-xs text-ink-3">
                    <Sparkles className="size-3.5" aria-hidden /> Estimated from your loan terms. Saved as an estimate.
                  </p>
                </div>
              ) : previewErr ? (
                <p className="text-[13px] text-overdue">{previewErr}</p>
              ) : (
                <p className="text-[13px] text-ink-3">Enter the loan, date and amount to see the split.</p>
              )}
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Principal" htmlFor="principal_component" error={err.principal_component?.message}>
                  <MoneyInput id="principal_component" placeholder="0.00" aria-invalid={!!err.principal_component} {...register("principal_component")} />
                </Field>
                <Field label="Interest" htmlFor="interest_component" error={err.interest_component?.message}>
                  <MoneyInput id="interest_component" placeholder="0.00" aria-invalid={!!err.interest_component} {...register("interest_component")} />
                </Field>
                <Field label="Fees & penalties" htmlFor="fees_component" error={err.fees_component?.message}>
                  <MoneyInput id="fees_component" placeholder="0.00" aria-invalid={!!err.fees_component} {...register("fees_component")} />
                </Field>
              </div>
              <Field
                label="Outstanding principal after this payment"
                htmlFor="reported_principal_after"
                optional
                hint="From your statement. LoanLedger aligns its balance to it and shows any difference."
                error={err.reported_principal_after?.message}
              >
                <MoneyInput id="reported_principal_after" placeholder="0.00" {...register("reported_principal_after")} />
              </Field>
              <p className="flex items-center gap-1.5 text-xs text-ink-3">
                <FileCheck2 className="size-3.5 text-stamp" aria-hidden /> Saved as verified: the bank's split is used as entered.
              </p>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Paid by" htmlFor="payment_method">
          <Select id="payment_method" {...register("payment_method")}>
            {Object.entries(PAYMENT_METHODS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Reference" htmlFor="reference" optional hint="UTR, cheque or statement reference" error={err.reference?.message}>
          <Input id="reference" autoComplete="off" {...register("reference")} />
        </Field>
      </div>
      <Field label="Notes" htmlFor="notes" optional>
        <Textarea id="notes" rows={2} {...register("notes")} />
      </Field>

      {duplicate && (
        <div role="alert" className="flex flex-wrap items-start gap-3 rounded-lg border border-interest/40 bg-interest-soft px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-interest" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-ink">This looks like a duplicate.</p>
            <p className="text-ink-2">A {TXN_LABELS[v.txn_type as TxnType]?.toLowerCase()} of {formatMoney(v.amount)} on this date is already recorded.</p>
          </div>
          <Button type="button" variant="secondary" size="sm" loading={submitting} onClick={handleSubmit((vals) => submit(vals, true))}>
            Record it anyway
          </Button>
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={submitting} className={cn(duplicate && "opacity-60")}>
          {edit ? "Save changes" : isCap ? "Record capitalisation" : "Record payment"}
        </Button>
      </DialogFooter>
    </form>
  );
}
