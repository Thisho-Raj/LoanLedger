/** Client-side roll-ups for schedule views (monthly ↔ yearly). */
import { toNumber, type Money } from "./format";

export interface AmortRow {
  date: string;
  payment: Money;
  interest: Money;
  principal: Money;
  fees?: Money;
  closing_principal: Money;
}

export interface YearRow {
  year: string;
  count: number;
  payment: number;
  interest: number;
  principal: number;
  fees: number;
  closing_principal: number;
}

/** Calendar ("2026") or Indian financial-year ("FY 2025-26") buckets. */
export function yearKey(date: string, basis: "calendar" | "financial" = "calendar"): string {
  const [y, m] = date.split("-").map(Number);
  if (basis === "calendar") return String(y);
  const start = m >= 4 ? y : y - 1;
  return `FY ${start}-${String(start + 1).slice(2)}`;
}

export function aggregateByYear(rows: AmortRow[], basis: "calendar" | "financial" = "calendar"): YearRow[] {
  const out = new Map<string, YearRow>();
  for (const r of rows) {
    const k = yearKey(r.date, basis);
    const y = out.get(k) ?? { year: k, count: 0, payment: 0, interest: 0, principal: 0, fees: 0, closing_principal: 0 };
    y.count += 1;
    y.payment += toNumber(r.payment);
    y.interest += toNumber(r.interest);
    y.principal += toNumber(r.principal);
    y.fees += toNumber(r.fees);
    y.closing_principal = toNumber(r.closing_principal); // rows are chronological
    out.set(k, y);
  }
  return [...out.values()];
}

export function sum(values: Money[]): number {
  return values.reduce<number>((a, v) => a + toNumber(v), 0);
}

/** Split of a payment total for the horizontal bar: principal / interest / fees shares in %. */
export function shares(principal: Money, interest: Money, fees: Money = 0) {
  const p = Math.max(0, toNumber(principal));
  const i = Math.max(0, toNumber(interest));
  const f = Math.max(0, toNumber(fees));
  const t = p + i + f;
  if (t === 0) return { principal: 0, interest: 0, fees: 0 };
  return { principal: (p / t) * 100, interest: (i / t) * 100, fees: (f / t) * 100 };
}
