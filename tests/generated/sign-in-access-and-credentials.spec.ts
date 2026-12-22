import { test, expect } from "@playwright/test";

// Every test here is about signing in, so each one starts with no session.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe("Sign in", () => {
  // covers: TC-1
  test("a visitor without an account who opens Contacts is sent to Sign in and sees no contacts", async ({ page }) => {
    const lastName = process.env.TEST_DATA_CONTACT_1_LAST_NAME;
    if (!lastName) throw new Error("TEST_DATA_CONTACT_1_LAST_NAME is not set");

    await page.goto("/#/contacts");

    await expect(page).toHaveURL(/#\/login/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
    // The contact the owner seeded must not leak to a signed-out visitor.
    await expect(page.getByText(lastName)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Contacts", exact: true })).toHaveCount(0);
  });

  // covers: TC-2
  test("the test user signs in with valid credentials and reaches the CRM with its navigation and data", async ({ page }) => {
    const email = process.env.TEST_USER_EMAIL;
    const password = process.env.TEST_USER_PASSWORD;
    const lastName = process.env.TEST_DATA_CONTACT_1_LAST_NAME;
    if (!email || !password) throw new Error("TEST_USER_EMAIL / TEST_USER_PASSWORD are not set");
    if (!lastName) throw new Error("TEST_DATA_CONTACT_1_LAST_NAME is not set");

    await page.goto("/#/login");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await expect(page.getByLabel("Email")).toHaveValue(email);
    await page.getByRole("button", { name: "Sign in" }).click();

    const contactsLink = page.getByRole("link", { name: "Contacts", exact: true });
    await expect(contactsLink).toBeVisible();
    await expect(page.getByRole("link", { name: "Companies", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Deals", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in" })).toHaveCount(0);

    // Prove the session is real: the owner's contact loads from the live backend.
    await contactsLink.click();
    await expect(page).toHaveURL(/#\/contacts/);
    await expect(page.getByText(lastName).first()).toBeVisible();
  });

  // covers: TC-3
  test("the test user mistypes the password and is refused with an error, staying on Sign in", async ({ page }) => {
    const email = process.env.TEST_USER_EMAIL;
    const password = process.env.TEST_USER_PASSWORD;
    if (!email || !password) throw new Error("TEST_USER_EMAIL / TEST_USER_PASSWORD are not set");
    const wrongPassword = `${password}-wrong-${Date.now()}`;

    await page.goto("/#/login");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(wrongPassword);
    await page.getByRole("button", { name: "Sign in" }).click();

    const notifications = page.getByRole("region", { name: /Notifications/ });
    await expect(notifications).toContainText(/invalid|credentials|error/i);
    await expect(page).toHaveURL(/#\/login/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveValue(email);
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
    await expect(page.getByRole("link", { name: "Contacts", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Deals", exact: true })).toHaveCount(0);
  });
});
