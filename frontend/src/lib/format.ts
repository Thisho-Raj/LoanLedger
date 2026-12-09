/** Money and date formatting. Amounts arrive from the API as decimal strings. */

export type Money = string | number | null | undefined;

let currentCurrency = "INR";
let currentLocale = "en-IN";

export function setFormatting(currency: string, locale: string) {
  currentCurrency = currency || "INR";
  currentLocale = locale || "en-IN";
}

export function getFormatting() {
  return { currency: currentCurrency, locale: currentLocale };
}

export function toNumber(v: Money): number {
  if (v === null || v === undefined || v === "") return 0;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

const cache = new Map<string, Intl.NumberFormat>();
function nf(key: string, make: () => Intl.NumberFormat) {
  let f = cache.get(key);
  if (!f) {
    f = make();
    cache.set(key, f);
  }
  return f;
}

/** ₹12,34,567.89 (Indian grouping under en-IN). */
export function formatMoney(v: Money, opts: { decimals?: number; sign?: boolean; currency?: string } = {}): string {
  const currency = opts.currency ?? currentCurrency;
  const decimals = opts.decimals ?? 2;
  const f = nf(`m|${currentLocale}|${currency}|${decimals}|${opts.sign}`, () =>
    new Intl.NumberFormat(currentLocale, {
      style: "currency",
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      signDisplay: opts.sign ? "exceptZero" : "auto",
    }),
  );
  return f.format(toNumber(v));
}

/** Plain grouped number without currency symbol. */
export function formatNumber(v: Money, decimals = 2): string {
  const f = nf(`n|${currentLocale}|${decimals}`, () =>
    new Intl.NumberFormat(currentLocale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }),
  );
  return f.format(toNumber(v));
}

export function currencySymbol(currency = currentCurrency): string {
  const parts = new Intl.NumberFormat(currentLocale, { style: "currency", currency }).formatToParts(0);
  return parts.find((p) => p.type === "currency")?.value ?? currency;
}

/**
 * Compact amounts for chart axes and tight spaces. Indian locales use lakh (L) and crore (Cr);
 * others use K / M / B.
 */
export function formatCompact(v: Money, currency = currentCurrency): string {
  const n = toNumber(v);
  const abs = Math.abs(n);
  const sym = currencySymbol(currency);
  const sign = n < 0 ? "−" : "";
  const trim = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)).replace(/\.?0+$/, "");
  if (currentLocale.endsWith("-IN")) {
    if (abs >= 1e7) return `${sign}${sym}${trim(abs / 1e7)}Cr`;
    if (abs >= 1e5) return `${sign}${sym}${trim(abs / 1e5)}L`;
    if (abs >= 1e3) return `${sign}${sym}${trim(abs / 1e3)}K`;
    return `${sign}${sym}${abs.toFixed(0)}`;
  }
  if (abs >= 1e9) return `${sign}${sym}${trim(abs / 1e9)}B`;
  if (abs >= 1e6) return `${sign}${sym}${trim(abs / 1e6)}M`;
  if (abs >= 1e3) return `${sign}${sym}${trim(abs / 1e3)}K`;
  return `${sign}${sym}${abs.toFixed(0)}`;
}

export function formatPercent(v: Money, decimals = 1): string {
  return `${toNumber(v).toFixed(decimals)}%`;
}

/** 13.5 → "13.5%", 10 → "10%". */
export function formatRate(v: Money): string {
  const n = toNumber(v);
  return `${Number(n.toFixed(4))}%`;
}

function parseDate(d: string | Date): Date {
  if (d instanceof Date) return d;
  // Treat yyyy-mm-dd as a local calendar date, not UTC midnight.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(d);
}

export function formatDate(d: string | Date | null | undefined, style: "short" | "long" | "month" = "short"): string {
  if (!d) return "—";
  const date = parseDate(d);
  if (Number.isNaN(date.getTime())) return "—";
  const opts: Intl.DateTimeFormatOptions =
    style === "long"
      ? { day: "numeric", month: "long", year: "numeric" }
      : style === "month"
        ? { month: "short", year: "numeric" }
        : { day: "2-digit", month: "short", year: "numeric" };
  return new Intl.DateTimeFormat(currentLocale, opts).format(date);
}

export function formatMonthKey(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Intl.DateTimeFormat(currentLocale, { month: "short", year: "2-digit" }).format(new Date(y, m - 1, 1));
}

export function todayISO(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function daysUntil(d: string): number {
  const a = parseDate(todayISO()).getTime();
  const b = parseDate(d).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function relativeDue(d: string): string {
  const n = daysUntil(d);
  if (n === 0) return "Due today";
  if (n === 1) return "Due tomorrow";
  if (n > 1) return `In ${n} days`;
  if (n === -1) return "1 day overdue";
  return `${-n} days overdue`;
}

export function titleCase(s: string): string {
  return s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}
