const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdirSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { chromium } = require("playwright");

const site = "http://127.0.0.1:3011";
const password = "isolated-ci-only-password";
const shots = path.join(__dirname, "..", "test-results", "dashboard");

function expected() {
  const raw = execFileSync("python", ["-m", "tests_ilms.dashboard_fixture"], {
    cwd: path.join(__dirname, "..", "..", "backend"),
    env: process.env,
    encoding: "utf8",
  });
  return JSON.parse(raw);
}

async function signIn(page, phone) {
  await page.goto(site + "/login");
  await page.getByLabel("Phone number", { exact: true }).fill(phone);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/workspace");
  await page.waitForFunction(() => {
    const state = document.querySelector("[data-dashboard]")?.getAttribute("data-dashboard");
    return state === "ready" || state === "error";
  }, null, { timeout: 15000 });
}

test("authenticated dashboards match PostgreSQL and keep failed loads explicit", async () => {
  mkdirSync(shots, { recursive: true });
  const roles = expected();
  const browser = await chromium.launch();
  try {
    for (const [role, record] of Object.entries(roles)) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await signIn(page, record.phone);
      const state = await page.locator("[data-dashboard]").getAttribute("data-dashboard");
      assert.equal(state, "ready", await page.locator(".ilms-stack").innerText());
      await page.getByRole("heading", { name: "Your records", exact: true }).waitFor();
      assert.equal(await page.getByRole("heading", { name: "Today", exact: true }).count(), 0);
      await page.getByText(record.period, { exact: true }).waitFor();
      await page.getByText(record.scope, { exact: true }).waitFor();
      for (const item of record.metrics) {
        const shown = (await page.locator(`[data-metric="${item.key}"] strong`).innerText()).trim();
        assert.equal(shown, item.available ? item.value : "Unavailable", role + " " + item.key);
      }
      assert.equal(await page.locator("[data-metric=messages] strong").count() === 0 || (await page.locator("[data-metric=messages] strong").innerText()).trim() !== "5", true);
      const radius = await page.locator(".ilms-card").first().evaluate((element) => getComputedStyle(element).borderRadius);
      assert.equal(radius, "0px", role + " cards should be square");
      const outline = await page.locator("[data-metric]").first().evaluate((element) => {
        element.focus({ focusVisible: true });
        return getComputedStyle(element).outlineStyle;
      });
      assert.notEqual(outline, "none");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, role + " mobile overflow");
      await page.screenshot({ path: path.join(shots, role + "-mobile.png"), fullPage: true });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.screenshot({ path: path.join(shots, role + "-desktop.png"), fullPage: true });
      await context.close();
    }

    const farmer = roles.farmer.phone;
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.route("**/api/ilms-live", async (route) => {
      const body = route.request().postDataJSON();
      if (body && body.path === "/workspace/summary") {
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: "unavailable" }) });
        return;
      }
      await route.continue();
    });
    await signIn(page, farmer);
    assert.equal(await page.locator("[data-dashboard]").getAttribute("data-dashboard"), "error");
    assert.equal(await page.locator("[data-metric]").count(), 0);
    const text = await page.locator(".ilms-stack").innerText();
    assert.equal(/nothing (needs|requires) attention/i.test(text), false);
    assert.equal(/no open illness reports/i.test(text), false);
    assert.equal(/\b0\b/.test(text), false, text);
    await page.screenshot({ path: path.join(shots, "farmer-error-mobile.png"), fullPage: true });
    await context.close();
  } finally {
    await browser.close();
  }
});
