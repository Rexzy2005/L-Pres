const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { readFile } = require("node:fs/promises");
const { test } = require("node:test");
const { chromium } = require("playwright");

const site = "http://127.0.0.1:3011";
const shots = path.join(__dirname, "..", "test-results", "dashboard");
const workspace = (page, section) => page.goto(`${site}/workspace/${section}`);
const button = (root, name) => root.getByRole("button", { name, exact: true });
const fill = (root, name, value) => root.getByLabel(name, { exact: true }).fill(value);
const visible = (root, text) => root.getByText(text, { exact: true }).waitFor();
const row = (page, text) => page.locator("article[id]").filter({ hasText: text });
const utcMinute = hours => new Date(Date.now() + hours * 3600000).toISOString().slice(0, 16);

async function choose(page, name, option) {
  await page.getByRole("combobox", { name, exact: true }).click();
  await page.getByRole("option", { name: option, exact: typeof option === "string" }).click();
}

// Observe the actual gateway write. Never inject a session or substitute API responses.
async function submit(page, label, route, denied = false) {
  const [response] = await Promise.all([
    page.waitForResponse(result => {
      if (result.url() !== site + "/api/ilms-live" || result.request().method() !== "POST") return false;
      const body = result.request().postDataJSON();
      return body.method === "POST" && route.test(body.path);
    }),
    button(page, label).click(),
  ]);
  if (denied) assert.equal(response.status(), 403, label);
  else assert.ok(response.ok(), `${label}: HTTP ${response.status()}`);
}

async function signIn(browser, phone) {
  const context = await browser.newContext({ timezoneId: "UTC" });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(site + "/login");
  await fill(page, "Phone number", phone);
  await fill(page, "Password", "isolated-ci-only-password");
  await button(page, "Sign in").click();
  await page.waitForURL(site + "/workspace");
  await page.locator('[data-dashboard="ready"]').waitFor();
  return page;
}

async function verifyFarmer(supervisor) {
  await workspace(supervisor, "access");
  const person = supervisor.getByRole("article").filter({ hasText: "CI handoff farmer" });
  await person.getByText("Record farmer verification").click();
  await fill(person, "Institutional verification reference", "CI-HANDOFF-ONLY");
  await submit(supervisor, "Save verification", /^\/staff\/accounts\/[^/]+\/verification$/);
  await visible(supervisor, "Verification recorded for CI handoff farmer.");
  await supervisor.reload();
  await visible(supervisor, "No farmers are awaiting verification.");
  assert.equal(await person.count(), 0);
}

