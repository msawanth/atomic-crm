import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

test.use({ storageState: ".safemerge/auth/user.json" });

// Seeding goes straight to the Supabase REST API the app itself uses. The address, the
// publishable key and the signed-in user's token are read off the app's own first
// authorised request, so nothing secret is written here.
type Supa = { base: string; headers: Record<string, string>; salesId: number };
let session: Supa | undefined;
const created: { table: string; id: number }[] = [];

async function openSupabaseSession(page: Page, request: APIRequestContext, path: string): Promise<Supa> {
  const authorised = page.waitForRequest((r) => {
    const h = r.headers();
    return r.url().includes("/rest/v1/") && Boolean(h["authorization"]) && h["authorization"] !== `Bearer ${h["apikey"]}`;
  });
  await page.goto(path);
  const req = await authorised;
  const h = req.headers();
  const base = new URL(req.url()).origin;
  const headers = {
    apikey: h["apikey"],
    Authorization: h["authorization"],
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
  const jwt = h["authorization"].split(" ")[1];
  const sub = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString()).sub;
  const sales = await request.get(`${base}/rest/v1/sales?select=id&user_id=eq.${sub}`, { headers });
  expect(sales.ok()).toBeTruthy();
  const [me] = await sales.json();
  return { base, headers, salesId: me.id };
}

async function insert(request: APIRequestContext, s: Supa, table: string, data: Record<string, unknown>): Promise<number> {
  const response = await request.post(`${s.base}/rest/v1/${table}`, { headers: s.headers, data });
  expect(response.ok(), await response.text()).toBeTruthy();
  const [row] = await response.json();
  created.push({ table, id: row.id });
  return row.id;
}

test.afterEach(async ({ request }) => {
  const s = session;
  for (const { table, id } of [...created].reverse()) {
    try {
      if (s) await request.delete(`${s.base}/rest/v1/${table}?id=eq.${id}`, { headers: s.headers });
    } catch {
      // teardown never fails the test
    }
  }
  created.length = 0;
  session = undefined;
});

// covers: TC-9
test("the test user deletes a contact and it is gone from Contacts and from its company", async ({ page, request }) => {
  const stamp = Date.now();
  const companyName = `AAA SafeMerge Co ${stamp}`;
  const contactName = `SafeMerge Del${stamp}`;
  session = await openSupabaseSession(page, request, "/#/contacts");
  const now = new Date().toISOString();
  const companyId = await insert(request, session, "companies", { name: companyName, sales_id: session.salesId });
  await insert(request, session, "contacts", {
    first_name: "SafeMerge", last_name: `Del${stamp}`, gender: "male", status: "warm",
    company_id: companyId, sales_id: session.salesId, tags: [], email_jsonb: [], phone_jsonb: [],
    first_seen: now, last_seen: now, has_newsletter: false,
  });

  await page.reload();
  const contactLink = page.getByRole("link", { name: new RegExp(contactName) });
  await expect(contactLink).toBeVisible();
  await expect(contactLink).toContainText(companyName);

  const row = page.locator("div").filter({ has: contactLink }).last();
  await row.getByRole("checkbox").click();
  await expect(page.getByText("1 item selected")).toBeVisible();
  await page.getByRole("button", { name: /^Delete/ }).click();
  await page.mouse.move(0, 0);
  await expect(contactLink).toHaveCount(0);
  // the delete is undoable: it is only sent once the notice has gone
  await expect(page.getByRole("button", { name: "Undo" })).toBeHidden({ timeout: 15_000 });

  await page.reload();
  await expect(page.getByRole("link", { name: "Create contact" })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(contactName) })).toHaveCount(0);

  await page.getByRole("link", { name: "Companies", exact: true }).click();
  await expect(page).toHaveURL(/#\/companies/);
  // the company card's own title is drawn from the companies list answer
  await expect(page.getByRole("heading", { level: 6, name: companyName, exact: true })).toBeVisible();
  await page.getByText(companyName).first().click();
  await expect(page).toHaveURL(/#\/companies\/\d+\/show/);
  await expect(page.getByText(companyName).first()).toBeVisible();
  // the show page's title is drawn from the single-company answer and must be the name this test seeded
  await expect(page.getByRole("heading", { level: 5, name: companyName, exact: true })).toBeVisible();
  await expect(page.getByText(contactName)).toHaveCount(0);
});
