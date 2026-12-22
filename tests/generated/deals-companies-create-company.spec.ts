import { test, expect, type Page } from "@playwright/test";

test.use({ storageState: ".safemerge/auth/user.json" });

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Records created by the tests, deleted in afterEach through the same Supabase REST API the app uses.
const createdCompanies: string[] = [];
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
      for (const name of createdCompanies) {
        await request
          .delete(`${api.base}companies?name=eq.${encodeURIComponent(name)}`, { headers: api.headers })
          .catch(() => undefined);
      }
    }
  } catch {
    // teardown never fails a test
  }
  createdCompanies.length = 0;
});

// Fills and submits the Create Company form, then waits for the new company's page.
async function createCompanyThroughForm(page: Page, name: string) {
  const first = process.env.TEST_USER_FIRST_NAME;
  const last = process.env.TEST_USER_LAST_NAME;
  if (!first || !last) throw new Error("TEST_USER_FIRST_NAME / TEST_USER_LAST_NAME are not set");

  await page.goto("/#/companies/create");
  // The form resets its defaults once the signed-in identity arrives; wait for that before typing.
  await expect(page.getByRole("combobox", { name: "Account manager" })).toContainText(`${first} ${last}`);

  const nameBox = page.getByRole("textbox", { name: "Company name" });
  await nameBox.fill(name);
  await expect(nameBox).toHaveValue(name);

  await page.getByRole("combobox", { name: "Sector" }).click();
  const sector = page.getByRole("option", { name: "Information Technology", exact: true });
  await expect(sector).toBeVisible();
  await sector.click();
  await expect(page.getByRole("combobox", { name: "Sector" })).toHaveText(/Information Technology/);

  await page.getByRole("combobox", { name: "Size" }).click();
  const size = page.getByRole("option", { name: "10-49 employees", exact: true });
  await expect(size).toBeVisible();
  await size.click();
  await expect(page.getByRole("combobox", { name: "Size" })).toHaveText(/10-49 employees/);

  // Everything typed is still in place right before submitting.
  await expect(nameBox).toHaveValue(name);
  await expect(page.getByRole("combobox", { name: "Sector" })).toHaveText(/Information Technology/);

  await page.getByRole("button", { name: "Create Company" }).click();
  await expect(page).toHaveURL(/#\/companies\/\d+\/show/);
}

// covers: TC-8
test("the test user creates a company and its page shows the typed name, sector and size", async ({ page }) => {
  // Values chosen in the form; they come from the app's defaultCompanySectors and sizes lists.
  const SECTOR = "Information Technology";
  const SIZE = "10-49 employees";
  captureApi(page);
  const name = `SafeMerge-${Date.now()}`;
  createdCompanies.push(name);

  await createCompanyThroughForm(page, name);

  const heading = page.getByRole("heading", { name: new RegExp(escapeRegExp(name)) });
  await expect(heading).toBeVisible();
  await expect(heading).toContainText(name);
  await expect(page.getByRole("main")).toContainText(`Sector: ${SECTOR}`);
  await expect(page.getByRole("main")).toContainText(`Size: ${SIZE}`);
});

// covers: TC-8
test("the test user creates a company and finds it in Companies under its sector and size filters", async ({ page }) => {
  captureApi(page);
  const name = `SafeMerge-${Date.now()}`;
  createdCompanies.push(name);

  await createCompanyThroughForm(page, name);
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await page.getByRole("link", { name: "Companies", exact: true }).click();
  await expect(page).toHaveURL(/#\/companies/);
  await page.getByRole("textbox", { name: "Search" }).fill(name);
  await expect(page).toHaveURL(new RegExp(escapeRegExp(encodeURIComponent(name))));
  const card = page.getByRole("link", { name: new RegExp(escapeRegExp(name)) });
  await expect(card).toBeVisible();

  // The company stays listed when filtered by the sector and size it was created with.
  await page.getByRole("button", { name: "Information Technology", exact: true }).click();
  await expect(page).toHaveURL(/sector/);
  await expect(card).toBeVisible();
  await page.getByRole("button", { name: "10-49 employees", exact: true }).click();
  await expect(page).toHaveURL(/size/);
  await expect(card).toContainText(name);
});