async function reviewIllness(farmer, health) {
  const symptoms = "CI observation: one cow coughing";
  const question = "CI review: when did this start?";
  const answer = "CI reply: first noticed this morning.";
  const actions = /^\/health\/cases\/[^/]+\/actions$/;
  await farmer.setViewportSize({width: 390, height: 844});
  await farmer.locator(".overview-actions").getByRole("link", {name: "Report illness"}).click();
  await farmer.waitForURL("**/workspace/health#report");
  await farmer.locator('[aria-label="Animal or group pages"]').waitFor();
  await fill(farmer, "Find by animal name or tag", "handoff cow");
  await choose(farmer, "Animal or group", /CI handoff cow/);
  const chosen = farmer.getByRole("combobox", { name: "Animal or group", exact: true }).locator("span").first();
  assert.match(await chosen.innerText(), /CI handoff holding/);
  assert.ok(await chosen.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1));
  assert.ok(await farmer.locator(".ilms-select-label").filter({hasText:"Animal or group"}).evaluate(el => {
    const marker = el.querySelector(".ilms-select-required");
    return marker && marker.getBoundingClientRect().top - el.getBoundingClientRect().top < 8;
  }));
  await fill(farmer, "Observed symptoms", symptoms);
  await fill(farmer, "Number affected", "2");
  await fill(farmer, "Approximate onset (local time)", utcMinute(-2));
  await farmer.getByLabel("Find by animal name or tag").evaluate(el => el.scrollIntoView({block:"center"}));
  assert.ok(await farmer.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await farmer.screenshot({path: path.join(shots, "handoff-health-mobile.png")});
  await button(farmer, "Submit health report").click();
  await visible(farmer, "Number affected is greater than the registered size of this animal or group.");
  assert.equal(await farmer.getByLabel("Observed symptoms").inputValue(), symptoms);
  await fill(farmer, "Number affected", "1");
  await submit(farmer, "Submit health report", /^\/health\/reports$/);
  await visible(row(farmer, symptoms), "Submitted");

  await workspace(health, "notifications");
  const notice = health.locator("li").filter({hasText:"An animal health report is awaiting review."});
  await notice.getByRole("link", {name:"Open related record"}).click();
  await health.waitForURL(/\/workspace\/health#case-[0-9a-f-]{36}$/);
  await health.reload();
  await visible(health, "Reported observations");
  await submit(health, "Start case review", actions);
  await visible(row(health, symptoms), "In review");
  await choose(health, "Case action", "Request information");
  await fill(health, "Notes", question);
  await submit(health, "Record case action", actions);
  await visible(row(health, symptoms), "Awaiting information");

  await farmer.reload();
  await visible(farmer, question);
  await choose(farmer, "Case action", "Respond");
  await fill(farmer, "Notes", answer);
  await submit(farmer, "Record case action", actions);
  await visible(row(farmer, symptoms), "In review");

  await health.reload();
  await visible(health, answer);
  // An assigned reviewer without an independently approved credential cannot verify.
  await choose(health, "Case action", "Verify");
  await fill(health, "Notes", "CI negative check without credentials");
  await submit(health, "Record case action", actions, true);
  await visible(health, "This action is not available to your account.");
  await health.reload();
  await visible(health, "Not evaluated");
  await health.getByRole("link", {name:"Message case participants"}).click();
  const update = "CI follow-up for this case only";
  await fill(health, "Message", update);
  await submit(health, "Send", /^\/conversations\/[^/]+\/messages$/);
  await visible(health, "Message saved.");
  await farmer.getByRole("link", {name:"Message case participants"}).click();
  await visible(farmer, update);
}

async function extensionSupport(coordinator, extension, farmer) {
  const description = "CI request for help recording farm visits";
  const outcome = "CI visit recording walkthrough completed";
  const actions = /^\/extension\/requests\/[^/]+\/actions$/;
  await workspace(coordinator, "support");
  await choose(coordinator, "Farmer", /CI handoff farmer/);
  await choose(coordinator, "Extension worker", /CI handoff extension/);
  await coordinator.screenshot({path: path.join(shots, "handoff-extension.png")});
  await submit(coordinator, "Save district assignment", /^\/extension\/assignments$/);

  await workspace(farmer, "support");
  await choose(farmer, "Assistance category", "Records");
  await fill(farmer, "How can the extension team help?", description);
  await submit(farmer, "Submit support request", /^\/extension\/requests$/);
  await visible(row(farmer, description), "Assigned");

  await workspace(extension, "support");
  await button(row(extension, description), "View request").click();
  await choose(extension, "Request action", "Start");
  await submit(extension, "Save request action", actions);
  await visible(row(extension, description), "In progress");
  await choose(extension, "Request action", "Resolve");
  await fill(extension, "Notes", outcome);
  await submit(extension, "Save request action", actions);
  await visible(row(extension, description), "Resolved");

  await farmer.reload();
  await button(row(farmer, description), "View request").click();
  await visible(farmer, "Outcome: " + outcome);
  await choose(farmer, "Request action", "Close");
  await submit(farmer, "Save request action", actions);
  await visible(row(farmer, description), "Closed");
  for (const page of [extension, coordinator]) {
    await page.goto(site + "/workspace");
    await page.locator('[data-dashboard="ready"]').waitFor();
    assert.equal(await page.locator('[data-metric="requests"] strong').innerText(), "0");
    assert.equal(await page.locator('.overview-alerts a[href*="#request-"]').count(), 0);
  }

  await workspace(extension, "field-activity");
  await choose(extension, "Farmer assignment", /CI handoff farmer/);
  await choose(extension, "Field activity type", "Observation");
  const title = "CI farm visit log reviewed";
  await fill(extension, "Activity title", title);
  await submit(extension, "Save field activity", /^\/extension\/activities$/);
  await visible(row(extension, title), "Completed");
  await workspace(farmer, "notifications");
  const notice = farmer.locator("li").filter({hasText:"An extension activity was recorded."});
  await notice.getByRole("link", {name:"Open related record"}).click();
  await visible(farmer, "Field activity details");
  await visible(farmer.locator('section[id^="activity-"]'), title);
  assert.equal(await button(farmer,"Save field activity").count(), 0);
}

async function advisory(health, supervisor, farmer) {
  const title = "CI synthetic advisory for cattle";
  await workspace(health, "advisories");
  await fill(health, "Title", title);
  await fill(health, "Official source name", "CI synthetic source");
  await fill(health, "Source reference or official URL", "CI-ONLY-ADVISORY");
  await fill(health, "Expires (local time)", utcMinute(24));
  await health.locator('input[name="species"][value="cattle"]').check();
  await fill(health, "Precautions and official guidance", "Synthetic CI notice only. No action required.");
  await submit(health, "Save draft", /^\/advisories$/);
  await visible(row(health, title), "Draft");

  await workspace(supervisor, "advisories");
  await button(row(supervisor, title), "View advisory").click();
  await fill(supervisor, "Independent approval evidence", "CI source checked independently");
  await submit(supervisor, "Approve verified source", /^\/advisories\/[^/]+\/approve$/);
  await submit(supervisor, "Publish approved advisory", /^\/advisories\/[^/]+\/publish$/);
  await visible(row(supervisor, title), "Published");

  await workspace(farmer, "advisories");
  await button(row(farmer, title), "View advisory").click();
  await submit(farmer, "Acknowledge advisory", /^\/advisories\/[^/]+\/acknowledge$/);
  await farmer.getByText(/^Acknowledged /).waitFor();
  await supervisor.reload();
  await visible(supervisor, "1 in-app entries · 1 viewed · 1 acknowledged");
}

async function report(page, district, heading, metrics) {
  await workspace(page, "institutional-reports");
  await visible(page, heading);
  await visible(page, `${district} · Beginning of records to Latest records`);
  for (const metric of metrics) {
    const term = page.locator("dt").filter({ hasText: metric });
    assert.equal(await term.locator("+ dd").innerText(), "1", metric);
  }
}

async function exportCsv(page, filename) {
  const [file] = await Promise.all([page.waitForEvent("download"), button(page, "Export CSV").click()]);
  assert.equal(file.suggestedFilename(), filename);
  assert.equal(await file.failure(), null);
  return readFile(await file.path(), "utf8");
}

async function reportsAndPrivacy(farmer, supervisor) {
  await workspace(farmer, "reports");
  await visible(farmer, "Matching report rows");
  await choose(farmer, "CSV rows", /Rows 2,001 to 2,001/);
  const last = await exportCsv(farmer, "ilms-activity-part-2.csv");
  assert.match(last, /Overall records,2001,Page start,2000,Page limit,2000/);
  assert.equal(last.match(/,weight,/g)?.length, 1);
  const reference = last.match(/([0-9a-f-]{36}),weight,/)[1];
  await choose(farmer, "Report type", "Health and vaccination");
  await visible(farmer, "No records match these filters.");
  assert.equal(await farmer.getByRole("combobox", {name:"CSV rows"}).count(), 0);

  await workspace(supervisor, "institutional-reports");
  await visible(supervisor, "Authorized institutional reports");
  await visible(supervisor, "Matching report rows");
  assert.equal(await supervisor.getByRole("combobox", {name:"CSV rows"}).count(), 0);
  const aggregate = await exportCsv(supervisor, "ilms-activity.csv");
  assert.match(aggregate, /weight,cattle,2001,0/);
  assert.ok(!aggregate.includes(reference));
  assert.doesNotMatch(aggregate, /Record reference|CI handoff/);
}

test("six isolated accounts hand off live cases, requests, verification, advisories and scoped reports", async () => {
  const { phones, district } = JSON.parse(execFileSync("python", ["-m", "tests_ilms.handoff_fixture"], {
    cwd: path.join(__dirname, "..", "..", "backend"), encoding: "utf8",
  }));
  const browser = await chromium.launch();
  try {
    const farmer = await signIn(browser, phones.farmer);
    const supervisor = await signIn(browser, phones.supervisor);
    await verifyFarmer(supervisor);
    const health = await signIn(browser, phones.health);
    await reviewIllness(farmer, health);
    const coordinator = await signIn(browser, phones.coordinator);
    const extension = await signIn(browser, phones.extension);
    await extensionSupport(coordinator, extension, farmer);
    await advisory(health, supervisor, farmer);
    await report(health, district, "Health surveillance report", ["Reported cases", "Published advisories", "In review"]);
    await report(coordinator, district, "Extension activity report", ["Field activities", "Completed"]);
    const value = await signIn(browser, phones.value);
    await report(value, district, "Market and exchange report", []);
    await visible(value, "No records match this district and period.");
    await reportsAndPrivacy(farmer, supervisor);
  } finally {
    await browser.close();
  }
});
