import { test, expect, type Page } from "@playwright/test";

test.use({ storageState: ".safemerge/auth/user.json" });

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Contacts created by a test, tracked before they are created.
const created: { first: string; last: string }[] = [];

async function searchContacts(page: Page, term: string) {
  await page.goto("/#/contacts");
  const search = page.getByRole("textbox", { name: "Search name, company..." });
  await expect(search).toBeVisible();
  await search.fill(term);
  await expect(page).toHaveURL(new RegExp(escapeRegExp(encodeURIComponent(term))));
}

test.afterEach(async ({ page }) => {
  for (const contact of created.splice(0)) {
    try {
      await searchContacts(page, contact.last);
      const row = page.getByRole("link", { name: new RegExp(escapeRegExp(contact.last)) });
      await row.first().click({ timeout: 5000 });
      await expect(page).toHaveURL(/#\/contacts\/\d+\/show/, { timeout: 5000 });
      await page.getByRole("button", { name: /^Delete/i }).first().click({ timeout: 5000 });
      // Keep the pointer off the notice so it is not paused.
      await page.mouse.move(0, 0);
      await expect(page.getByRole("button", { name: "Undo" })).toBeHidden({ timeout: 20000 });
    } catch {
      // teardown must never fail the test
    }
  }
});

// covers: TC-4
test("the test user creates a contact at Some Company and finds it in the Contacts list", async ({ page }) => {
  const stamp = Date.now();
  const first = `SafeMerge${stamp}`;
  const last = `Created${stamp}`;
  const company = "Some Company";
  created.push({ first, last });

  await page.goto("/#/contacts");
  await page.getByRole("link", { name: "Create contact" }).click();
  await expect(page).toHaveURL(/#\/contacts\/create/);
  await expect(page.getByRole("textbox", { name: "First name" })).toBeVisible();

  await page.getByRole("textbox", { name: "First name" }).fill(first);
  await page.getByRole("textbox", { name: "Last name" }).fill(last);
  await expect(page.getByRole("textbox", { name: "First name" })).toHaveValue(first);
  await expect(page.getByRole("textbox", { name: "Last name" })).toHaveValue(last);

  const companyPicker = page.getByRole("combobox", { name: "Company" });
  await companyPicker.click();
  await page.keyboard.type(company);
  // Staging holds more than one company named "Some Company"; they are identical
  // choices for this test, so take the first in the list that is open.
  const option = page
    .getByRole("option", { name: company, exact: true })
    .filter({ visible: true })
    .first();
  await expect(option).toBeVisible();
  await option.click();
  await expect(companyPicker).toContainText(company);

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/#\/contacts\/\d+\/show/);
  await expect(page.getByRole("heading", { name: `${first} ${last}` })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(company);

  await page.getByRole("link", { name: "Contacts", exact: true }).click();
  await expect(page).toHaveURL(/#\/contacts/);
  const search = page.getByRole("textbox", { name: "Search name, company..." });
  await search.fill(last);
  await expect(page).toHaveURL(new RegExp(escapeRegExp(encodeURIComponent(last))));

  const row = page.getByRole("link", { name: new RegExp(escapeRegExp(last)) });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(first);
  await expect(row).toContainText(last);
  await expect(row).toContainText(company);
});
