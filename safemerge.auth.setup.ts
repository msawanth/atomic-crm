// Written by SafeMerge. Signs each test account in once, before the tests, through the
// application's own sign-in form, and keeps its session in .safemerge/auth/ (ignored by git).
// The tests start signed in: test.use({ storageState: ".safemerge/auth/<account>.json" }).
import { test as setup, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

const SIGN_IN_PATH: string | null = "/#/login";
const USUAL = ["/#/login", "/#/signin", "/#/sign-in", "/#/log-in", "/#/auth/login", "/#/auth/signin", "/#/auth/sign-in", "/#/account/login", "/#/users/sign_in"];
const LINK = /^\s*(sign|log)\s*-?\s*in\s*$/i;

async function hasForm(page: Page): Promise<boolean> {
  return (await page.locator("input[type=password]:visible").count()) > 0;
}

async function openSignIn(page: Page): Promise<void> {
  const first = SIGN_IN_PATH ?? "/";
  for (const path of [first, ...USUAL.filter((entry) => entry !== first)]) {
    // Null when only the part after the # changed: the page is still the last one.
    if ((await page.goto(path)) === null) await page.reload();
    await page.waitForLoadState("networkidle").catch(() => undefined);
    if (await hasForm(page)) return;
    if (path === first) {
      const link = page.getByRole("link", { name: LINK }).or(page.getByRole("button", { name: LINK })).first();
      if (await link.count()) {
        await link.click();
        await page.waitForLoadState("networkidle").catch(() => undefined);
        if (await hasForm(page)) return;
      }
    }
    if (SIGN_IN_PATH) break;
  }
  throw new Error("SafeMerge could not find the sign-in form. Give your sign-in page in step 2 of the project's setup.");
}

async function signIn(page: Page, identifier: string | undefined, password: string | undefined, username: boolean, file: string): Promise<void> {
  if (!identifier || !password) throw new Error(`The sign-in details for ${file} are not set in the environment.`);
  await openSignIn(page);
  const box = page.locator("input[type=password]:visible").first();
  const form = box.locator("xpath=ancestor::form[1]");
  const scope = (await form.count()) ? form : page;
  const order = username
    ? ["input[autocomplete=username]", "input[name*=user i]", "input[id*=user i]", "input[type=text]", "input:not([type])"]
    : ["input[type=email]", "input[autocomplete=email]", "input[autocomplete=username]", "input[name*=email i]", "input[id*=email i]", "input[placeholder*=email i]", "input[name*=user i]", "input[type=text]", "input:not([type])"];
  let filled = false;
  for (const selector of order) {
    const field = scope.locator(`${selector}:visible`).first();
    if (await field.count()) {
      await field.fill(identifier);
      filled = true;
      break;
    }
  }
  if (!filled) throw new Error("SafeMerge found a password box but no email or username box beside it.");
  await box.fill(password);
  const submit = scope.locator("button[type=submit]:visible, input[type=submit]:visible").first();
  if (await submit.count()) await submit.click();
  else await box.press("Enter");
  // Signed in when the form has gone: the same test the readiness check used.
  await expect(page.locator("input[type=password]:visible")).toHaveCount(0, { timeout: 20_000 });
  mkdirSync(".safemerge/auth", { recursive: true });
  // IndexedDB too: some sign-ins, Firebase's among them, keep the session there.
  await page.context().storageState({ path: file, indexedDB: true });
}

setup("sign in as Test Userone", async ({ page }) => {
  await signIn(page, process.env["TEST_USER_EMAIL"], process.env["TEST_USER_PASSWORD"], false, ".safemerge/auth/user.json");
});
