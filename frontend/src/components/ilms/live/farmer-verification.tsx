"use client";

import { useState } from "react";
import { live } from "@/lib/ilms-live-client";
import { Action, Card, Field, Notice, Pager, input, read, secondary, useData, words, type Page } from "./trade-common";

type Candidate = {id: string; fullName: string; role: string; district: string};
const limit = 20;

export function FarmerVerification({onVerified}: {onVerified: () => void}) {
  const [offset, setOffset] = useState(0);
  const [version, refresh] = useState(0);
  const [saved, setSaved] = useState("");
  const queue = useData<Page<Candidate>>("/institutional/verifications?limit=" + limit + "&offset=" + offset, version);
  const items = queue.data?.items ?? [];
  return <Card title="Farmer verification" description="Only active farmers awaiting verification in your permitted districts appear here. Check the farmer and account ID against institutional records before saving.">
    {saved && <p className="mb-3 text-sm font-semibold" role="status">Verification recorded for {saved}.</p>}
    <Notice {...queue} empty={!items.length ? (offset ? "No more farmers on this page." : "No farmers are awaiting verification.") : undefined}/>
    <div className="grid divide-y divide-[#dce7dc]">
      {items.map(person => <article key={person.id} className="grid gap-2 py-4">
        <h3 className="font-semibold">{person.fullName}</h3>
        <p className="text-sm">{words(person.role)} · {person.district}</p>
        <p className="break-all text-xs text-[#49624d]">Account ID: {person.id}</p>
        <details>
          <summary className="cursor-pointer py-2 text-sm font-semibold">Record farmer verification</summary>
          <Action label="Save verification" run={form => live("/staff/accounts/" + person.id + "/verification", {
            method: "POST", data: {reference: read(form, "reference"), expectedVerifiedAt: null},
          })} onDone={() => {
            setSaved(person.fullName);
            if (offset && items.length === 1) setOffset(offset - limit);
            refresh(v => v + 1);
            onVerified();
          }}>
            <Field label="Institutional verification reference">
              <input className={input} name="reference" required minLength={3} maxLength={160}/>
            </Field>
          </Action>
        </details>
      </article>)}
    </div>
    <Pager offset={offset} length={items.length} limit={limit} change={next => {setSaved(""); setOffset(next);}}/>
    <button className={secondary} disabled={queue.loading} onClick={() => {setSaved(""); refresh(v => v + 1);}}>Refresh queue</button>
  </Card>;
}
