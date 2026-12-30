"use client";

import { Select } from "@/components/ilms/select";
import { useState, type FormEvent } from "react";
import { ilmsSpecies, plateauLgas, type IlmsSession } from "@/lib/ilms-auth";
import { ilmsLiveEnabled, ilmsRouteAuth } from "@/lib/ilms-live-auth";
import { actionClass, AuthError, AuthField, errorMessage } from "./auth-fields";

// Registered reference codes from the records migration. The species list API
// is deliberately workspace-authenticated and not available before onboarding.
const productionSpecies = [
  { code: "cattle", label: "Cattle" }, { code: "poultry", label: "Poultry" },
  { code: "sheep", label: "Sheep" }, { code: "goats", label: "Goats" },
  { code: "pigs", label: "Pigs" }, { code: "rabbits", label: "Rabbits" },
  { code: "other", label: "Other approved livestock" },
];

export function FarmSetupForm({ session, activateLivestock = false, onSaved }: { session: IlmsSession; activateLivestock?: boolean; onSaved: (session: IlmsSession) => void }) {
  const livestock = session.role === "livestock-farmer" || activateLivestock;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const choices = ilmsLiveEnabled ? productionSpecies : ilmsSpecies.map(species => ({ code: species, label: species }));
  const selected = new Set<string>(session.species);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(""); setBusy(true);
    try {
      const saved = await ilmsRouteAuth.saveFarm({
        farmName: String(form.get("farmName") ?? ""), state: "Plateau", lga: String(form.get("lga") ?? ""),
        community: String(form.get("community") ?? ""), language: "English", species: form.getAll("species").map(String),
        ...(ilmsLiveEnabled && livestock ? { provisionFirstFarm: true } : {}),
      }, activateLivestock);
      onSaved(saved);
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <form className="grid gap-4" onSubmit={submit}>
    {livestock && <AuthField label="Farm name" name="farmName" defaultValue={session.farmName} required maxLength={100} />}
    <div className="grid gap-3 sm:grid-cols-2">
      <Select label="State" name="state" defaultValue="Plateau" options={[{ value: "Plateau", label: "Plateau" }]} required />
      <Select label="Local government area" name="lga" placeholder="Select an area" defaultValue={session.lga ?? ""} options={plateauLgas.map(lga => ({ value: lga, label: lga }))} required />
    </div>
    <AuthField label="Community" name="community" defaultValue={session.community} autoComplete="address-level3" required maxLength={100} />
    {livestock && <fieldset>
      <legend className="mb-1 text-sm font-semibold">Livestock species</legend>
      <p className="mb-2 text-sm text-[#526451]">Select all the species you currently rear.</p>
      <div className="grid grid-cols-2 gap-2">{choices.map(species => <label key={species.code} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#b9c6b6] p-2.5 text-sm has-checked:border-[#36724b] has-checked:bg-[#f2f7ee]"><input type="checkbox" name="species" value={species.code} defaultChecked={selected.has(species.code) || selected.has(species.label)} className="accent-[#244b35]" />{species.label}</label>)}</div>
    </fieldset>}
    {ilmsLiveEnabled && livestock && <p className="text-sm text-[#526451]">If you have no livestock farm yet, these details will register your first one. To edit a registered farm, select it in Livestock.</p>}
    <p className="text-sm text-[#526451]">Current language: English</p>
    <AuthError error={error} />
    <button className={actionClass} disabled={busy}>{busy ? "Saving…" : session.onboardingComplete && !activateLivestock ? "Save farm information" : activateLivestock ? "Activate livestock management" : "Go to workspace"}</button>
  </form>;
}
