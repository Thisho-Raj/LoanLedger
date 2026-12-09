import { expect, test } from "@playwright/test";

const password = "E2e-secure-pass-1";

test("register, add a loan, record a payment, read the passbook", async ({ page }, info) => {
  const email = `e2e-${info.project.name}-${Date.now()}@example.com`;
  const mobile = info.project.name === "mobile";

  await page.goto("/register");
  await page.getByLabel("Your name").fill("E2E Borrower");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Start your ledger with a loan" })).toBeVisible();

  // Add a loan: ₹1,00,000 at 12% for 12 months → EMI ₹8,884.88
  await page.getByRole("link", { name: "Add a loan" }).first().click();
  await page.getByLabel("Loan name").fill("Bike loan");
  await page.getByLabel("Sanctioned principal").fill("100000");
  await page.getByLabel("Date", { exact: true }).fill("2025-01-01");
  await page.getByLabel("Amount", { exact: true }).fill("100000");
  await page.getByLabel("Annual interest rate (%)").fill("12");
  await page.getByLabel("Tenure (months)").fill("12");
  await page.getByLabel("First EMI date").fill("2025-02-01");
  await page.getByRole("button", { name: "Save loan" }).first().click();

  await expect(page.getByRole("heading", { name: /Bike loan/ })).toBeVisible();
  await expect(page.getByText("₹8,884.88").first()).toBeVisible();

  // Record the first EMI; the live preview shows the split before saving.
  await page.getByRole("button", { name: "Record payment" }).last().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Date paid").fill("2025-02-01");
  await dialog.getByLabel("Amount paid").fill("8884.88");
  await expect(dialog.getByText("₹1,000.00")).toBeVisible(); // interest for the first month
  await dialog.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText(/recorded/).first()).toBeVisible();

  // Passbook: history above the Today perforation, projection below.
  await page.getByRole("tab", { name: "Amortisation schedule" }).click();
  await expect(page.getByText("Today · projected below")).toBeVisible();
  await expect(page.getByText("₹92,115.12").first()).toBeVisible();
  await expect(page.getByText("Estimated").first()).toBeVisible();

  // Duplicate submissions are caught.
  await page.getByRole("button", { name: "Record payment" }).last().click();
  await dialog.getByLabel("Date paid").fill("2025-02-01");
  await dialog.getByLabel("Amount paid").fill("8884.88");
  await dialog.getByRole("button", { name: "Record payment" }).click();
  await expect(dialog.getByText("This looks like a duplicate.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Standalone calculator: published reference value.
  if (mobile) await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Loan Calculator" }).click();
  await page.getByLabel("Loan amount").first().fill("1000000");
  await page.getByLabel("Loan amount").first().press("Enter");
  await page.getByLabel("Interest rate").first().fill("10");
  await page.getByLabel("Interest rate").first().press("Enter");
  await page.getByLabel("Tenure").first().fill("240");
  await page.getByLabel("Tenure").first().press("Enter");
  await expect(page.getByText("₹9,650.22")).toBeVisible();
});

test("unauthenticated visitors are sent to sign in", async ({ page }) => {
  await page.goto("/transactions");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Sign in to your ledger" })).toBeVisible();
});
