import { test, expect } from "@playwright/test";

test.use({
  storageState: ".safemerge/auth/user.json",
  locale: "en-US",
  timezoneId: "UTC",
});

// Task texts this file creates, recorded BEFORE the form is submitted.
const createdTasks: string[] = [];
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
      for (const text of createdTasks) {
        await request
          .delete(`${api.origin}/rest/v1/tasks?text=eq.${encodeURIComponent(text)}`, {
            headers: api.headers,
          })
          .catch(() => undefined);
      }
    }
  } catch {
    // teardown never fails a test
  }
  createdTasks.length = 0;
});

// covers: TC-6
test("the test user adds a task to a contact and finds it on the Tasks page", async ({ page, browser }) => {
  const lastName = process.env.TEST_DATA_CONTACT_1_LAST_NAME;
  if (!lastName) throw new Error("TEST_DATA_CONTACT_1_LAST_NAME is not set");
  const taskText = `SafeMerge task ${Date.now()}`;
  const ymd = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const dueShown = new Date(`${ymd}T10:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC" });
  createdTasks.push(taskText);

  await page.goto("/#/contacts");
  const contactRow = page.getByRole("link", { name: new RegExp(lastName) });
  await expect(contactRow).toBeVisible();
  await contactRow.click();
  await expect(page).toHaveURL(/#\/contacts\/\d+\/show/);
  await expect(page.getByRole("heading", { name: new RegExp(lastName) })).toBeVisible();

  await page.getByRole("button", { name: /add task/i }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const description = dialog.getByRole("textbox", { name: "Description" });
  await description.fill(taskText);
  await expect(description).toHaveValue(taskText);
  const due = dialog.getByRole("textbox", { name: "Due date" });
  await due.fill(`${ymd}T10:00`);
  await expect(due).toHaveValue(`${ymd}T10:00`);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(taskText)).toBeVisible();

  // The Tasks page is the phone layout's screen; open it as the same user on a phone-sized window.
  const mobile = await browser.newContext({
    storageState: ".safemerge/auth/user.json",
    baseURL: test.info().project.use.baseURL,
    viewport: { width: 390, height: 844 },
    locale: "en-US",
    timezoneId: "UTC",
  });
  try {
    const phone = await mobile.newPage();
    await phone.goto("/#/tasks");
    await expect(phone.getByRole("heading", { name: "Tasks" })).toBeVisible();
    await expect(phone.getByText(taskText)).toBeVisible();
    const taskCard = phone
      .locator("div")
      .filter({ hasText: taskText })
      .filter({ hasText: dueShown })
      .filter({ hasText: lastName })
      .last();
    await expect(taskCard).toBeVisible();
    await expect(taskCard).toContainText(dueShown);
    await expect(taskCard).toContainText(lastName);
  } finally {
    await mobile.close();
  }
});
