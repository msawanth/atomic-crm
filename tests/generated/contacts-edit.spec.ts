import { test, expect, type Page } from "@playwright/test";

test.use({ storageState: ".safemerge/auth/user.json" });

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Set when the seeded contact's title was changed and must be put back.
const toRestore: { last: string; title: string }[] = [];

async function openContact(page: Page, last: string) {
  await page.goto("/#/contacts");
  const search = page.getByRole("textbox", { name: "Search name, company..." });
  await expect(search).toBeVisible();
  await search.fill(last);
  await expect(page).toHaveURL(new RegExp(escapeRegExp(encodeURIComponent(last))));
  await page.getByRole("link", { name: new RegExp(escapeRegExp(last)) }).first().click();
  await expect(page).toHaveURL(/#\/contacts\/\d+\/show/);
}

test.afterEach(async ({ page }) => {
  for (const item of toRestore.splice(0)) {
    try {
      await openContact(page, item.last);
      await page.getByRole("link", { name: /^Edit/i }).first().click({ timeout: 5000 });
      const title = page.getByRole("textbox", { name: "Title" });
      await title.fill(item.title, { timeout: 5000 });
      await page.getByRole("button", { name: "Save" }).click({ timeout: 5000 });
      // Keep the pointer off the notice: hovering it pauses it and the save is never sent.
      await page.mouse.move(0, 0);
      await expect(page.getByRole("button", { name: "Undo" })).toBeHidden({ timeout: 20000 });
    } catch {
      // teardown must never fail the test
    }
  }
});

// covers: TC-5
test("the test user edits a contact's title and sees it saved on the contact page and in the list", async ({ page }) => {
  const last = process.env.TEST_DATA_CONTACT_1_LAST_NAME;
  const oldTitle = process.env.TEST_DATA_CONTACT_1_TITLE;
  if (!last || !oldTitle) throw new Error("TEST_DATA_CONTACT_1_* is not set");
  const newTitle = `SafeMerge Title ${Date.now()}`;
  toRestore.push({ last, title: oldTitle });

  await openContact(page, last);
  await expect(page.getByRole("heading", { name: new RegExp(escapeRegExp(last)) })).toBeVisible();

  await page.getByRole("link", { name: /^Edit/i }).first().click();
  const titleInput = page.getByRole("textbox", { name: "Title" });
  await expect(titleInput).toBeVisible();
  await titleInput.fill(newTitle);
  await expect(titleInput).toHaveValue(newTitle);
  await page.getByRole("button", { name: "Save" }).click();

  await expect(page).toHaveURL(/#\/contacts\/\d+\/show/);
  await expect(page.getByText(newTitle).first()).toBeVisible();
  await expect(page.getByText(`${oldTitle} at`)).toHaveCount(0);

  // The edit is undoable: it is only sent once the Undo notice has gone.
  // Move the pointer away from the notice (it rests where Save was), since hovering pauses it.
  await page.mouse.move(0, 0);
  await expect(page.getByRole("button", { name: "Undo" })).toBeHidden({ timeout: 20000 });
  await page.reload();
  await expect(page.getByRole("heading", { name: new RegExp(escapeRegExp(last)) })).toBeVisible();
  await expect(page.getByText(newTitle).first()).toBeVisible();

  await page.getByRole("link", { name: "Contacts", exact: true }).click();
  const search = page.getByRole("textbox", { name: "Search name, company..." });
  await expect(search).toBeVisible();
  await search.fill(last);
  await expect(page).toHaveURL(new RegExp(escapeRegExp(encodeURIComponent(last))));
  const row = page.getByRole("link", { name: new RegExp(escapeRegExp(last)) }).first();
  await expect(row).toContainText(newTitle);
  await expect(row).not.toContainText(`${oldTitle} at`);
});
