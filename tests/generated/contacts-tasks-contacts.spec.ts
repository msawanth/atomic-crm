import { test, expect, type Page } from "@playwright/test";

test.use({ storageState: ".safemerge/auth/user.json" });

// First names of every contact this file creates, recorded BEFORE the form is submitted.
const createdFirstNames: string[] = [];
// The Supabase origin and headers the signed-in app itself uses, captured for cleanup only.
let api: { origin: string; headers: Record<string, string> } | null = null;

test.beforeEach(async ({ page }) => {
  api = null;
  page.on("request", (r) => {
    if (api || !r.url().includes("/rest/v1/")) return;
    const h = r.headers();
    if (!h["authorization"] || !h["apikey"]) return;
    api = {
      origin: new URL(r.url()).origin,
      headers: { authorization: h["authorization"], apikey: h["apikey"] },
    };
  });
});

test.afterEach(async ({ request }) => {
  try {
    if (api) {
      for (const first of createdFirstNames) {
        await request
          .delete(`${api.origin}/rest/v1/contacts?first_name=eq.${encodeURIComponent(first)}`, {
            headers: api.headers,
          })
          .catch(() => undefined);
      }
    }
  } catch {
    // teardown never fails a test
  }
  createdFirstNames.length = 0;
});

async function fillNewContact(page: Page, first: string, last: string) {
  await page.goto("/#/contacts");
  await page.getByRole("link", { name: "Create contact" }).click();
  await expect(page).toHaveURL(/#\/contacts\/create/);
  await expect(page.getByRole("textbox", { name: "First name" })).toBeVisible();
  await page.getByRole("textbox", { name: "First name" }).fill(first);
  await page.getByRole("textbox", { name: "Last name" }).fill(last);
}

// covers: TC-4
test("the test user creates a contact at Some Company and finds it in the Contacts list", async ({ page }) => {
  const stamp = Date.now();
  const first = `SafeMerge${stamp}`;
  const last = `Created${stamp}`;
  createdFirstNames.push(first);

  await fillNewContact(page, first, last);
  await expect(page.getByRole("textbox", { name: "First name" })).toHaveValue(first);

  const company = page.getByRole("combobox", { name: "Company" });
  await company.click();
  // Staging lists "Some Company" twice in this picker (same data-value); either entry is the same company name.
  const option = page
    .getByRole("listbox")
    .filter({ visible: true })
    .getByRole("option", { name: "Some Company", exact: true })
    .first();
  await expect(option).toBeVisible();
  await option.click();
  await expect(company).toContainText("Some Company");

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/#\/contacts\/\d+\/show/);
  await expect(page.getByRole("heading", { name: `${first} ${last}` })).toBeVisible();

  await page.getByRole("link", { name: "Contacts", exact: true }).click();
  await expect(page).toHaveURL(/#\/contacts/);
  const row = page.getByRole("link", { name: new RegExp(`${first} ${last}`) });
  await expect(row).toBeVisible();
  await expect(row).toContainText(first);
  await expect(row).toContainText(last);
  await expect(row).toContainText("Some Company");
  // This contact was just created and has no tasks; the row shows a task count only when nb_tasks is non-zero.
  await expect(row).not.toContainText(/\btasks?\b/i);
});

// covers: TC-5
test("the test user opens a contact from the list, renames it, and the new name is saved", async ({ page }) => {
  const stamp = Date.now();
  const first = `SafeMerge${stamp}`;
  const oldLast = `Before${stamp}`;
  const newLast = `After${stamp}`;
  createdFirstNames.push(first);

  // The existing contact this test edits: created here so the edit never touches shared data.
  await fillNewContact(page, first, oldLast);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: `${first} ${oldLast}` })).toBeVisible();

  await page.getByRole("link", { name: "Contacts", exact: true }).click();
  const oldRow = page.getByRole("link", { name: new RegExp(`${first} ${oldLast}`) });
  await expect(oldRow).toBeVisible();
  // A contact this test just created has no tasks, so its row must not show a task count.
  await expect(oldRow).not.toContainText(/\d+\s*tasks?/i);
  await oldRow.click();
  await expect(page).toHaveURL(/#\/contacts\/\d+\/show/);
  await expect(page.getByRole("heading", { name: `${first} ${oldLast}` })).toBeVisible();

  await page.getByRole("link", { name: "Edit contact" }).click();
  const lastName = page.getByRole("textbox", { name: "Last name" });
  await expect(lastName).toHaveValue(oldLast);
  await lastName.fill(newLast);
  // The edit is undoable: the update request is sent only once the Undo notice closes, so wait for it.
  const saved = page.waitForResponse(
    (r) => r.url().includes("/rest/v1/contacts") && r.request().method() === "PATCH",
    { timeout: 30_000 },
  );
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: `${first} ${newLast}` })).toBeVisible();
  expect((await saved).ok()).toBeTruthy();

  await page.reload();
  await expect(page.getByRole("heading", { name: `${first} ${newLast}` })).toBeVisible();

  await page.getByRole("link", { name: "Contacts", exact: true }).click();
  const newRow = page.getByRole("link", { name: new RegExp(`${first} ${newLast}`) });
  await expect(newRow).toBeVisible();
  await expect(newRow).toContainText(newLast);
  // Still no tasks after the rename: a task count here means the API sent a wrong nb_tasks.
  await expect(newRow).not.toContainText(/\d+\s*tasks?/i);
  await expect(page.getByRole("link", { name: new RegExp(`${first} ${oldLast}`) })).toHaveCount(0);
});
