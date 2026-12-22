import { test, expect } from "@playwright/test";

// Every test in this file starts as a visitor with no session: TC-1 is about a
// signed-out visitor, and TC-2 / TC-3 are about the sign-in form itself, which
// is driven by hand with the test user's credentials from the environment.
test.use({ storageState: { cookies: [], origins: [] } });

// covers: TC-1
test("a signed-out visitor who opens the contacts list is sent to Sign in and sees no contacts", async ({ page }) => {
  const contactLastName = process.env.TEST_DATA_CONTACT_1_LAST_NAME;
  if (!contactLastName) throw new Error("TEST_DATA_CONTACT_1_LAST_NAME is not set");

  await page.goto("/#/contacts");

  await expect(page).toHaveURL(/#\/login/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  // The known contact must not leak to a visitor without a session.
  await expect(page.getByText(contactLastName)).toHaveCount(0);
});

// covers: TC-2
test("the test user signs in with a valid email and password and lands on the dashboard", async ({ page }) => {
  const email = process.env.TEST_USER_EMAIL;
  const password = process.env.TEST_USER_PASSWORD;
  const firstName = process.env.TEST_USER_FIRST_NAME;
  const lastName = process.env.TEST_USER_LAST_NAME;
  if (!email || !password) throw new Error("TEST_USER_EMAIL / TEST_USER_PASSWORD are not set");
  if (!firstName || !lastName) throw new Error("TEST_USER_FIRST_NAME / TEST_USER_LAST_NAME are not set");

  await page.goto("/#/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  await page.getByLabel("Email").fill(email);
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("link", { name: "Contacts", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Companies", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Deals", exact: true }).first()).toBeVisible();
  await expect(page).not.toHaveURL(/#\/login/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toHaveCount(0);

  // The application resolved the signed-in person from its own sales table:
  // it must be this account, by the name the environment gives for it.
  await expect
    .poll(async () =>
      page.evaluate(() => window.localStorage.getItem("RaStore.auth.current_sale") ?? ""),
    )
    .toContain(firstName);
  await expect
    .poll(async () =>
      page.evaluate(() => window.localStorage.getItem("RaStore.auth.current_sale") ?? ""),
    )
    .toContain(lastName);
});

// covers: TC-3
test("a sign-in with a wrong password is refused with an error and stays on Sign in", async ({ page }) => {
  const email = process.env.TEST_USER_EMAIL;
  const password = process.env.TEST_USER_PASSWORD;
  if (!email || !password) throw new Error("TEST_USER_EMAIL / TEST_USER_PASSWORD are not set");
  const wrongPassword = `${password}-wrong-${Date.now()}`;

  await page.goto("/#/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(wrongPassword);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByText(/invalid login credentials/i)).toBeVisible();
  await expect(page).toHaveURL(/#\/login/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await expect(page.getByRole("link", { name: "Deals", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Companies", exact: true })).toHaveCount(0);
});
