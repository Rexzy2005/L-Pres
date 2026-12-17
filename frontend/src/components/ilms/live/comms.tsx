"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Bell, CheckCheck, ChevronLeft, Inbox, Paperclip, RefreshCw, Send, Settings2 } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { live, type LiveActor } from "@/lib/ilms-live-client";
import { AttachmentButton, action, button, card, note, red, soft, uploadPrivate, type Page, type PrivateFile } from "./comms-files";

type Thread = { id: string; title: string; context_type: string; context_id: string; updated_at: string; read_at: string | null; unread_count?: number };
type Message = { id: string; sender_id: string; body: string; created_at: string; attachment_ids: string[] };
type Notice = { id: string; kind: string; title: string; body: string; resource_type: string | null; resource_id: string | null; available_at: string; read_at: string | null };
type Notices = Page<Notice> & { unread_count: number };
type Channel = "in_app" | "sms" | "email" | "push";
type Choice = { kind: string; channel: Channel; enabled: boolean };
type Preferences = { items: Choice[]; defaults: Record<Channel, boolean> };
const channels: { kind: Channel; title: string }[] = [
  { kind: "in_app", title: "In-app" }, { kind: "sms", title: "SMS" },
  { kind: "email", title: "Email" }, { kind: "push", title: "Push" },
];
const categories = [
  { kind: "*", title: "Default for all updates" }, { kind: "message", title: "Conversations" },
  { kind: "disease_advisory", title: "Health advisories" }, { kind: "vaccination-reminder", title: "Vaccination reminders" },
  { kind: "livestock_security", title: "Livestock security" }, { kind: "support_request", title: "Support requests" },
  { kind: "trade_complaint", title: "Trade complaints" },
];
const when = (value: string) => new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(value));

function resourceLink(type: string | null, id: string | null, role?: string) {
  if (!id || !type) return null;
  const page: Record<string, string> = {
    conversation: "messages", health_case: "health", health_report: "health", advisory: "advisories", disease_advisory: "advisories",
    support_request: "support", extension_assignment: "field-activity", tracking_incident: "tracking", tracking_device: "tracking",
    trade_engagement: role === "partner" || role === "market-partner" ? "market" : "exchange",
    trade_complaint: "complaints", farm_record: "records",
  };
  return page[type] ? "/workspace/" + page[type] + "?" + new URLSearchParams(type === "conversation" ? { thread: id } : { resource_id: id }).toString() : null;
}

function uniq<T extends { id: string }>(values: T[]) {
  const seen = new Set<string>();
  return values.filter(({ id }) => !seen.has(id) && !!seen.add(id));
}

function Polling({ refresh }: { refresh: () => Promise<void> }) {
  useEffect(() => {
    const visible = () => { if (document.visibilityState === "visible") void refresh(); };
    const timer = window.setInterval(visible, 20_000);
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh]);
  return null;
}

