import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

test.use({ storageState: ".safemerge/auth/user.json" });

// Seeding goes straight to the Supabase REST API the app itself uses, with the token
// taken off the app's own first authorised request.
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

// covers: TC-10
test("the test user moves a deal to Proposal Sent with a new amount and the board keeps it after a reload", async ({ page, request }) => {
  const stamp = Date.now();
  const dealName = `SafeMerge Deal ${stamp}`;
  session = await openSupabaseSession(page, request, "/#/deals");
  const now = new Date().toISOString();
  const companyId = await insert(request, session, "companies", { name: `SafeMerge DealCo ${stamp}`, sales_id: session.salesId });
  await insert(request, session, "deals", {
    name: dealName, company_id: companyId, contact_ids: [], categories: ["other"], stage: "opportunity",
    amount: 1000, index: 0, sales_id: session.salesId, created_at: now, updated_at: now,
    expected_closing_date: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  });

  await page.reload();
  await page.getByText(dealName).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: dealName })).toBeVisible();
  await expect(dialog).toContainText("Opportunity");
  await expect(dialog).toContainText(/1\.00K/);

  await dialog.getByRole("link", { name: "Edit", exact: true }).click();
  // The edit form labels the amount field "Budget" (spinbutton).
  const amount = page.getByRole("spinbutton", { name: "Budget" });
  await expect(amount).toHaveValue("1000");
  const stage = page.getByRole("combobox", { name: "Stage" });
  await stage.click();
  const option = page.getByRole("option", { name: "Proposal Sent", exact: true });
  await expect(option).toBeVisible();
  await option.click();
  await expect(stage).toContainText("Proposal Sent");
  await amount.fill("54321");
  await page.getByRole("dialog").getByRole("toolbar").getByRole("button", { name: "Save" }).click();

  // The show dialog formats amounts compactly with 3+ significant digits: 54321 -> "$54.321K".
  await expect(page).toHaveURL(/#\/deals\/\d+\/show/);
  await expect(page.getByRole("link", { name: "Back to deal" })).toHaveCount(0);
  await expect(page.getByRole("dialog")).toContainText("Proposal Sent");
  await expect(page.getByRole("dialog")).toContainText("$54.321K");

  await page.goto("/#/deals");
  await page.reload();
  const card = page.getByText(dealName);
  await expect(card).toBeVisible();
  await expect(page.getByText(/\$54\.3\d*K/).first()).toBeVisible();
  await card.click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: dealName })).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("Proposal Sent");
  await expect(page.getByRole("dialog")).toContainText("$54.321K");
});
