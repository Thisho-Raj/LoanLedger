/** API response shapes. Money fields are decimal strings. */
export type M = string;

export interface User {
  id: string;
  email: string;
  display_name: string;
  created_at: string;
}

export interface Preferences {
  currency: string;
  locale: string;
  theme: "system" | "light" | "dark";
  reminder_days_before: number;
  notify_upcoming: boolean;
  notify_overdue: boolean;
  notify_rate_change: boolean;
  notify_milestones: boolean;
  notify_closure: boolean;
}

export type Category = "education" | "personal" | "home" | "vehicle" | "business" | "custom";

export interface LoanConfig {
  annual_rate: M;
  rate_type: "fixed" | "floating";
  interest_method: "reducing_balance" | "flat" | "simple" | "compound";
  accrual_basis: "daily" | "monthly";
  day_count: "act_365" | "act_act" | "act_360";
  compounding_frequency: string | null;
  repayment_method: "fixed_emi" | "equal_principal" | "custom";
  repayment_frequency: "monthly" | "quarterly" | "half_yearly" | "yearly" | "fortnightly" | "weekly";
  tenure_months: number;
  emi_amount: M | null;
  repayment_start_date: string;
  emi_due_day: number | null;
  moratorium_months: number;
  moratorium_interest: "accrue" | "capitalize" | "pay";
  capitalize_unpaid_interest: boolean;
  capitalization_frequency: string | null;
  payment_allocation_order: ("fees" | "interest" | "principal")[];
  prepayment_policy: "reduce_tenure" | "reduce_emi";
  rate_change_policy: "adjust_tenure" | "adjust_emi";
  grace_days: number;
  processing_fee: M;
  other_charges: M;
  opening_balance_date: string | null;
  opening_principal: M | null;
  opening_unpaid_interest: M | null;
  opening_principal_repaid: M | null;
  opening_interest_paid: M | null;
}

export interface LoanMetrics {
  original_amount: M;
  disbursed_total: M;
  outstanding_principal: M;
  accrued_interest: M;
  fees_due: M;
  current_rate: M;
  scheduled_emi: M | null;
  scheduled_emi_source: string;
  avg_monthly_repayment: M;
  principal_repaid: M;
  interest_paid: M;
  fees_paid: M;
  total_paid: M;
  interest_capitalized: M;
  excess_paid: M;
  remaining_interest_estimate: M;
  remaining_payment_estimate: M;
  next_payment_date: string | null;
  next_payment_amount: M | null;
  estimated_closure_date: string | null;
  progress_percent: M;
  overdue_count: number;
  overdue_amount: M;
  warnings: string[];
  verified_transactions: number;
  estimated_transactions: number;
}

export interface LoanDetail {
  id: string;
  name: string;
  category: Category;
  custom_category: string | null;
  lender_name: string;
  original_principal: M;
  status: "active" | "closed";
  closed_on: string | null;
  archived_at: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
  config: LoanConfig;
  metrics: LoanMetrics;
  maturity_instalments: number;
  moratorium_end: string | null;
}

export interface LoanCard {
  id: string;
  name: string;
  category: Category;
  custom_category: string | null;
  lender_name: string;
  status: "active" | "closed";
  archived: boolean;
  original_amount: M;
  outstanding_principal: M;
  accrued_interest: M;
  principal_repaid: M;
  interest_paid: M;
  progress_percent: M;
  next_payment_date: string | null;
  next_payment_amount: M | null;
  estimated_closure_date: string | null;
  scheduled_emi: M | null;
  current_rate: M;
  overdue_count: number;
  overdue_amount: M;
  remaining_interest_estimate: M;
  warnings: string[];
}

export type TxnType =
  | "emi"
  | "partial_payment"
  | "additional_principal"
  | "lump_sum_prepayment"
  | "interest_only"
  | "principal_only"
  | "late_payment"
  | "fee_payment"
  | "closure_payment"
  | "interest_capitalization";

export interface Transaction {
  id: string;
  loan_id: string;
  loan_name: string;
  txn_date: string;
  txn_type: TxnType;
  amount: M;
  allocation_mode: "auto" | "manual";
  verification: "estimated" | "verified";
  principal_component: M;
  interest_component: M;
  fees_component: M;
  excess_amount: M;
  principal_before: M | null;
  principal_after: M | null;
  unpaid_interest_after: M | null;
  interest_adjustment: M;
  reconciliation_adjustment: M;
  reported_principal_after: M | null;
  payment_method: string;
  reference: string;
  notes: string;
  status: "active" | "reversed";
  reversed_at: string | null;
  reversal_reason: string | null;
  version: number;
  warnings: string[];
  created_at: string;
  updated_at: string;
}

