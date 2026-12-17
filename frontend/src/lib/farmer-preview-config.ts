export function farmerPreviewEnabled(): boolean {
  if (process.env.LPRES_FARMER_PILOT !== "enabled") return false;
  // Never enable this path on a production Vercel deployment.
  return process.env.VERCEL === "1" ? process.env.VERCEL_ENV === "preview" : process.env.LPRES_CI_PILOT === "1";
}

export function farmerApiBase(): string {
  // CI uses the identical FastAPI service against disposable PostgreSQL.
  if (process.env.VERCEL !== "1" && process.env.LPRES_CI_PILOT === "1")
    return "http://127.0.0.1:8011/api/v1/ilms";
  return "https://lpres-ilms-api.onrender.com/api/v1/ilms";
}
