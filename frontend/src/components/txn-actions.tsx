import * as React from "react";
import { History, MoreHorizontal, Pencil, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import { TXN_LABELS } from "@/lib/labels";
import type { Transaction, TxnType } from "@/lib/types";
import { useLedgerMutation } from "@/hooks/queries";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ui/confirm";
import { Dialog, DialogContent } from "./ui/dialog";
import { Input } from "./ui/input";
import { Field } from "./ui/label";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/misc";
import { useRecordPayment } from "./record-payment";

const FIELD_LABELS: Record<string, string> = {
  txn_date: "Date",
  txn_type: "Type",
  amount: "Amount",
  allocation_mode: "Split",
  manual_principal: "Principal (statement)",
  manual_interest: "Interest (statement)",
  manual_fees: "Fees (statement)",
  reported_principal_after: "Reported balance after",
  payment_method: "Method",
  reference: "Reference",
  notes: "Notes",
  status: "Status",
  reversal_reason: "Reversal reason",
};

function show(k: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (k === "txn_type") return TXN_LABELS[v as TxnType] ?? String(v);
  if (k.startsWith("manual_") || k === "amount" || k === "reported_principal_after") return formatMoney(String(v));
  if (k === "txn_date") return formatDate(String(v));
  return String(v).replace(/_/g, " ");
}

function HistoryDialog({ txn, open, onOpenChange }: { txn: Transaction; open: boolean; onOpenChange: (o: boolean) => void }) {
  const q = useQuery({
    queryKey: ["txn-history", txn.id],
    queryFn: () =>
      api.get<{ id: number; action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; created_at: string }[]>(
        `/transactions/${txn.id}/history`,
      ),
    enabled: open,
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Change history" description={`${TXN_LABELS[txn.txn_type]} on ${formatDate(txn.txn_date)}`}>
        {q.isPending ? (
          <p className="text-sm text-ink-3">Loading…</p>
        ) : (
          <ol className="grid grid-cols-1 gap-4">
            {q.data?.map((h) => {
              const changed =
                h.before && h.after
                  ? Object.keys(FIELD_LABELS).filter((k) => JSON.stringify(h.before![k]) !== JSON.stringify(h.after![k]))
                  : [];
              return (
                <li key={h.id} className="rounded-md border border-rule p-3">
                  <p className="flex items-center justify-between text-sm font-medium capitalize text-ink">
                    {h.action === "create" ? "Recorded" : h.action === "reverse" ? "Reversed" : "Edited"}
                    <span className="text-xs font-normal normal-case text-ink-3">
                      {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(h.created_at))}
                    </span>
                  </p>
                  {changed.length > 0 && (
                    <dl className="mt-2 grid grid-cols-1 gap-1 text-[13px]">
                      {changed.map((k) => (
                        <div key={k} className="grid grid-cols-[130px_1fr] gap-2">
                          <dt className="text-ink-3">{FIELD_LABELS[k]}</dt>
                          <dd className="text-ink-2">
                            <s className="text-ink-3">{show(k, h.before![k])}</s> → <span className="text-ink">{show(k, h.after![k])}</span>
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function TransactionActions({ txn }: { txn: Transaction }) {
  const record = useRecordPayment();
  const [reverseOpen, setReverseOpen] = React.useState(false);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const reverse = useLedgerMutation((r: string) => api.post(`/transactions/${txn.id}/reverse`, { reason: r }));

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${TXN_LABELS[txn.txn_type]} on ${formatDate(txn.txn_date)}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem disabled={txn.status === "reversed"} onSelect={() => record.open({ edit: txn })}>
            <Pencil /> Edit
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setHistoryOpen(true)}>
            <History /> Change history
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem destructive disabled={txn.status === "reversed"} onSelect={() => setReverseOpen(true)}>
            <Undo2 /> Reverse
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={reverseOpen}
        onOpenChange={(o) => {
          setReverseOpen(o);
          if (!o) setReason("");
        }}
        title="Reverse this transaction?"
        description={
          <>
            The {formatMoney(txn.amount)} {TXN_LABELS[txn.txn_type].toLowerCase()} on {formatDate(txn.txn_date)} will stop counting, and
            every later balance is recalculated. It stays in the history, marked reversed.
          </>
        }
        confirmLabel="Reverse transaction"
        destructive
        loading={reverse.isPending}
        onConfirm={() => {
          if (reason.trim().length < 3) {
            toast.error("Add a short reason for the reversal");
            return;
          }
          reverse.mutate(reason.trim(), {
            onSuccess: () => {
              toast.success("Transaction reversed", { description: "Later balances were recalculated." });
              setReverseOpen(false);
              setReason("");
            },
            onError: (e) => toast.error(e.message),
          });
        }}
      >
        <Field label="Reason" htmlFor="reverse-reason" className="mt-4" hint="Kept in the audit history.">
          <Input id="reverse-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Entered twice" />
        </Field>
      </ConfirmDialog>
      <HistoryDialog txn={txn} open={historyOpen} onOpenChange={setHistoryOpen} />
    </>
  );
}
