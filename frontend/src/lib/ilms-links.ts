// Never navigate to a URL supplied by a notification. Only recognized domain
// resources can produce a destination. The destination checks access again.
export function resourceLink(type: string | null, id: string | null, role?: string): string | null {
  if (!id || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
  switch (type) {
    case "conversation": return "/workspace/messages?thread=" + id;
    case "health_report":
    case "health_case": return "/workspace/health#case-" + id;
    case "advisory":
    case "disease_advisory": return "/workspace/advisories#advisory-" + id;
    case "support_request": return "/workspace/support#request-" + id;
    case "extension_assignment": return "/workspace/support#assignments";
    case "extension_activity": return "/workspace/field-activity#activity-" + id;
    case "tracking_incident": return "/workspace/tracking#incident-" + id;
    case "tracking_device": return "/workspace/tracking?device=" + id;
    case "trade_engagement": return (role === "market-partner" ? "/workspace/market" : "/workspace/exchange") + "?request=" + id;
    case "trade_complaint": return "/workspace/complaints?complaint=" + id;
    case "farm_record": return "/workspace/records#record-" + id;
    default: return null;
  }
}
