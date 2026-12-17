"use client";

import { Download, FileUp, Paperclip, Trash2 } from "lucide-react";
import { useEffect, useState, type ChangeEvent } from "react";
import { live, liveDownload, liveUpload } from "@/lib/ilms-live-client";

export type PrivateFile = {
  id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  classification: string;
  resource_type: string;
  resource_id: string;
};

export type Page<T> = { items: T[]; next_offset: number | null };
export const note = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback;
export const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold text-[#245139] ring-1 ring-inset ring-[#c9d8cd] hover:bg-[#edf4ec] disabled:opacity-50";
export const action = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#245139] px-3 text-sm font-semibold text-white hover:bg-[#193c28] disabled:opacity-50";
export const card = "grid min-w-0 gap-3 rounded-xl bg-white p-4 ring-1 ring-inset ring-[#dce5db] sm:p-5";
export const red = "rounded-lg bg-[#faefe9] px-3 py-2 text-sm text-[#842d23]";
export const soft = "text-sm text-[#51665a]";
const MAX_FILE_SIZE = 5 * 1024 * 1024;

function checkFile(file: File) {
  if (file.size <= 0 || file.size > MAX_FILE_SIZE) throw new Error("Choose a non-empty file no larger than 5 MB.");
  if (!["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Choose a PDF, JPEG, PNG, or WebP file.");
  }
}

export async function uploadPrivate(file: File, resourceType: string, resourceId: string) {
  checkFile(file);
  return liveUpload<PrivateFile>(file, resourceType, resourceId);
}

export function AttachmentButton({ id, filename, remove }: { id: string; filename?: string; remove?: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadedName, setLoadedName] = useState("");
  const name = filename || loadedName;
  async function act(kind: "download" | "remove") {
    setBusy(true);
    setError("");
    try {
      if (kind === "remove" && remove) await remove();
      else {
        const displayName = name || (await live<PrivateFile>("/files/" + id)).filename;
        setLoadedName(displayName);
        await liveDownload("/files/" + id + "/download", displayName);
      }
    } catch (e) { setError(note(e, "The attachment could not be opened.")); }
    finally { setBusy(false); }
  }

  return <div className="grid min-w-0 gap-1">
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <button className={button + " max-w-full"} disabled={busy} onClick={() => void act("download")} type="button">
        <Download size={16} aria-hidden /><span className="min-w-0 break-all text-left">{name || "Download attachment"}</span>
      </button>
      {remove && <button className={button} disabled={busy} onClick={() => void act("remove")} type="button" aria-label={"Discard " + (name || "attachment")}><Trash2 size={16} aria-hidden /></button>}
    </div>
    {error && <p className={red} role="alert">{error}</p>}
  </div>;
}

export function ScopedFiles({ resourceType, resourceId, canUpload = false, onUploaded }: {
  resourceType: string;
  resourceId: string;
  canUpload?: boolean;
  onUploaded?: (file: PrivateFile) => void | Promise<void>;
}) {
  const [result, setResult] = useState<Page<PrivateFile>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const query = new URLSearchParams({ resource_type: resourceType, resource_id: resourceId });
  const path = "/files?" + query.toString();
  useEffect(() => {
    let current = true;
    setResult(undefined);
    setError("");
    setNotice("");
    void live<Page<PrivateFile>>(path).then((data) => { if (current) setResult(data); })
      .catch((e) => { if (current) setError(note(e, "Attachments are unavailable.")); });
    return () => { current = false; };
  }, [path]);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await uploadPrivate(file, resourceType, resourceId);
      await onUploaded?.(saved);
      setResult(await live<Page<PrivateFile>>(path));
      setNotice("Attachment uploaded.");
    } catch (e) { setError(note(e, "The attachment was not confirmed. Refresh the list before retrying.")); }
    finally { setBusy(false); }
  }

  async function more() {
    if (busy || result?.next_offset == null) return;
    setBusy(true);
    setError("");
    try {
      const next = await live<Page<PrivateFile>>(path + "&offset=" + result.next_offset);
      setResult({ ...next, items: result.items.concat(next.items.filter((item) => !result.items.some((previous) => previous.id === item.id))) });
    } catch (e) { setError(note(e, "More attachments could not be loaded.")); }
    finally { setBusy(false); }
  }

  return <section aria-label="Private attachments" className={card}>
    <h3 className="flex items-center gap-2 font-semibold text-[#203a2d]"><Paperclip size={17} aria-hidden /> Private attachments</h3>
    {error && <p className={red} role="alert">{error}</p>}
    {notice && <p className={soft} role="status">{notice}</p>}
    {!result && !error && <p className={soft} role="status">Loading attachments…</p>}
    {result && !result.items.length && <p className={soft}>No attachments yet.</p>}
    {result?.items.map((file) => <AttachmentButton id={file.id} key={file.id} filename={file.filename} />)}
    {result?.next_offset != null && <button type="button" className={button} disabled={busy} onClick={() => void more()}>More attachments</button>}
    {canUpload && <label className="grid gap-2 text-sm text-[#203a2d]"><span className="flex items-center gap-2 font-semibold"><FileUp size={17} aria-hidden /> Upload a file</span><input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => void upload(event)} />
      <span className={soft}>{busy ? "Saving or loading attachments…" : "PDF, JPEG, PNG or WebP. Up to 5 MB."}</span></label>}
  </section>;
}
