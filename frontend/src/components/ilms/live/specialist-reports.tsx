"use client";

import { useState } from "react";
import { Select } from "@/components/ilms/select";
import type { LiveActor } from "@/lib/ilms-live-client";
import { Card, Field, Notice, grid, input, options, primary, query, read, secondary, useData, words } from "./trade-common";

const reports = {
  health: {area: "health", title: "Health surveillance report", note: "Reported cases are not confirmed diagnoses. Cases use report dates and advisories use publication dates."},
  value: {area: "trade", title: "Market and exchange report", note: "Listings exclude drafts. Engagements are grouped by the listing district. Dates refer to record creation."},
  coordinator: {area: "extension", title: "Extension activity report", note: "Field activities are counted by creation date and grouped by current status."},
};

type Metrics = {
  district: string;
  from_date: string | null;
  through_date: string | null;
  totals: Record<string, number>;
  breakdowns: Record<string, Record<string, number>>;
};

function label(key: string) {
  return words(key.replace(/[A-Z]/g, letter => " " + letter.toLowerCase()));
}

function Results({data}: {data: Metrics}) {
  return <div className="mt-5 grid gap-4" aria-live="polite">
    <h3 className="font-semibold">{data.district} · {data.from_date || "Beginning of records"} to {data.through_date || "Latest records"}</h3>
    <dl className={grid}>
      {Object.entries(data.totals).map(([name, count]) => <div key={name} className="bg-[#eef4ec] p-4">
        <dt className="text-sm">{label(name)}</dt><dd className="text-2xl font-semibold">{count.toLocaleString("en-NG")}</dd>
      </div>)}
    </dl>
    {Object.values(data.totals).every(count => count === 0)
      ? <Notice empty="No records match this district and period."/>
      : Object.entries(data.breakdowns).map(([name, buckets]) => <section key={name}>
        <h4 className="font-semibold">{label(name)}</h4>
        {!Object.keys(buckets).length && <Notice empty="No matching records."/>}
        <dl className="divide-y divide-[#dce7dc]">
          {Object.entries(buckets).sort(([a], [b]) => a.localeCompare(b)).map(([bucket, count]) =>
            <div key={bucket} className="flex justify-between gap-3 py-2 text-sm">
              <dt>{words(bucket)}</dt><dd className="font-semibold">{count.toLocaleString("en-NG")}</dd>
            </div>)}
        </dl>
      </section>)}
  </div>;
}

function DistrictReport({area, districts, home}: {area: string; districts: string[]; home?: string | null}) {
  const initial = home && districts.includes(home) ? home : districts[0];
  const [filters, setFilters] = useState({district: initial, from_date: "", through_date: ""});
  const [version, refresh] = useState(0);
  const [from, setFrom] = useState("");
  const result = useData<Metrics>("/institutional/metrics?" + query({area, ...filters}), version);
  return <>
    <form className="grid gap-3" onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      setFilters({district: read(form, "district"), from_date: from, through_date: read(form, "through")});
      refresh(v => v + 1);
    }}>
      <Select label="Report district" name="district" options={options(districts)} defaultValue={initial} required/>
      <div className={grid}>
        <Field label="From date"><input className={input} type="date" max="9998-12-31" value={from} onChange={e => setFrom(e.target.value)}/></Field>
        <Field label="Through date"><input className={input} name="through" type="date" min={from || undefined} max="9998-12-31"/></Field>
      </div>
      <p className="text-sm">Dates include both days in UTC. Leave both blank for all records.</p>
      <button className={primary} disabled={result.loading}>Run report</button>
    </form>
    <Notice {...result}/>
    {result.data && <Results data={result.data}/>}
  </>;
}

export function SpecialistReports({actor}: {actor: LiveActor}) {
  const role = actor.domainRole;
  if (actor.role !== "lpres-admin" || (role !== "health" && role !== "value" && role !== "coordinator")) {
    return <Notice error="This specialist report is not available for your role."/>;
  }
  return <ScopedReport key={actor.id + role} actor={actor} report={reports[role]}/>;
}

function ScopedReport({actor, report}: {actor: LiveActor; report: typeof reports[keyof typeof reports]}) {
  const [version, refresh] = useState(0);
  const scope = useData<{reports: Record<string, string[]>}>("/institutional/scope", version);
  const districts = scope.data?.reports[report.area] ?? [];
  return <Card title={report.title} description={report.note}>
    <Notice {...scope} empty={!districts.length ? "No reporting districts assigned." : undefined}/>
    {districts.length ? <DistrictReport area={report.area} districts={districts} home={actor.lga}/>
      : !scope.loading && <button className={secondary} onClick={() => refresh(v => v + 1)}>Reload districts</button>}
  </Card>;
}
