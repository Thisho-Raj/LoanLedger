import type { Category, TxnType } from "./types";

export const CATEGORY_LABELS: Record<Category, string> = {
  education: "Education",
  personal: "Personal",
  home: "Home",
  vehicle: "Vehicle",
  business: "Business",
  custom: "Custom",
};

export const TXN_LABELS: Record<TxnType, string> = {
  emi: "EMI payment",
  partial_payment: "Partial payment",
  additional_principal: "Additional principal",
  lump_sum_prepayment: "Lump-sum prepayment",
  interest_only: "Interest-only payment",
  principal_only: "Principal-only payment",
  late_payment: "Late payment",
  fee_payment: "Fee or penalty payment",
  closure_payment: "Loan closure payment",
  interest_capitalization: "Interest capitalisation",
};

export const TXN_HINTS: Record<TxnType, string> = {
  emi: "Your regular instalment. Split by the lender's allocation order.",
  partial_payment: "Less than a full instalment. Interest is covered first.",
  additional_principal: "Goes entirely to principal.",
  lump_sum_prepayment: "A large one-off payment. Dues are cleared first, the rest reduces principal.",
  interest_only: "Pays interest only; principal is unchanged.",
  principal_only: "Goes entirely to principal; interest stays due.",
  late_payment: "An instalment paid after its due date.",
  fee_payment: "Pays penalties or charges only.",
  closure_payment: "The final payment that closes the loan.",
  interest_capitalization: "The lender added unpaid interest to principal. Enter 0 to capitalise all accrued interest.",
};

export const PAYMENT_METHODS: Record<string, string> = {
  auto_debit: "Auto-debit (NACH)",
  bank_transfer: "Bank transfer",
  upi: "UPI",
  cheque: "Cheque",
  cash: "Cash",
  card: "Card",
  other: "Other",
};

export const CHARGE_KINDS: Record<string, string> = {
  penalty: "Penalty",
  late_fee: "Late fee",
  bounce_charge: "Bounce charge",
  processing_fee: "Processing fee",
  legal: "Legal charges",
  insurance: "Insurance",
  other: "Other charge",
};

export const METHOD_LABELS: Record<string, string> = {
  reducing_balance: "Reducing balance",
  flat: "Flat rate",
  simple: "Simple interest",
  compound: "Compound interest",
};

export const REPAY_METHOD_LABELS: Record<string, string> = {
  fixed_emi: "Fixed EMI",
  equal_principal: "Equal principal",
  custom: "Custom amount",
};

export const FREQ_LABELS: Record<string, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  half_yearly: "Half-yearly",
  yearly: "Yearly",
  fortnightly: "Fortnightly",
  weekly: "Weekly",
};

export const WARNING_TEXT: Record<string, string> = {
  instalment_below_interest: "The instalment doesn't cover each period's interest, so the balance grows.",
  not_repaid_within_horizon: "At this instalment the loan isn't repaid within 100 years.",
  overpayment: "Overpaid: the excess is recorded separately.",
  insufficient_for_interest: "Didn't cover the interest due; the shortfall stays as unpaid interest.",
  closure_payment_did_not_close_loan: "This closure payment didn't clear the full balance.",
  fees_exceed_recorded_charges: "Fees paid exceed the charges recorded.",
  before_opening_balance: "Dated before the imported opening balance, so it doesn't affect balances.",
};
