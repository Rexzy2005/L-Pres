/** Server-side selection only. The browser never supplies an upstream. */
export type Dataset = "live" | "pitch";
export const cookiesFor = {
  live: { access: "lpres_session_access", refresh: "lpres_session_refresh" },
  pitch: { access: "lpres_pitch_access", refresh: "lpres_pitch_refresh" },
} as const;

export function isReservedPitchLogin(data: unknown) {
  if (!data || typeof data !== "object" || !("phone" in data) || typeof data.phone !== "string") return false;
  const phone = data.phone.replace(/[\s()-]/g, "").replace(/^(?:\+234|234)/, "0");
  return /^0700000990[1-9]$/.test(phone);
}

export function upstream(env: NodeJS.ProcessEnv, dataset: Dataset): string | undefined {
  const ci = env.VERCEL !== "1" && env.LPRES_CI_LIVE === "1";
  if (dataset === "live") return ci
    ? "http://127.0.0.1:8011/api/v1/ilms"
    : "https://lpres-ilms-api.onrender.com/api/v1/ilms";
  if (ci) return env.LPRES_CI_PITCH === "1" ? "http://127.0.0.1:8012/api/v1/ilms" : undefined;
  if (!env.ILMS_PITCH_API_ORIGIN) return;
  try {
    const url = new URL(env.ILMS_PITCH_API_ORIGIN);
    if (url.protocol !== "https:" || !/^lpres-ilms-pitch-api(?:-[a-z0-9]+)?\.onrender\.com$/.test(url.hostname)
      || url.port || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return;
    return url.origin + "/api/v1/ilms";
  } catch { return; }
}
