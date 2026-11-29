import { expect, test, type APIRequestContext } from "@playwright/test";

/**
 * The core flow, in real browsers:
 *   customer joins on the web → staff press "Call next" → the customer's page
 *   and the TV update live → staff finish → customer rates the visit.
 * Each run creates its own business, so it never depends on demo data.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function createBusiness(request: APIRequestContext) {
  const email = `e2e-${uid()}@test.tokenflow.dev`;
  const password = "Password123";
  const reg = await request.post("/api/auth/register", {
    data: { orgName: `E2E Clinic ${uid()}`, orgType: "OTHER", name: "E2E Owner", email, password },
  });
  expect(reg.ok()).toBeTruthy();
  const { accessToken } = await reg.json();
  const auth = { authorization: `Bearer ${accessToken}` };
  const br = await request.post("/api/branches", { headers: auth, data: { name: "E2E Branch", template: "OTHER" } });
  const { branch } = await br.json();
  const full = await (await request.get(`/api/branches/${branch.id}`, { headers: auth })).json();
  for (const c of full.branch.counters) {
    await request.patch(`/api/counters/${c.id}`, { headers: auth, data: { status: "OPEN" } });
  }
  return { email, password, shortCode: branch.shortCode as string, counterName: full.branch.counters[0].name as string };
}

test("join on the web, get called live, rate the visit", async ({ browser, request }) => {
  const biz = await createBusiness(request);

  // --- Customer (phone-sized) joins ---
  const customerCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const customer = await customerCtx.newPage();
  await customer.goto(`/j/${biz.shortCode}`);
  await expect(customer.getByRole("heading", { name: /E2E Clinic/ })).toBeVisible();
  await customer.getByLabel("Your name").fill("Esha Test");
  await customer.getByRole("button", { name: "Get my token" }).click();
  await expect(customer).toHaveURL(/\/t\//);
  await expect(customer.getByText("You're in the queue")).toBeVisible();
  await expect(customer.getByLabel("Token A1")).toBeVisible();

  // --- TV display ---
  const tvCtx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const tv = await tvCtx.newPage();
  await tv.goto(`/display/${biz.shortCode}`);
  await expect(tv.getByText("Waiting for the first call")).toBeVisible();

  // --- Staff signs in and calls next ---
  const staffCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const staff = await staffCtx.newPage();
  await staff.goto("/login?next=/staff");
  await staff.getByLabel("Email").fill(biz.email);
  await staff.getByLabel("Password").fill(biz.password);
  await staff.getByRole("button", { name: "Sign in" }).click();
  await expect(staff).toHaveURL(/\/staff/);
  await expect(staff.getByRole("cell", { name: "Esha Test" })).toBeVisible();

  const t0 = Date.now();
  await staff.getByRole("button", { name: "Call next" }).click();

  // Customer page and TV update without reloading.
  await expect(customer.getByText(`Go to ${biz.counterName} now`)).toBeVisible();
  await expect(tv.getByText("A1", { exact: true }).first()).toBeVisible();
  await expect(tv.getByText(biz.counterName).first()).toBeVisible();
  console.log(`call → customer + TV updated in ${Date.now() - t0} ms (browser round trip)`);

  // --- Serve and finish ---
  await staff.getByRole("button", { name: "Start serving" }).click();
  await expect(customer.getByText("You're being served")).toBeVisible();
  await staff.getByRole("button", { name: "Done" }).click();
  await expect(staff.getByRole("button", { name: "Call next" })).toBeVisible();

  // --- Customer rates the visit ---
  await expect(customer.getByText("How was your visit?")).toBeVisible();
  await customer.getByRole("button", { name: "5 stars" }).click();
  await expect(customer.getByText("Thanks for your feedback.")).toBeVisible();

  await Promise.all([customerCtx.close(), tvCtx.close(), staffCtx.close()]);
});

test("customer can leave the queue, and the staff list updates", async ({ browser, request }) => {
  const biz = await createBusiness(request);
  const staffCtx = await browser.newContext();
  const staff = await staffCtx.newPage();
  await staff.goto("/login?next=/staff");
  await staff.getByLabel("Email").fill(biz.email);
  await staff.getByLabel("Password").fill(biz.password);
  await staff.getByRole("button", { name: "Sign in" }).click();
  await expect(staff.getByText("No one waiting.")).toBeVisible();

  const customerCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const customer = await customerCtx.newPage();
  await customer.goto(`/j/${biz.shortCode}`);
  await customer.getByLabel("Your name").fill("Leaving Lata");
  await customer.getByRole("button", { name: "Get my token" }).click();
  await expect(staff.getByRole("cell", { name: "Leaving Lata" })).toBeVisible();

  await customer.getByRole("button", { name: "Leave the queue" }).click();
  await customer.getByRole("alertdialog").getByRole("button", { name: "Leave the queue" }).click();
  await expect(customer.getByText("You left the queue")).toBeVisible();
  await expect(staff.getByRole("cell", { name: "Leaving Lata" })).toHaveCount(0);

  await Promise.all([customerCtx.close(), staffCtx.close()]);
});
