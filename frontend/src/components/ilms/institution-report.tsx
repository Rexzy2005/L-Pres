import type { View } from "@/lib/ilms/domain";
import type { OperationsView } from "@/lib/ilms/operations";
import type { Run } from "./operations-panel";
import { ReportWorkspace } from "./report-workspace";

export function InstitutionReport({data,run}: {data:View;ops:OperationsView;run:Run}) {
  return <ReportWorkspace data={data} run={run} institution/>;
}
