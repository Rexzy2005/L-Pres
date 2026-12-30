const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { join } = require("node:path");
const { test } = require("node:test");

function loadConfig(env) {
  return spawnSync(process.execPath, [join(__dirname, "../next.config.mjs")], {
    encoding: "utf8",
    env: { NODE_ENV: "production", CI: "true", ...env },
  });
}

test("Vercel production rejects missing or ambiguous live flags even under CI", () => {
  for (const flag of [undefined, "", "false", "TRUE", "1", "true "]) {
    const env = { VERCEL_ENV: "production" };
    if (flag !== undefined) env.NEXT_PUBLIC_ILMS_LIVE = flag;
    const result = loadConfig(env);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Vercel production requires NEXT_PUBLIC_ILMS_LIVE=true/);
  }
});

test("live production, review, isolated CI and farmer preview can load config", () => {
  for (const env of [
    { VERCEL_ENV: "production", NEXT_PUBLIC_ILMS_LIVE: "true" },
    { VERCEL_ENV: "preview", NEXT_PUBLIC_ILMS_LIVE: "false" },
    { VERCEL_ENV: "development" },
    {},
    { NEXT_PUBLIC_ILMS_LIVE: "true" },
    { LPRES_CI_PILOT: "1", LPRES_FARMER_PILOT: "enabled" },
  ]) {
    const result = loadConfig(env);
    assert.equal(result.status, 0, result.stderr);
  }
});
