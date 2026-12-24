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

// The app talks to Supabase through its SDK, and no Supabase URL or key is among the
// environment variables. So the API origin, the apikey and the user's bearer token are
// taken at run time from the first signed-in request the application itself makes.
const api = { origin: "", apikey: "", authorization: "" };
const seededFirstNames: string[] = [];

test.describe("Sign in against data the test seeds", () => {
  test.beforeAll(async ({ browser }) => {
    test.setTimeout(60_000);
    const email = process.env.TEST_USER_EMAIL;
    const password = process.env.TEST_USER_PASSWORD;
    if (!email || !password) throw new Error("TEST_USER_EMAIL / TEST_USER_PASSWORD are not set");
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    try {
      await page.goto("/#/login");
      await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
      // A request carrying the user's JWT, not the anonymous key used before sign-in.
      const signedIn = page
        .waitForRequest(
          (req) => {
            const h = req.headers();
            return (
              req.url().includes("/rest/v1/") &&
              Boolean(h["apikey"]) &&
              Boolean(h["authorization"]) &&
              h["authorization"] !== `Bearer ${h["apikey"]}`
            );
          },
          { timeout: 20_000 },
        )
        .catch(() => null);
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      const req = await signedIn;
      if (!req) throw new Error(`${email} made no signed-in request to the API within 20s: the sign-in failed`);
      api.origin = new URL(req.url()).origin;
      api.apikey = req.headers()["apikey"];
      api.authorization = req.headers()["authorization"];
    } finally {
      await context.close();
    }
  });

  test.afterEach(async ({ request }) => {
    for (const firstName of seededFirstNames) {
      try {
        await request.delete(`${api.origin}/rest/v1/contacts?first_name=eq.${encodeURIComponent(firstName)}`, {
          headers: { apikey: api.apikey, Authorization: api.authorization },
        });
      } catch {
        // teardown never fails the test
      }
    }
    seededFirstNames.length = 0;
  });

  // covers: TC-13
  test("the test user signs in with valid credentials and finds the contact this test seeded in Contacts", async ({ page, request }) => {
    const email = process.env.TEST_USER_EMAIL;
    const password = process.env.TEST_USER_PASSWORD;
    if (!email || !password) throw new Error("TEST_USER_EMAIL / TEST_USER_PASSWORD are not set");
    const stamp = Date.now();
    const firstName = `SafeMerge${stamp}`;
    const lastName = `Signin${stamp}`;
    const title = `Auditor ${stamp}`;
    const now = new Date().toISOString();

    seededFirstNames.push(firstName);
    const created = await request.post(`${api.origin}/rest/v1/contacts`, {
      headers: {
        apikey: api.apikey,
        Authorization: api.authorization,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      data: { first_name: firstName, last_name: lastName, title, first_seen: now, last_seen: now, tags: [], email_jsonb: [], phone_jsonb: [] },
    });
    expect(created.ok(), await created.text()).toBeTruthy();
    const [contact] = await created.json();

    await page.goto("/#/login");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();

    const contactsLink = page.getByRole("link", { name: "Contacts", exact: true });
    await expect(contactsLink).toBeVisible();
    await expect(page.getByRole("link", { name: "Companies", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Deals", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in" })).toHaveCount(0);

    await contactsLink.click();
    await expect(page).toHaveURL(/#\/contacts/);
    const row = page.getByRole("link", { name: new RegExp(`${firstName} ${lastName}`) });
    await expect(row).toBeVisible();
    await expect(row).toContainText(`${firstName} ${lastName}`);
    await expect(row).toContainText(title);
    // This contact was just created with no tasks, and the row shows a task count only when
    // nb_tasks is non-zero: any "N task(s)" here means the API reported tasks it does not have.
    await expect(row).not.toContainText(/\btasks?\b/i);

    await row.click();
    await expect(page).toHaveURL(new RegExp(`#/contacts/${contact.id}/show`));
  });
});