export interface TransactionPage {
  items: Transaction[];
  total: number;
  page: number;
  page_size: number;
}

export interface Preview {
  principal_component: M;
  interest_component: M;
  fees_component: M;
  excess: M;
  principal_before: M;
  principal_after: M;
  unpaid_interest_after: M;
  interest_accrued: M;
  warnings: string[];
}

export interface ScheduleRow {
  index: number;
  date: string;
  kind: string;
  opening_principal: M;
  payment: M;
  interest: M;
  principal: M;
  fees: M;
  closing_principal: M;
  unpaid_interest: M;
  cumulative_interest: M;
  cumulative_principal: M;
  rate: M;
  txn_type?: string | null;
  description?: string;
  verified?: boolean;
  amount?: M;
  ref?: string | null;
}

export interface DueStatus {
  index: number;
  due_date: string;
  scheduled: M;
  paid: M;
  status: "paid" | "paid_late" | "partial" | "overdue" | "upcoming";
  settled_on: string | null;
}

export interface Schedule {
  history: ScheduleRow[];
  projected: ScheduleRow[];
  due: DueStatus[];
  plan: { emi: M | null; closure_date: string | null; total_interest: M; total_payment: M; rows: ScheduleRow[] };
  projection: {
    emi: M | null;
    closure_date: string | null;
    total_interest: M;
    total_payment: M;
    remaining_principal: M;
    warnings: string[];
  };
  as_of: string;
}

export interface Disbursement {
  id: string;
  disbursement_date: string;
  amount: M;
  reference: string;
  notes: string;
  created_at: string;
}

export interface RateChange {
  id: string;
  effective_date: string;
  annual_rate: M;
  reason: string;
  created_at: string;
}

export interface Charge {
  id: string;
  charge_date: string;
  kind: string;
  amount: M;
  capitalized: boolean;
  notes: string;
  status: "active" | "reversed";
  created_at: string;
}

export interface Upcoming {
  loan_id: string;
  loan_name: string;
  date: string;
  amount: M;
  status: "overdue" | "upcoming";
}

export interface PeriodRow {
  period: string;
  principal: M;
  interest: M;
  fees: M;
  total: M;
  count: number;
}

export interface BalancePoint {
  month: string;
  projected: boolean;
  total: M;
  by_loan: Record<string, M>;
}

export interface Series {
  monthly: PeriodRow[];
  yearly: PeriodRow[];
  financial_year: PeriodRow[];
  distribution: { principal: M; interest: M; fees: M };
  balance: BalancePoint[];
  actual_vs_planned: { period: string; planned: M; actual: M; difference: M }[];
  loans: { id: string; name: string; principal_repaid: M; interest_paid: M; outstanding_principal: M; progress_percent: M; status: string }[];
}

export interface Dashboard {
  totals: Record<
    | "original_amount"
    | "disbursed_total"
    | "outstanding_principal"
    | "accrued_interest"
    | "fees_due"
    | "principal_repaid"
    | "interest_paid"
    | "fees_paid"
    | "total_paid"
    | "remaining_interest_estimate"
    | "overdue_amount",
    M
  >;
  active_count: number;
  closed_count: number;
  upcoming: Upcoming[];
  debt_free_date: string | null;
  debt_free_unknown: boolean;
  progress_percent: M;
  monthly_commitment: M;
  loans: LoanCard[];
  series: Series;
}

export interface NotificationItem {
  id: string;
  loan_id: string | null;
  kind: "upcoming_emi" | "overdue" | "rate_change" | "milestone" | "closure";
  title: string;
  message: string;
  due_date: string | null;
  created_at: string;
  read: boolean;
}

export interface SimulationResult {
  baseline: { emi: M | null; closure_date: string | null; total_interest: M; total_payment: M; instalments: number; warnings: string[] };
  scenario: {
    emi: M | null;
    closure_date: string | null;
    total_interest: M;
    total_payment: M;
    instalments: number;
    warnings: string[];
    rows: ScheduleRow[];
  };
  interest_saved: M;
  payment_saved: M;
  months_saved: number | null;
  balance_series: { date: string; baseline: M; scenario: M }[];
  target_closure_date: string | null;
  current: {
    outstanding_principal: M;
    accrued_interest: M;
    rate: M;
    scheduled_emi: M | null;
    tenure_months: number;
    prepayment_policy: string;
  };
}

export interface ReportColumn {
  key: string;
  label: string;
  kind: "text" | "money" | "date" | "number" | "percent";
}

export interface Report {
  key: string;
  title: string;
  subtitle: string;
  columns: ReportColumn[];
  rows: Record<string, string | number | null>[];
  totals: Record<string, string | number> | null;
}
