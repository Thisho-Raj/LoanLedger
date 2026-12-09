import { describe, expect, it, beforeEach } from "vitest";
import { formatCompact, formatMoney, formatRate, relativeDue, setFormatting, todayISO, toNumber, formatDate } from "./format";
import { addMonthsISO, formatTenure, monthsBetween } from "./dates";
import { aggregateByYear, shares, yearKey } from "./aggregate";

describe("money formatting", () => {
  beforeEach(() => setFormatting("INR", "en-IN"));

  it("uses Indian digit grouping for INR", () => {
    expect(formatMoney("1234567.89")).toBe("₹12,34,567.89");
    expect(formatMoney("100000", { decimals: 0 })).toBe("₹1,00,000");
  });

  it("parses decimal strings without float drift in display", () => {
    expect(formatMoney("0.1")).toBe("₹0.10");
    expect(toNumber("abc")).toBe(0);
    expect(toNumber(null)).toBe(0);
  });

  it("compacts to lakh and crore", () => {
    expect(formatCompact(2500000)).toBe("₹25L");
    expect(formatCompact(12500000)).toBe("₹1.25Cr");
    expect(formatCompact(4500)).toBe("₹4.5K");
  });

  it("switches currency and locale", () => {
    setFormatting("USD", "en-US");
    expect(formatMoney("1234567.5")).toBe("$1,234,567.50");
    expect(formatCompact(2500000)).toBe("$2.5M");
  });

  it("formats rates without trailing zeros", () => {
    expect(formatRate("13.5000")).toBe("13.5%");
    expect(formatRate("10")).toBe("10%");
  });

  it("treats ISO dates as local calendar days", () => {
    expect(formatDate("2026-03-01")).toMatch(/01 Mar 2026/);
    expect(relativeDue(todayISO())).toBe("Due today");
  });
});

describe("date helpers", () => {
  it("adds months clamping to month end", () => {
    expect(addMonthsISO("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonthsISO("2023-01-31", 1)).toBe("2023-02-28");
    expect(addMonthsISO("2025-11-15", 3)).toBe("2026-02-15");
  });
  it("counts months and formats tenure", () => {
    expect(monthsBetween("2025-01-10", "2026-03-01")).toBe(14);
    expect(formatTenure(86)).toBe("7 yrs 2 mo");
    expect(formatTenure(12)).toBe("1 yr");
    expect(formatTenure(-8)).toBe("−8 mo");
  });
});

describe("schedule aggregation", () => {
  const rows = [
    { date: "2025-03-05", payment: "100", interest: "60", principal: "40", closing_principal: "960" },
    { date: "2025-04-05", payment: "100", interest: "59", principal: "41", closing_principal: "919" },
    { date: "2026-01-05", payment: "100", interest: "55", principal: "45", closing_principal: "874" },
  ];
  it("groups by calendar year, keeping the year-end balance", () => {
    const y = aggregateByYear(rows, "calendar");
    expect(y.map((r) => r.year)).toEqual(["2025", "2026"]);
    expect(y[0]).toMatchObject({ count: 2, payment: 200, interest: 119, principal: 81, closing_principal: 919 });
  });
  it("groups by Indian financial year (April–March)", () => {
    expect(yearKey("2025-03-31", "financial")).toBe("FY 2024-25");
    expect(yearKey("2025-04-01", "financial")).toBe("FY 2025-26");
    const y = aggregateByYear(rows, "financial");
    expect(y.map((r) => r.year)).toEqual(["FY 2024-25", "FY 2025-26"]);
    expect(y[1].count).toBe(2);
  });
  it("computes principal/interest shares", () => {
    expect(shares("75", "25")).toEqual({ principal: 75, interest: 25, fees: 0 });
    expect(shares(0, 0)).toEqual({ principal: 0, interest: 0, fees: 0 });
  });
});