function InboxPanel({ actor, query }: { actor: LiveActor; query: string }) {
  const [result, setResult] = useState<Page<Thread>>();
  const [active, setActive] = useState<Thread>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const token = useRef(0);
  const poll = useRef(0);
  const mounted = useRef(false);
  const listWindow = useRef(25);

  const refresh = useCallback(async () => {
    const id = ++poll.current;
    try {
      const data = await live<Page<Thread>>("/conversations?limit=" + listWindow.current);
      if (mounted.current && id === poll.current) {
        setResult(data);
      }
    } catch (e) { if (mounted.current && id === poll.current) { setResult(undefined); setError(note(e, "Conversations could not be retrieved.")); } }
  }, []);
  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => { mounted.current = false; ++poll.current; };
  }, [refresh]);

  useEffect(() => {
    const params = new URLSearchParams(query);
    const id = params.get("thread"), type = params.get("context_type"), context = params.get("context_id");
    if (!id && !(type && context)) return;
    const routeRequest = ++token.current;
    let current = true;
    setBusy(true);
    setError("");
    setActive(undefined);
    const request = id
      ? live<Thread>("/conversations/" + encodeURIComponent(id))
      : live<Thread>("/conversations", { method: "POST", data: { context_type: type, context_id: context } });
    void request.then((thread) => {
      if (current && routeRequest === token.current) setActive(thread);
    }).catch((e) => {
      if (current && routeRequest === token.current) setError(note(e, "No conversation is available for that relationship."));
    }).finally(() => {
      if (current && routeRequest === token.current) setBusy(false);
    });
    return () => { current = false; };
  }, [query]);

  async function more() {
    if (busy || result?.next_offset == null) return;
    setBusy(true);
    setError("");
    try {
      const data = await live<Page<Thread>>("/conversations?offset=" + result.next_offset);
      listWindow.current = Math.min(100, result.next_offset + data.items.length);
      setResult((prev) => ({ ...data, items: uniq((prev?.items ?? []).concat(data.items)) }));
    } catch (e) { setError(note(e, "More conversations could not be loaded.")); }
    finally { setBusy(false); }
  }

  return <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(210px,1fr)_minmax(0,2fr)]">
    <Polling refresh={refresh} />
    <section className={card + " content-start"} aria-label="Conversations">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold text-[#203a2d]"><Inbox size={18} aria-hidden /> Conversations</h2>
        <button type="button" className={button} onClick={() => { setError(""); void refresh(); }} aria-label="Refresh conversations"><RefreshCw size={16} aria-hidden /></button>
      </div>
      {error && <p className={red} role="alert">{error}</p>}
      {!result && !error && <p className={soft} role="status">Loading conversations…</p>}
      {result && !result.items.length && <p className={soft}>Conversations appear when a request, case, or other authorized record gives you a place to talk.</p>}
      <ul className="grid gap-2">
        {result?.items.map((thread) => <li key={thread.id}>
          <button type="button" aria-pressed={active?.id === thread.id} onClick={() => {
            ++token.current; setBusy(false); setError(""); setActive(thread);
          }} className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-1 rounded-lg bg-[#f2f6f0] px-3 py-2 text-left hover:bg-[#e6efe7] aria-pressed:bg-[#e0eee3]">
            <span className="break-words text-sm font-semibold text-[#203a2d]">{thread.title}</span>
            {!!thread.unread_count && <span className="rounded-full bg-[#245139] px-2 text-xs text-white">{thread.unread_count} unread</span>}
            <span className={soft + " col-span-2"}>{when(thread.updated_at)}</span>
          </button>
        </li>)}
      </ul>
      {result?.next_offset != null && <button type="button" className={button} disabled={busy} onClick={() => void more()}>More conversations</button>}
    </section>
    {active ? <ThreadPanel key={active.id} actor={actor} thread={active} onRead={refresh} onClose={() => setActive(undefined)} />
      : <section className={card + " content-start"}><h2 className="font-semibold text-[#203a2d]">Conversation history</h2><p className={soft}>{busy ? "Opening conversation…" : "Choose a conversation to read and reply."}</p></section>}
  </div>;
}

function ThreadPanel({ actor, thread, onRead, onClose }: { actor: LiveActor; thread: Thread; onRead: () => Promise<void>; onClose: () => void }) {
  const [page, setPage] = useState<Page<Message>>();
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<PrivateFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const path = "/conversations/" + thread.id;
  const initial = useRef(true);
  const counter = useRef(0);
  const historyWindow = useRef(50);

  const refresh = useCallback(async () => {
    const request = ++counter.current;
    try {
      const data = await live<Page<Message>>(path + "/messages?limit=" + historyWindow.current);
      if (request !== counter.current) return;
      setPage(data);
      setError("");
    } catch (e) {
      if (request !== counter.current) return;
      setPage(undefined);
      setError(note(e, "This conversation is unavailable."));
    } finally { initial.current = false; }
  }, [path]);

  useEffect(() => {
    void refresh();
    return () => { ++counter.current; };
  }, [refresh]);

  async function mark() {
    try {
      await live(path + "/read", { method: "POST" });
      await onRead();
      setNotice("Conversation marked as read.");
    } catch (e) { setError(note(e, "Read status could not be saved.")); }
  }

  async function attach(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!picked || busy || files.length >= 5) return;
    setBusy(true);
    setError("");
    setNotice("");
    try { const uploaded = await uploadPrivate(picked, "conversation", thread.id); setFiles((prev) => [...prev, uploaded]); }
    catch (e) { setError(note(e, "Upload did not complete.")); }
    finally { setBusy(false); }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (!body.trim() && !files.length)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await live<Message>(path + "/messages", { method: "POST", data: { body: body.trim(), attachment_ids: files.map((file) => file.id) } });
      setPage((prev) => ({ items: uniq([result].concat(prev?.items ?? [])), next_offset: prev?.next_offset ?? null }));
      setBody(""); setFiles([]);
      setNotice("Message saved.");
      await onRead();
    } catch (e) { setError(note(e, "Message submission could not be confirmed. Refresh before retrying.")); }
    finally { setBusy(false); }
  }

  async function older() {
    if (busy || page?.next_offset == null) return;
    setBusy(true);
    try {
      const data = await live<Page<Message>>(path + "/messages?offset=" + page.next_offset);
      historyWindow.current = Math.min(100, page.next_offset + data.items.length);
      setPage((prev) => ({ ...data, items: uniq((prev?.items ?? []).concat(data.items)) }));
    } catch (e) { setError(note(e, "Older messages could not be loaded.")); }
    finally { setBusy(false); }
  }

  return <section className={card + " min-w-0 content-start"} aria-label="Conversation history">
    <Polling refresh={refresh} />
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2"><button type="button" className={button} aria-label="Close conversation" onClick={onClose}><ChevronLeft size={16} aria-hidden /></button><h2 className="break-words font-semibold text-[#203a2d]">{thread.title}</h2></div>
      <button type="button" className={button} onClick={() => void mark()} disabled={!page}><CheckCheck size={16} aria-hidden /> Mark as read</button>
    </header>
    {error && <p className={red} role="alert">{error}</p>}
    {notice && <p className={soft} role="status">{notice}</p>}
    {!page && initial.current && <p className={soft} role="status">Loading messages…</p>}
    {!!page && !page.items.length && <p className={soft}>No messages have been sent.</p>}
    {page?.next_offset != null && <button type="button" className={button} disabled={busy} onClick={() => void older()}>Older messages</button>}
    <ol className="grid max-h-[44dvh] min-w-0 gap-2 overflow-y-auto" aria-label="Messages">
      {page?.items.slice().reverse().map((message) => <li key={message.id} className={"grid min-w-0 gap-1 rounded-lg px-3 py-2 " + (message.sender_id === actor.id ? "bg-[#e3efe5]" : "bg-[#f3f5f3]")}>
        <p className="text-xs font-semibold text-[#476155]">{message.sender_id === actor.id ? "You" : "Participant"} · <time dateTime={message.created_at}>{when(message.created_at)}</time></p>
        {message.body && <p className="whitespace-pre-wrap break-words text-sm text-[#203a2d]">{message.body}</p>}
        {message.attachment_ids.map((id) => <AttachmentButton id={id} key={id} />)}
      </li>)}
    </ol>
    {page && <form className="grid gap-2" onSubmit={(e) => void send(e)}>
      <label htmlFor="ilms-live-message" className="text-sm font-semibold text-[#203a2d]">Message</label>
      <textarea id="ilms-live-message" className="min-h-24 w-full resize-y rounded-lg p-2 ring-1 ring-inset ring-[#c9d8cd]" maxLength={4000} value={body} onChange={(event) => setBody(event.target.value)} />
      {files.map((file) => <AttachmentButton id={file.id} filename={file.filename} key={file.id} remove={async () => {
        await live("/files/" + file.id, { method: "DELETE" });
        setFiles((prev) => prev.filter((item) => item.id !== file.id));
      }} />)}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className={button + " cursor-pointer focus-within:ring-2"}><Paperclip size={16} aria-hidden /><span>Add attachment</span>
          <input type="file" className="sr-only" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={busy || files.length >= 5} onChange={(event) => void attach(event)} /></label>
        <button type="submit" className={action} disabled={busy || (!body.trim() && !files.length)}><Send size={16} aria-hidden /> Send</button>
      </div>
    </form>}
  </section>;
}

