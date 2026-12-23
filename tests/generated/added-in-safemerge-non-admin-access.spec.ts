import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

// TC-12 is about a signed-in user who is NOT an administrator. The only account this run
// was given is "user" (Test Userone), and staging holds it as an administrator (the Users
// list shows the Admin badge, and its sales row has administrator=true).
// BLOCKED: these tests check that precondition first and FAIL with a clear message while
// the account is an administrator. Provide a non-administrator test account for TC-12;
// asserting the absence of admin controls with an admin account would be meaningless.
// Nothing is seeded.
test.use({ storageState: ".safemerge/auth/user.json" });

type Me = { administrator: boolean; last_name: string };

async function readOwnSalesRow(page: Page, request: APIRequestContext, path: string): Promise<Me> {
  const authorised = page.waitForRequest((r) => {
    const h = r.headers();
    return r.url().includes("/rest/v1/") && Boolean(h["authorization"]) && h["authorization"] !== `Bearer ${h["apikey"]}`;
  });
  await page.goto(path);
  const req = await authorised;
  const h = req.headers();
  const base = new URL(req.url()).origin;
  const headers = { apikey: h["apikey"], Authorization: h["authorization"] };
  const jwt = h["authorization"].split(" ")[1];
  const sub = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString()).sub;
  const sales = await request.get(`${base}/rest/v1/sales?select=administrator,last_name&user_id=eq.${sub}`, { headers });
  expect(sales.ok()).toBeTruthy();
  const [me] = await sales.json();
  return me;
}

// covers: TC-12
test("a non-administrator opens Settings and finds no controls to change the CRM configuration", async ({ page, request }) => {
  const lastName = process.env.TEST_USER_LAST_NAME;
  if (!lastName) throw new Error("TEST_USER_LAST_NAME is not set");
  const me = await readOwnSalesRow(page, request, "/#/profile");
  expect(me.last_name).toBe(lastName);
  expect(me.administrator, "TC-12 needs a non-administrator account, but TEST_USER is an administrator").toBe(false);

  // the session is real: the profile shows this person's own name
  await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
  await expect(page.getByText(lastName, { exact: true })).toBeVisible();

  await page.goto("/#/settings");
  await expect(page.getByRole("link", { name: "Contacts" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "App Title" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reset to Defaults" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Pipeline Statuses" })).toHaveCount(0);
});

// covers: TC-12
test("a non-administrator opens the Sales team page and cannot create or manage users", async ({ page, request }) => {
  const lastName = process.env.TEST_USER_LAST_NAME;
  if (!lastName) throw new Error("TEST_USER_LAST_NAME is not set");
  const me = await readOwnSalesRow(page, request, "/#/profile");
  expect(me.last_name).toBe(lastName);
  expect(me.administrator, "TC-12 needs a non-administrator account, but TEST_USER is an administrator").toBe(false);

  await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
  await expect(page.getByText(lastName, { exact: true })).toBeVisible();

  await page.goto("/#/sales");
  await expect(page.getByRole("link", { name: "Contacts" })).toBeVisible();
  await expect(page.getByRole("link", { name: "New user" })).toHaveCount(0);
  await expect(page.getByRole("switch", { name: "Admin" })).toHaveCount(0);
  await expect(page.getByRole("row", { name: new RegExp(`${lastName}.*Admin`) })).toHaveCount(0);
});
