const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdirSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { chromium } = require("playwright");
const { checkSiteStyles } = require("./ilms-site-styles.cjs");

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
      let loads = 0;
      page.on("request", request => {
        if (request.url().endsWith("/api/ilms-live") && request.method() === "POST" &&
            request.postDataJSON()?.path === "/workspace/summary") loads++;
      });
      await signIn(page, record.phone);
      assert.equal(loads, 1, role + " summary requests");
      const state = await page.locator("[data-dashboard]").getAttribute("data-dashboard");
      assert.equal(state, "ready", await page.locator("[data-dashboard]").innerText());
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
      for (const alert of record.attention) {
        const link = page.locator(`.overview-alerts a[href="${alert.href}"]`).first();
        assert.ok(await link.count());
        if (alert.priority) assert.ok(await link.isVisible());
      }
      if (role === "farmer") {
        for (const [label, target] of Object.entries({
          "Add animal": "livestock#register", "Add record": "records#add-record", "Report illness": "health#report",
          "Track animal": "tracking", "Find feed": "exchange",
        })) {
          const action = page.locator(".overview-actions").getByRole("link", { name: label, exact: true });
          assert.equal(await action.getAttribute("href"), "/workspace/" + target);
          assert.ok((await action.boundingBox()).height >= 44);
        }
      }
      if (role === "partner_pending") {
        const support = page.getByRole("link", { name: "Contact L-PRES", exact: true });
        assert.equal(await support.getAttribute("href"), "/support");
        assert.equal(await page.locator("a[data-metric=listings]").count(), 0);
      }
      const metrics = page.locator("a[data-metric]");
      const target = await metrics.count() ? metrics.first() : page.locator(".ilms-top a").first();
      const outline = await target.evaluate((element) => {
        element.focus({ focusVisible: true, preventScroll: true });
        return getComputedStyle(element).outlineStyle;
      });
      assert.notEqual(outline, "none");
      await target.blur();
      await checkSiteStyles(page, role);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, role + " mobile overflow");
      await page.locator(".ilms-content").evaluate(el => { el.scrollTop = 0; });
      await page.screenshot({ path: path.join(shots, role + "-mobile.png"), fullPage: true });
      if (role === "farmer") {
        for (const width of [390, 320, 768, 1280]) {
          await page.setViewportSize({ width, height: 844 });
          await page.locator(".overview-money").scrollIntoViewIfNeeded();
          const figures = page.locator(".overview-money strong");
          assert.equal(await figures.count(), 4);
          assert.ok(await figures.evaluateAll(items => items.every(el =>
            el.scrollWidth <= el.clientWidth + 1 && getComputedStyle(el).whiteSpace === "nowrap"
          )), "money overflow at " + width);
          await page.screenshot({ path: path.join(shots, "farmer-money-" + width + ".png") });
        }
      }
      await page.locator(".ilms-content").evaluate(el => { el.scrollTop = 0; });
      await page.setViewportSize({ width: 1280, height: 800 });
      await checkSiteStyles(page, role);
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
    const text = await page.locator("[data-dashboard]").innerText();
    assert.equal(/nothing (needs|requires) attention/i.test(text), false);
    assert.equal(/no open illness reports/i.test(text), false);
    assert.equal(/\b0\b/.test(text), false, text);
    await checkSiteStyles(page, "farmer error");
    await page.screenshot({ path: path.join(shots, "farmer-error-mobile.png"), fullPage: true });
    await page.unroute("**/api/ilms-live");
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await page.locator('[data-dashboard="ready"]').waitFor();
    assert.equal(await page.locator("[data-metric=income] strong").innerText(), "₦1,500.00");
    await context.close();
  } finally {
    await browser.close();
  }
});
