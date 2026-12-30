import type { LiveActor } from "./ilms-live-client";

export const roles = {farmer:"Livestock farmer",crop:"Crop farmer",partner:"Market partner",extension:"Extension worker",health:"Animal health officer",supervisor:"Supervisor",value:"Value chain officer",coordinator:"Extension coordinator",security:"Security officer",admin:"Administrator"};
export type WorkspaceRole = keyof typeof roles;
export type DomainActor = Omit<LiveActor, "role"> & { role: WorkspaceRole };

// API profile types describe workspaces. Domain actions use the more specific role.
// This mapping is for presentation only. FastAPI authorizes each operation.
export function roleOf(actor: Pick<LiveActor, "role" | "domainRole">): WorkspaceRole | null {
  switch (actor.role) {
    case "livestock-farmer": return "farmer";
    case "crop-farmer": return "crop";
    case "market-partner": return "partner";
    case "extension-worker": return "extension";
    case "lpres-admin": {
      const role = actor.domainRole;
      if (role === "admin" || role === "health" || role === "supervisor" || role === "value" ||
          role === "coordinator" || role === "security") return role;
    }
  }
  return null;
}
