"use client";

import { useState, type FormEvent } from "react";
import { ilmsAuth, ilmsSpecies, plateauLgas, type IlmsSession, type IlmsSpecies } from "@/lib/ilms-auth";
import { actionClass, AuthError, AuthField, errorMessage, fieldClass } from "./auth-fields";

export function FarmSetupForm({ session, activateLivestock = false, onSaved }: { session: IlmsSession; activateLivestock?: boolean; onSaved: (session: IlmsSession) => void }) {
  const livestock = session.role === "livestock-farmer" || activateLivestock;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(""); setBusy(true);
    try {
      const saved = await ilmsAuth.saveFarm({ farmName: String(form.get("farmName") ?? ""), state: "Plateau", lga: String(form.get("lga") ?? ""), community: String(form.get("community") ?? ""), language: "English", species: form.getAll("species") as IlmsSpecies[] }, activateLivestock);
      onSaved(saved);
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <form className="grid gap-4" onSubmit={submit}>
    {livestock && <AuthField label="Farm name" name="farmName" defaultValue={session.farmName} required maxLength={100} />}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1.5 text-sm font-semibold">State<select className={fieldClass} name="state" defaultValue="Plateau"><option value="Plateau">Plateau</option></select></label>
      <label className="grid gap-1.5 text-sm font-semibold">Local government area<select className={fieldClass} name="lga" defaultValue={session.lga ?? ""} required><option value="">Select an area</option>{plateauLgas.map(lga => <option key={lga}>{lga}</option>)}</select></label>
    </div>
    <AuthField label="Community" name="community" defaultValue={session.community} autoComplete="address-level3" required maxLength={100} />
    {livestock && <fieldset>
      <legend className="mb-1 text-sm font-semibold">Livestock species</legend>
      <p className="mb-2 text-sm text-[#526451]">Select all the species you currently rear.</p>
      <div className="grid grid-cols-2 gap-2">{ilmsSpecies.map(species => <label key={species} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#b9c6b6] p-2.5 text-sm has-checked:border-[#36724b] has-checked:bg-[#f2f7ee]"><input type="checkbox" name="species" value={species} defaultChecked={session.species.includes(species)} className="accent-[#244b35]" />{species}</label>)}</div>
    </fieldset>}
    {livestock && <label className="grid gap-1.5 text-sm font-semibold">Preferred language<select name="language" className={fieldClass} defaultValue="English"><option>English</option></select></label>}
    <AuthError error={error} />
    <button className={actionClass} disabled={busy}>{busy ? "Saving…" : session.onboardingComplete && !activateLivestock ? "Save farm information" : activateLivestock ? "Activate livestock management" : "Go to workspace"}</button>
  </form>;
}
