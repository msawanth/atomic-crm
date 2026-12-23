import { test, expect, type Page } from "@playwright/test";

test.use({ storageState: ".safemerge/auth/user.json" });

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const createdDeals: string[] = [];
let api: { base: string; headers: Record<string, string> } | null = null;

function captureApi(page: Page) {
  page.on("request", (req) => {
    const url = req.url();
    const idx = url.indexOf("/rest/v1/");
    const headers = req.headers();
    if (idx > -1 && headers["authorization"] && headers["apikey"]) {
      api = {
        base: url.slice(0, idx + "/rest/v1/".length),
        headers: { authorization: headers["authorization"], apikey: headers["apikey"] },
      };
    }
  });
}

test.afterEach(async ({ request }) => {
  try {
    if (api) {
      for (const name of createdDeals) {
        await request
          .delete(`${api.base}deals?name=eq.${encodeURIComponent(name)}`, { headers: api.headers })
          .catch(() => undefined);
      }
    }
  } catch {
    // teardown never fails a test
  }
  createdDeals.length = 0;
});

// covers: TC-7
test("the test user creates a deal and sees it on the Deals board in the chosen stage", async ({ page }) => {
  const companyName = process.env.TEST_DATA_COMPANY_1_NAME;
  if (!companyName) throw new Error("TEST_DATA_COMPANY_1_NAME is not set");
  captureApi(page);
  const name = `SafeMerge-${Date.now()}`;
  const amount = 12300;
  const amountText = amount.toLocaleString("en-US", {
    notation: "compact",
    style: "currency",
    currency: "USD",
    currencyDisplay: "narrowSymbol",
    minimumSignificantDigits: 3,
  });
  createdDeals.push(name);

  await page.goto("/#/deals");
  await page.getByRole("link", { name: "Add Deal" }).click();
  await expect(page).toHaveURL(/#\/deals\/create/);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  await dialog.getByLabel(/^name/i).fill(name);
  await dialog.getByLabel(/budget|amount/i).fill(String(amount));

  await dialog.getByRole("combobox", { name: /company/i }).click();
  // Staging holds more than one company record named like the seeded company; every match is
  // a company with exactly that name, so the first one is a valid choice.
  const company = page.getByRole("option", { name: companyName, exact: true }).first();
  await expect(company).toBeVisible();
  await company.click();
  await expect(dialog.getByRole("combobox", { name: /company/i })).toContainText(companyName);

  await dialog.getByRole("combobox", { name: /stage/i }).click();
  const stage = page.getByRole("option", { name: "Opportunity", exact: true });
  await expect(stage).toBeVisible();
  await stage.click();
  await expect(dialog.getByRole("combobox", { name: /stage/i })).toContainText("Opportunity");

  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/#\/deals\/?$/);

  // The board card reads "<company> - <deal name>" followed by the amount.
  const card = page.getByRole("button", { name: new RegExp(escapeRegExp(name)) });
  await expect(card).toBeVisible();
  await expect(card).toContainText(`${companyName} - ${name}`);
  await expect(card).toContainText(amountText);
  await expect(page.getByRole("heading", { name: "Opportunity" })).toBeVisible();

  await card.click();
  await expect(page).toHaveURL(/#\/deals\/\d+\/show/);
  const show = page.getByRole("dialog");
  await expect(show.getByRole("heading", { name: new RegExp(escapeRegExp(name)) })).toContainText(name);
  await expect(show).toContainText("Opportunity");
  await expect(show).toContainText(amountText);
});
