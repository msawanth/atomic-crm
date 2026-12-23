import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

// The open Tasks list (/#/tasks) is only rendered by the mobile layout; on desktop the
// route shows an empty page. Use a phone-sized viewport so the app renders MobileTasksList.
test.use({ storageState: ".safemerge/auth/user.json", viewport: { width: 390, height: 844 } });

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

// covers: TC-11
test("the test user marks a task as done and it stays in the Tasks list, ticked and crossed out", async ({ page, request }) => {
  const stamp = Date.now();
  const taskText = `SafeMerge task ${stamp}`;
  session = await openSupabaseSession(page, request, "/#/tasks");
  const now = new Date().toISOString();
  const contactId = await insert(request, session, "contacts", {
    first_name: "SafeMerge", last_name: `Task${stamp}`, gender: "male", status: "warm",
    sales_id: session.salesId, tags: [], email_jsonb: [], phone_jsonb: [],
    first_seen: now, last_seen: now, has_newsletter: false,
  });
  await insert(request, session, "tasks", {
    contact_id: contactId, type: "none", text: taskText, due_date: now, sales_id: session.salesId,
  });

  await page.reload();
  await expect(page.getByRole("heading", { name: "Tasks" })).toBeVisible();
  await expect(page.getByText(taskText)).toBeVisible();
  const row = page.locator("div").filter({ hasText: taskText }).filter({ has: page.getByRole("checkbox") }).last();
  const checkbox = row.getByRole("checkbox");
  await expect(checkbox).not.toBeChecked();
  const crossedOut = page.locator(".line-through", { hasText: taskText });
  await expect(crossedOut).toHaveCount(0);

  const saved = page.waitForResponse(
    (response) => response.url().includes("/rest/v1/tasks") && response.request().method() === "PATCH",
  );
  await checkbox.click();
  const response = await saved;
  expect(response.ok()).toBeTruthy();
  expect(JSON.parse(response.request().postData() ?? "{}").done_date).toBeTruthy();

  // Right after marking it done: still listed, ticked and crossed out.
  await expect(page.getByText(taskText)).toBeVisible();
  await expect(checkbox).toBeChecked();
  await expect(crossedOut).toBeVisible();

  // After a reload, once the tasks list has its data: still listed, ticked and crossed out.
  const loaded = page.waitForResponse(
    (r) => r.request().method() === "GET" && r.url().includes("/rest/v1/tasks"),
  );
  await page.reload();
  await loaded;
  await expect(page.getByRole("heading", { name: "Tasks" })).toBeVisible();
  await expect(page.getByText(taskText)).toBeVisible();
  await expect(checkbox).toBeChecked();
  await expect(crossedOut).toBeVisible();
});
