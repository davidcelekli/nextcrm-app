import { test, expect, Page } from "@playwright/test";
import { Pool } from "pg";

// Temporary probe, not part of the pull request: what the two forms save, per browser language.
const ID = "7f1f4a0e-3c55-4a2b-9d57-0c8f6f0f2b11";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
test.afterAll(() => pool.end());
test.describe.configure({ retries: 0, timeout: 240_000 });
test.use({ actionTimeout: 20_000 });

const seed = async (budget: string, revenue: string) => {
  await pool.query(`DELETE FROM "crm_Opportunities" WHERE id = $1`, [ID]);
  await pool.query(`INSERT INTO "crm_Opportunities" (id, name, close_date, budget, expected_revenue, status, "updatedAt", account, assigned_to, "createdBy", sales_stage, type)
    SELECT $1, 'Probe', now() + interval '30 days', $2, $3, 'ACTIVE', now(), account, assigned_to, "createdBy", sales_stage, type FROM "crm_Opportunities" WHERE name = 'Seed Demo Opportunity' LIMIT 1`, [ID, budget, revenue]);
};
const row = async (where: string, value: string) =>
  (await pool.query(`SELECT budget::text, expected_revenue::text FROM "crm_Opportunities" WHERE ${where} = $1`, [value])).rows[0];

async function openEdit(page: Page, locale = "en") {
  await page.goto(`/${locale}/crm/opportunities/${ID}`);
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.getByTestId("opportunity-detail-actions-btn").click();
  await page.getByRole("menuitem").first().click();
  await page.waitForSelector('[role="dialog"][data-state="open"] input[name="budget"]');
}
async function submit(page: Page) {
  const dialog = page.locator('[role="dialog"][data-state="open"]');
  await dialog.locator('[type="submit"]').click();
  const closed = await dialog.waitFor({ state: "detached", timeout: 6000 }).then(() => true, () => false);
  if (closed) return { result: "saved" };
  const native = await page.locator('input[name="budget"], input[name="expected_revenue"]').evaluateAll((all) => (all as HTMLInputElement[]).map((n) => n.validationMessage).filter(Boolean));
  const shown = await dialog.locator('[id$="-form-item-message"]').allTextContents();
  return { result: "not saved", native, shown };
}
const log = (o: object) => console.log("PROBE " + JSON.stringify(o));

for (const lang of ["en-US", "de-DE", "cs-CZ"]) {
  test(`edit ${lang}`, async ({ browser }) => {
    const context = await browser.newContext({ locale: lang, storageState: "playwright/.auth/user.json" });
    const page = await context.newPage();
    for (const text of ["12,50", "1.250,00", "1,250", "1.250", "1250.50", "", "0", "-5"]) {
      await seed("7.00", "7.00");
      await openEdit(page);
      const input = page.locator('input[name="budget"]');
      await input.click();
      await input.press("ControlOrMeta+a");
      await input.press("Delete");
      await input.pressSequentially(text);
      const field = await input.inputValue();
      log({ form: "edit", lang, typed: text, field, ...(await submit(page)), db: (await row("id", ID)).budget });
    }
    await context.close();
  });
}

test("edit saved unchanged in every language of the app", async ({ browser }) => {
  const context = await browser.newContext({ storageState: "playwright/.auth/user.json" });
  const page = await context.newPage();
  for (const locale of ["en", "cz", "de", "uk", "nb", "ar", "sv", "hu"]) {
    await seed("1234.56", "0.50");
    await openEdit(page, locale);
    log({ form: "unchanged", locale, ...(await submit(page)), db: await row("id", ID) });
  }
  await context.close();
});

for (const lang of ["en-US", "de-DE"]) {
  test(`create ${lang}`, async ({ browser }) => {
    const context = await browser.newContext({ locale: lang, storageState: "playwright/.auth/user.json" });
    const page = await context.newPage();
    for (const text of ["12,50", "1.250,00", "1,250", "1250.50", "", "0"]) {
      const name = `New ${lang} [${text}]`;
      await page.goto("/en/crm/opportunities");
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.getByTestId("add-opportunity-btn").click();
      await page.getByLabel("Opportunity name").fill(name);
      await page.getByLabel("Expected close date").click();
      await page.locator('[role="dialog"] table button:not([disabled])').last().click();
      await page.keyboard.press("Escape");
      if (!(await page.locator('input[name="budget"]').isVisible())) { log({ form: "create", lang, typed: text, result: "PROBE BROKEN: sheet closed" }); continue; }
      for (const f of ["budget", "expected_revenue"]) { await page.locator(`input[name="${f}"]`).click(); await page.keyboard.type(text); }
      const done = await submit(page);
      log({ form: "create", lang, typed: text, ...done, db: (await row("name", name)) ?? null });
    }
    await context.close();
  });
}
