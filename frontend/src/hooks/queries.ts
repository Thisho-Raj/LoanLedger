import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { api, qs } from "@/lib/api";
import type {
  Charge,
  Dashboard,
  Disbursement,
  LoanCard,
  LoanDetail,
  NotificationItem,
  RateChange,
  Schedule,
  Series,
  TransactionPage,
} from "@/lib/types";

export const keys = {
  loans: (archived = false) => ["loans", { archived }] as const,
  loan: (id: string) => ["loan", id] as const,
  schedule: (id: string) => ["loan", id, "schedule"] as const,
  dashboard: ["dashboard"] as const,
};

export function useDashboard() {
  return useQuery({ queryKey: keys.dashboard, queryFn: () => api.get<Dashboard>("/dashboard") });
}

export function useLoans(includeArchived = false) {
  return useQuery({
    queryKey: keys.loans(includeArchived),
    queryFn: () => api.get<LoanCard[]>(`/loans${qs({ include_archived: includeArchived })}`),
  });
}

export function useLoan(id: string | undefined) {
  return useQuery({ queryKey: keys.loan(id ?? ""), queryFn: () => api.get<LoanDetail>(`/loans/${id}`), enabled: !!id });
}

export function useSchedule(id: string) {
  return useQuery({ queryKey: keys.schedule(id), queryFn: () => api.get<Schedule>(`/loans/${id}/schedule`) });
}

export function useLoanChildren<T extends Disbursement | RateChange | Charge>(id: string, kind: "disbursements" | "rates" | "charges") {
  return useQuery({ queryKey: ["loan", id, kind], queryFn: () => api.get<T[]>(`/loans/${id}/${kind}`) });
}

export function useTransactions(params: Record<string, string | number | undefined>) {
  return useQuery({
    queryKey: ["transactions", params],
    queryFn: () => api.get<TransactionPage>(`/transactions${qs(params)}`),
    placeholderData: keepPreviousData,
  });
}

export function useAnalytics(params: { loan_id?: string[]; date_from?: string; date_to?: string }) {
  return useQuery({
    queryKey: ["analytics", params],
    queryFn: () => api.get<Series>(`/analytics${qs(params)}`),
    placeholderData: keepPreviousData,
  });
}

export function useNotifications() {
  return useQuery({
    queryKey: ["notifications"],
    queryFn: () => api.get<{ unread: number; items: NotificationItem[] }>("/notifications"),
    refetchInterval: 5 * 60_000,
  });
}

/** Anything that changes a ledger invalidates every derived view. */
export function useInvalidateLedger() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["loans"] }),
      qc.invalidateQueries({ queryKey: ["loan"] }),
      qc.invalidateQueries({ queryKey: ["transactions"] }),
      qc.invalidateQueries({ queryKey: keys.dashboard }),
      qc.invalidateQueries({ queryKey: ["analytics"] }),
      qc.invalidateQueries({ queryKey: ["notifications"] }),
      qc.invalidateQueries({ queryKey: ["report"] }),
    ]);
}

export function useLedgerMutation<TVars, TRes = unknown>(fn: (v: TVars) => Promise<TRes>) {
  const invalidate = useInvalidateLedger();
  return useMutation({ mutationFn: fn, onSuccess: () => invalidate() });
}
