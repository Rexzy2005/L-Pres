const test = require("node:test");
const assert = require("node:assert/strict");
const { pbkdf2Sync } = require("node:crypto");
const { chromium } = require("playwright");

const url = "http://127.0.0.1:3000";
const phone = "08011231234";
const old = "previous-fixture-password", next = "replacement-fixture-password";
const fixture = {id:"farmer",fullName:"Test Farmer",phone,role:"livestock-farmer",farmName:"Test Farm",lga:"Bassa",species:["Cattle"],onboardingComplete:true,active:true,salt:"fixture-recovery-salt"};
fixture.verifier = pbkdf2Sync(old, fixture.salt, 600000, 32, "sha256").toString("hex");

test("recovery privately delivers a code, rejects invalid verification and invalidates a used code", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      window.__ILMS_TEST_RECOVERY_DELIVERY__ = message => sessionStorage.setItem("ilms.ci.mailbox", JSON.stringify(message));
    });
    await page.goto(url + "/forgot-password", {waitUntil:"domcontentloaded"});
    await page.evaluate(account => localStorage.setItem("lpres.ilms.accounts.v1", JSON.stringify({accounts:[account],invites:[]})), fixture);
    await page.getByLabel("Phone number").fill(phone);
    await page.getByRole("button", {name:"Request verification code"}).click();
    await page.waitForURL("**/reset-password");
    const delivered = await page.evaluate(() => JSON.parse(sessionStorage.getItem("ilms.ci.mailbox")));
    assert.equal(delivered.phone, phone);
    assert.match(delivered.code, /^[0-9]{6}$/);
    await page.getByLabel("Verification code").fill(delivered.code === "111111" ? "222222" : "111111");
    await page.getByLabel("New password", {exact:true}).fill(next);
    await page.getByLabel("Confirm new password", {exact:true}).fill(next);
    await page.getByRole("button", {name:"Set new password"}).click();
    await page.getByRole("alert").getByText(/invalid, expired, or already used/).waitFor();
    await page.getByLabel("Verification code").fill(delivered.code);
    await page.getByRole("button", {name:"Set new password"}).click();
    await page.getByRole("heading", {name:"Password updated"}).waitFor();
    const state = await page.evaluate(() => JSON.parse(localStorage.getItem("lpres.ilms.accounts.v1")));
    assert.equal(state.recovery[phone], undefined);
    await page.getByRole("button", {name:"Go to sign in"}).click();
    await page.getByLabel("Phone number").fill(phone);
    await page.getByLabel("Password", {exact:true}).fill(next);
    await page.getByRole("button", {name:"Sign in",exact:true}).click();
    await page.waitForURL("**/workspace");
    await page.goto(url + "/account/settings", {waitUntil:"domcontentloaded"});
    await page.getByRole("checkbox", {name:/New messages/}).uncheck();
    await page.getByRole("button", {name:"Save preferences"}).click();
    await page.getByRole("status").getByText("Notification preferences saved.").waitFor();
    await page.reload({waitUntil:"domcontentloaded"});
    assert.equal(await page.getByRole("checkbox", {name:/New messages/}).isChecked(), false);
  } finally { await browser.close(); }
});