function NotificationPanel({ actor }: { actor: LiveActor }) {
  const [result, setResult] = useState<Notices>();
  const [unread, setUnread] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const path = "/notifications?unread_only=" + (unread ? "true" : "false");
  const refresh = useCallback(async () => {
    const id = ++generation.current;
    try {
      const data = await live<Notices>(path);
      if (id === generation.current) setResult(data);
    } catch (e) {
      if (id === generation.current) { setResult(undefined); setError(note(e, "Notifications could not be retrieved.")); }
    }
  }, [path]);
  useEffect(() => {
    setResult(undefined); setError("");
    void refresh();
    return () => { ++generation.current; };
  }, [refresh]);

  async function select(actionPath?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (actionPath) await live(actionPath, { method: "POST" });
      await refresh();
    } catch (e) { setError(note(e, "Notification status could not be saved.")); }
    finally { setBusy(false); }
  }

  async function more() {
    if (busy || result?.next_offset == null) return;
    setBusy(true);
    setError("");
    try {
      const data = await live<Notices>(path + "&offset=" + result.next_offset);
      setResult((prev) => ({ ...data, items: uniq((prev?.items ?? []).concat(data.items)) }));
    } catch (e) { setError(note(e, "More notifications could not be loaded.")); }
    finally { setBusy(false); }
  }

  return <section className={card} aria-label="Notifications">
    <Polling refresh={refresh} />
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 font-semibold text-[#203a2d]"><Bell size={18} aria-hidden /> Notifications{result && <span className={soft}> · {result.unread_count} unread</span>}</h2>
      <div className="flex flex-wrap gap-2"><Link href="/workspace/notifications?view=preferences" className={button}><Settings2 size={16} aria-hidden /> Preferences</Link>
        <button type="button" className={button} disabled={busy || !result?.unread_count} onClick={() => void select("/notifications/read-all")}>Mark all as read</button></div>
    </div>
    <label className={"flex items-center gap-2 " + soft}><input type="checkbox" checked={unread} onChange={(event) => setUnread(event.target.checked)} /> Unread only</label>
    {error && <p className={red} role="alert">{error}</p>}
    {!result && !error && <p className={soft} role="status">Loading notifications…</p>}
    {result && !result.items.length && <p className={soft}>{unread ? "You have no unread notifications." : "You have no notifications yet."}</p>}
    <ul className="grid gap-2">
      {result?.items.map((item) => {
        const href = resourceLink(item.resource_type, item.resource_id, actor.role);
        return <li key={item.id} className={"grid gap-2 rounded-xl p-3 " + (item.read_at ? "bg-[#f5f7f5]" : "bg-[#e8f2e9]")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#203a2d]">{item.title}</h3><time dateTime={item.available_at} className={soft}>{when(item.available_at)}</time>
          </div>
          {item.body && <p className={soft}>{item.body}</p>}
          <div className="flex flex-wrap gap-2">{href && <Link href={href} className={button}>Open related record <ArrowRight size={16} aria-hidden /></Link>}
            {!item.read_at && <button type="button" className={button} disabled={busy} onClick={() => void select("/notifications/" + item.id + "/read")}>Mark as read</button>}</div>
        </li>;
      })}
    </ul>
    {result?.next_offset != null && <button type="button" className={button} disabled={busy} onClick={() => void more()}>More notifications</button>}
  </section>;
}

function PreferencePanel() {
  const [data, setData] = useState<Preferences>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    void live<Preferences>("/notifications/preferences").then((result) => { if (current) setData(result); })
      .catch((e) => { if (current) setError(note(e, "Preferences could not be retrieved.")); });
    return () => { current = false; };
  }, []);

  function isEnabled(kind: string, channel: Channel) {
    return data?.items.find((item) => item.kind === kind && item.channel === channel)?.enabled
      ?? data?.items.find((item) => item.kind === "*" && item.channel === channel)?.enabled
      ?? data?.defaults[channel] ?? false;
  }

  async function write(kind: string, channel: Channel, enabled: boolean) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const chosen = await live<Choice>("/notifications/preferences", { method: "PUT", data: { kind, channel, enabled } });
      setData((prev) => prev && ({ ...prev, items: [...prev.items.filter((old) => old.kind !== kind || old.channel !== channel), chosen] }));
    } catch (e) { setError(note(e, "Preference change was not confirmed.")); }
    finally { setBusy(false); }
  }
  return <section className={card} aria-label="Notification preferences">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-[#203a2d]">Notification preferences</h2><Link className={button} href="/workspace/notifications"><ChevronLeft size={16} aria-hidden /> Back to notifications</Link></div>
    <p className={soft}>External preferences apply only where a delivery service and verified destination are configured. Turning a channel on does not send a test notification.</p>
    {error && <p className={red} role="alert">{error}</p>}
    {!data && !error && <p className={soft} role="status">Loading preferences…</p>}
    {data && <div className="grid gap-3">{categories.map((category) => <fieldset className="grid gap-2 rounded-lg bg-[#f3f6f2] p-3" key={category.kind} disabled={busy}>
      <legend className="px-2 text-sm font-semibold text-[#203a2d]">{category.title}</legend>
      <div className="flex flex-wrap gap-4">{channels.map((channel) => <label className={"flex items-center gap-2 " + soft} key={channel.kind}>
        <input type="checkbox" checked={isEnabled(category.kind, channel.kind)} onChange={(event) => void write(category.kind, channel.kind, event.target.checked)} /> {channel.title}
      </label>)}</div>
    </fieldset>)}</div>}
  </section>;
}

function CommsBody({ actor, section }: { actor: LiveActor; section: string }) {
  const search = useSearchParams();
  if (section === "messages") return <InboxPanel key={actor.id} actor={actor} query={search.toString()} />;
  if (section === "preferences" || section === "notification-preferences" || search.get("view") === "preferences") return <PreferencePanel key={actor.id} />;
  return <NotificationPanel key={actor.id} actor={actor} />;
}

export function CommsLive(props: { actor: LiveActor; section: string }) {
  return <Suspense fallback={<p className={soft} role="status">Opening communications…</p>}><CommsBody {...props} /></Suspense>;
}
