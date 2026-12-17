"use client";

import type { LiveActor } from "@/lib/ilms-live-client";
import { CaseWorkspace, VeterinaryDirectory } from "./health-cases";
import { AdvisoryWorkspace } from "./health-advisories";
import { ExtensionWorkspace } from "./health-extension";

export function HealthLive({actor,section}:{actor:LiveActor;section:string}){
 if(section==="health")return <CaseWorkspace actor={actor}/>;
 if(section==="vet-directory")return <VeterinaryDirectory actor={actor}/>;
 if(section==="advisories")return <AdvisoryWorkspace actor={actor}/>;
 if(section==="support"||section==="field-activity"||section==="extension-resources")return <ExtensionWorkspace actor={actor} section={section}/>;
 return <p className="ilms-empty">That L-PRES section is not available.</p>;
}
