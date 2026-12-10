import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Responsive regression: no page may scroll horizontally at any supported width,
 * in either theme. Wide content (tables, tab rows) must scroll inside its own
 * container instead. Runs once, in the desktop project (viewports are set here).
 */

const WIDTHS = [320, 360, 375, 390, 414, 768, 1024, 1440];
const THEMES = ["light", "dark"] as const;

let storage: Awaited<ReturnType<Awaited<ReturnType<Browser["newContext"]>>["storageState"]>>;
let loanId = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }, info) => {
  test.skip(info.project.name !== "desktop", "viewports are set per test");
  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL });
  const page = await ctx.newPage();
  const email = `responsive-${Date.now()}@example.com`;
  const reg = await page.request.post("/api/v1/auth/register", {
    data: { email, password: "Responsive-pass-1", display_name: "Responsive Check" },
  });
  expect(reg.ok()).toBeTruthy();
  const csrf = (await ctx.cookies()).find((c) => c.name === "ll_csrf")!.value;
  const headers = { "X-CSRF-Token": csrf };

  // Large amounts and long names stress number and label widths.
  const loan = await page.request.post("/api/v1/loans", {
    headers,
    data: {
      name: "Home loan — Whitefield three-bedroom apartment",
      category: "home",
      lender_name: "Kaveri Housing Finance Corporation",
      original_principal: "25000000.00",
      config: { annual_rate: "8.65", tenure_months: 300, repayment_start_date: "2024-02-05", accrual_basis: "monthly" },
      disbursements: [{ disbursement_date: "2024-01-05", amount: "25000000.00" }],
    },
  });
  expect(loan.ok()).toBeTruthy();
  loanId = (await loan.json()).id;
  for (const [d, a, t] of [
    ["2024-02-05", "203795.00", "emi"],
    ["2024-03-05", "203795.00", "emi"],
    ["2024-06-15", "1500000.00", "lump_sum_prepayment"],
  ] as const) {
    const r = await page.request.post("/api/v1/transactions", {
      headers,
      data: { loan_id: loanId, txn_date: d, txn_type: t, amount: a, reference: `UTR${d.replace(/-/g, "")}0001` },
    });
    expect(r.ok()).toBeTruthy();
  }
  storage = await ctx.storageState();
  await ctx.close();
});

type Check = { name: string; path: () => string; tab?: string; open?: (p: Page) => Promise<void> };

const CHECKS: Check[] = [
  { name: "dashboard", path: () => "/" },
  { name: "loans", path: () => "/loans" },
  { name: "new loan", path: () => "/loans/new" },
  ...["overview", "repayments", "schedule", "rates", "funds", "simulator", "settings"].map((t) => ({
    name: `loan ${t}`,
    path: () => `/loans/${loanId}?tab=${t}`,
  })),
  { name: "transactions", path: () => "/transactions" },
  ...["EMI", "Tenure", "How much can I borrow", "Simple vs compound"].map((t) => ({
    name: `calculator ${t}`,
    path: () => "/calculator",
    tab: t,
  })),
  { name: "simulator", path: () => "/simulator" },
  { name: "analytics", path: () => "/analytics" },
  { name: "reports", path: () => "/reports" },
  { name: "settings", path: () => "/settings" },
  {
    name: "record payment dialog",
    path: () => `/loans/${loanId}`,
    open: async (p) => {
      await p.getByRole("button", { name: "Record payment" }).first().click();
      await p.getByRole("dialog").waitFor();
    },
  },
];

async function horizontalOverflow(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const overflow = document.documentElement.scrollWidth - vw;
    if (overflow <= 0) return { overflow, culprit: "" };
    // Name the outermost element sticking out, for a useful failure message.
    for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
      const r = el.getBoundingClientRect();
      if (r.width && r.right > vw + 1 && !el.closest("[aria-hidden=true]")) {
        return { overflow, culprit: `${el.tagName.toLowerCase()}.${(el.className || "").toString().slice(0, 80)}` };
      }
    }
    return { overflow, culprit: "?" };
  });
}

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`no horizontal page overflow at ${width}px (${theme})`, async ({ browser }, info) => {
      test.skip(info.project.name !== "desktop", "viewports are set per test");
      const ctx = await browser.newContext({
        baseURL: info.project.use.baseURL,
        viewport: { width, height: width < 600 ? 800 : 900 },
        colorScheme: theme,
        storageState: storage,
      });
      await ctx.addInitScript((t) => {
        try {
          localStorage.setItem("ll-theme", t);
        } catch {
          /* ignore */
        }
      }, theme);
      const page = await ctx.newPage();
      const failures: string[] = [];
      for (const c of CHECKS) {
        await page.goto(c.path());
        await page.waitForLoadState("networkidle");
        if (c.tab) await page.getByRole("tab", { name: c.tab }).click();
        if (c.open) await c.open(page);
        await page.waitForTimeout(250);
        const { overflow, culprit } = await horizontalOverflow(page);
        if (overflow > 0) failures.push(`${c.name}: ${overflow}px wider than viewport (${culprit})`);
      }
      await ctx.close();
      expect(failures, failures.join("\n")).toEqual([]);
    });
  }
}
