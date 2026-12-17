"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, Bell, ClipboardList, MapPin, Stethoscope, Store, Tractor, Wallet,
  type LucideIcon,
} from "lucide-react";
import { live, LiveError, type LiveActor } from "@/lib/ilms-live-client";

type Role = "farmer" | "crop" | "partner" | "extension" | "health" | "supervisor" | "value" | "coordinator" | "security" | "admin";
type Action = { href: string; label: string; icon: LucideIcon };
type Farm = { id: string; name: string; farm_type: string; active: boolean; district: string };
type Report = { metrics: Record<string, unknown> };
type Page<T> = { items: T[]; limit?: number; next_after?: string | null; next_before?: string | null };
type CaseItem = { id: string; status: string; symptoms: string; urgency: string; created_at: string };
type AdvisoryItem = { id: string; title?: string; status?: string; severity?: string };
type Engagement = { id: string; status: string; listing_title?: string | null };
type Listing = { id: string; status: string; title: string };
type Device = { id: string; status: string; serial: string };
type Incident = { id: string; status: string; summary?: string };
type Assignment = { id: string; district: string };
type Support = { id: string; status: string; category: string };
type Activity = { id: string; status: string };
type Metric = { label: string; value: string; detail: string; href: string; icon: LucideIcon };
type Attention = { id: string; title: string; detail: string; href: string };

const naira = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });
const words = (value: string) => value.replace(/_/g, " ");

function money(value: unknown) {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? naira.format(amount) : "—";
}
function add(values: unknown[]) {
  const kobo = values.reduce<number>((sum, value) => sum + Math.round(Number(value ?? 0) * 100), 0);
  return (kobo / 100).toFixed(2);
}
function speciesTotal(metrics: Record<string, unknown>) {
  const species = metrics.current_active_by_species;
  if (!species || typeof species !== "object") return { head: 0, lines: [] as string[] };
  const lines = Object.entries(species as Record<string, unknown>).map(([name, count]) => `${words(name)} ${Number(count) || 0}`);
  const head = Object.values(species as Record<string, unknown>).reduce<number>((sum, count) => sum + (Number(count) || 0), 0);
  return { head, lines };
}
function pageNote(count: number, limit = 100) {
  return count >= limit ? `Latest ${limit}. Open the section for the full list.` : "";
}
async function optional<T>(path: string): Promise<T | null> {
  try { return await live<T>(path); }
  catch (error) {
    if (error instanceof LiveError && (error.status === 403 || error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}
function isLowStock(row: unknown) {
  return !!row && typeof row === "object" && "low_stock" in row && Boolean((row as { low_stock?: unknown }).low_stock);
}

export function OperationalOverview({ actor, role, unread, actions }: {
  actor: LiveActor; role: Role; unread: number | null; actions: Action[];
}) {
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [attention, setAttention] = useState<Attention[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const next = await loadRole(actor, role, unread);
      setMetrics(next.metrics);
      setAttention(next.attention);
      setNote(next.note);
    } catch (cause) {
      setMetrics([]);
      setAttention([]);
      setNote("");
      setError(cause instanceof Error ? cause.message : "The workspace figures could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [actor, role, unread]);

  useEffect(() => { void load(); }, [load]);

  return <div className="ilms-stack">
    <section className="ilms-card">
      <header className="ilms-cardhead"><h2>Today</h2><p>Figures come from your authorized records.</p></header>
      {loading && <p role="status" className="ilms-empty">Loading your records…</p>}
      {error && <div className="ilms-feedback error" role="alert"><p>{error}</p><button type="button" className="ilms-secondary" onClick={() => void load()}>Try again</button></div>}
      {!loading && !error && metrics.length === 0 && <p className="ilms-empty">{note || "Nothing to summarise yet."}</p>}
      {!loading && !error && metrics.length > 0 && <div className="ilms-metrics">
        {metrics.map(item => {
          const Icon = item.icon;
          return <Link key={item.label} href={item.href}>
            <Icon size={18} aria-hidden />
            <strong>{item.value}</strong>
            <span>{item.label}</span>
            <small>{item.detail}</small>
          </Link>;
        })}
      </div>}
      {note && !error && <p className="ilms-muted">{note}</p>}
    </section>

    <section className="ilms-card">
      <header className="ilms-cardhead"><h2>Quick actions</h2></header>
      <div className="ilms-actions">
        {actions.map(action => {
          const Icon = action.icon;
          return <Link key={action.href} href={action.href}><Icon size={16} aria-hidden />{action.label}</Link>;
        })}
      </div>
    </section>

    <section className="ilms-card">
      <header className="ilms-cardhead"><h2>Needs attention</h2></header>
      {!loading && attention.length === 0 && <p className="ilms-empty">{emptyAttention(role)}</p>}
      {attention.length > 0 && <ul className="ilms-list">
        {attention.map(item => <li key={item.id} className="ilms-entry">
          <Link href={item.href}><strong>{item.title}</strong><span>{item.detail}</span></Link>
        </li>)}
      </ul>}
    </section>
  </div>;
}

function emptyAttention(role: Role) {
  if (role === "farmer") return "No open illness reports, unread messages, or active warnings.";
  if (role === "crop" || role === "partner") return "No exchange requests are waiting.";
  if (role === "extension") return "No assigned requests are waiting.";
  return "Nothing in your authorized scope needs attention right now.";
}

async function loadRole(actor: LiveActor, role: Role, unread: number | null) {
  if (role === "farmer") return loadFarmer(unread);
  if (role === "crop" || role === "partner") return loadTrade(role);
  if (role === "extension" || role === "coordinator") return loadExtension(role);
  if (role === "health" || role === "supervisor" || role === "value" || role === "security") return loadInstitution(actor, role, unread);
  return loadAdmin();
}

async function loadFarmer(unread: number | null) {
  const farms = (await live<Farm[]>("/farms?limit=200")).filter(farm => farm.active && farm.farm_type === "livestock");
  const shown = farms.slice(0, 6);
  const reports = await Promise.all(shown.map(async farm => ({
    farm,
    population: await live<Report>(`/reports/population?farm_id=${farm.id}&limit=1`),
    finance: await live<Report>(`/reports/finance?farm_id=${farm.id}&limit=1`),
    feed: await live<Report>(`/reports/feed?farm_id=${farm.id}&limit=1`),
  })));
  const [cases, advisories, engagements, incidents] = await Promise.all([
    live<Page<CaseItem>>("/health/cases?limit=20"),
    optional<Page<AdvisoryItem>>("/advisories?limit=10"),
    optional<Page<Engagement>>("/trade/engagements?limit=20"),
    shown[0] ? optional<Page<Incident>>(`/tracking/farms/${shown[0].id}/incidents?limit=20`) : Promise.resolve(null),
  ]);
  const devices = shown[0] ? await optional<Page<Device>>(`/tracking/farms/${shown[0].id}/devices?limit=50`) : null;
  const population = reports.map(item => speciesTotal(item.population.metrics));
  const head = population.reduce((sum, item) => sum + item.head, 0);
  const species = population.flatMap(item => item.lines).filter((line, index, all) => all.indexOf(line) === index);
  const finance = reports.map(item => item.finance.metrics);
  const lowStock = reports.flatMap(item => {
    const stock = item.feed.metrics.current_feed_stock;
    return Array.isArray(stock) ? stock.filter(isLowStock) : [];
  });
  const openCases = (cases.items ?? []).filter(item => item.status !== "resolved");
  const openIncidents = (incidents?.items ?? []).filter(item => item.status !== "resolved" && item.status !== "closed");
  const metrics: Metric[] = [
    { label: "Livestock", value: String(head), detail: species.slice(0, 3).join(" · ") || "Active animals and groups", href: "/workspace/livestock", icon: Tractor },
    { label: "Recorded income", value: money(add(finance.map(item => item.received))), detail: "Received amounts, not a bank balance", href: "/workspace/finance", icon: Wallet },
    { label: "Outstanding", value: money(add(finance.map(item => item.receivable))), detail: "Recorded amounts still unpaid", href: "/workspace/finance", icon: Wallet },
    { label: "Illness reports", value: String(openCases.length), detail: pageNote(cases.items?.length ?? 0, 20) || "Not yet resolved", href: "/workspace/health", icon: Stethoscope },
    { label: "Trackers", value: devices ? String(devices.items.length) : "—", detail: devices?.next_after ? "More devices exist on this farm" : (shown[0]?.name || "No livestock farm yet"), href: "/workspace/tracking", icon: MapPin },
    { label: "Messages", value: unread === null ? "—" : String(unread), detail: unread === null ? "Unread count unavailable" : "Unread notifications", href: "/workspace/notifications", icon: Bell },
  ];
  const attention: Attention[] = [
    ...(advisories?.items ?? []).slice(0, 3).map(item => ({ id: item.id, title: item.title || "Disease warning", detail: "Published warning for your area", href: "/workspace/advisories" })),
    ...openCases.slice(0, 3).map(item => ({ id: item.id, title: item.symptoms, detail: `${words(item.urgency)} · ${words(item.status)}`, href: "/workspace/health" })),
    ...openIncidents.slice(0, 2).map(item => ({ id: item.id, title: "Livestock security report", detail: words(item.status), href: "/workspace/tracking" })),
    ...(engagements?.items ?? []).filter(item => item.status === "requested" || item.status === "accepted").slice(0, 2).map(item => ({ id: item.id, title: item.listing_title || "Exchange request", detail: words(item.status), href: "/workspace/exchange" })),
  ];
  if (lowStock.length) attention.unshift({ id: "feed", title: "Feed stock is low", detail: `${lowStock.length} stock line${lowStock.length === 1 ? "" : "s"} at or below the reorder level`, href: "/workspace/records" });
  const basis = reports[0]?.population.metrics.population_basis;
  const note = farms.length === 0
    ? "Register a farm and your first animals to see population, money and health here."
    : farms.length > shown.length
      ? `Population and money include the first ${shown.length} livestock farms. Headcount follows the server inventory and does not add identified animals on top of their group.`
      : typeof basis === "string" ? basis : "";
  return { metrics, attention, note };
}

async function loadTrade(role: Role) {
  const [listings, engagements] = await Promise.all([
    live<Page<Listing>>(role === "crop" ? "/trade/listings?mine=true&limit=100" : "/trade/listings?limit=100"),
    live<Page<Engagement>>("/trade/engagements?limit=100"),
  ]);
  const active = (listings.items ?? []).filter(item => item.status === "active");
  const waiting = (engagements.items ?? []).filter(item => item.status === "requested" || item.status === "accepted");
  const href = role === "partner" ? "/workspace/market" : "/workspace/exchange";
  return {
    metrics: [
      { label: role === "partner" ? "Visible listings" : "Your listings", value: String(listings.items?.length ?? 0), detail: pageNote(listings.items?.length ?? 0) || `${active.length} currently open`, href, icon: Store },
      { label: "Requests", value: String(engagements.items?.length ?? 0), detail: pageNote(engagements.items?.length ?? 0) || `${waiting.length} still in progress`, href, icon: ClipboardList },
    ],
    attention: waiting.slice(0, 5).map(item => ({ id: item.id, title: item.listing_title || "Exchange request", detail: words(item.status), href })),
    note: role === "crop" ? "This workspace is for by-products, feed resources and processed manure." : "Eligible livestock and farmer engagements stay inside your approved organisation.",
  };
}

async function loadExtension(role: Role) {
  const [assignments, requests, activities] = await Promise.all([
    live<Page<Assignment>>("/extension/assignments?limit=100"),
    live<Page<Support>>("/extension/requests?limit=100"),
    optional<Page<Activity>>("/extension/activities?limit=100"),
  ]);
  const open = (requests.items ?? []).filter(item => item.status !== "resolved" && item.status !== "closed");
  return {
    metrics: [
      { label: "Assigned farmers", value: String(assignments.items?.length ?? 0), detail: pageNote(assignments.items?.length ?? 0) || "Active assignments", href: "/workspace/support", icon: Tractor },
      { label: "Open requests", value: String(open.length), detail: pageNote(requests.items?.length ?? 0, 100) || "Support still in progress", href: "/workspace/support", icon: ClipboardList },
      { label: "Field activities", value: String(activities?.items.length ?? 0), detail: activities ? pageNote(activities.items.length) || "Recorded visits and follow-up" : "Not available for this account", href: "/workspace/field-activity", icon: MapPin },
    ],
    attention: open.slice(0, 5).map(item => ({ id: item.id, title: words(item.category), detail: words(item.status), href: "/workspace/support" })),
    note: role === "coordinator" ? "Counts stay inside your assigned extension area." : "Only farmers assigned to you are included.",
  };
}

async function loadInstitution(actor: LiveActor, role: Role, unread: number | null) {
  const district = actor.lga || actor.jurisdiction[0];
  const area = role === "health" ? "health" : role === "value" ? "trade" : role === "security" ? "security" : role === "supervisor" ? "registry" : "extension";
  const aggregate = district ? await optional<{ totals: Record<string, number>; breakdowns: Record<string, Record<string, number>> }>(`/institutional/metrics?area=${area}&district=${encodeURIComponent(district)}`) : null;
  const totals = aggregate?.totals ?? {};
  const metrics: Metric[] = Object.entries(totals).slice(0, 4).map(([key, value]) => ({
    label: words(key),
    value: String(value),
    detail: district || "Assigned area",
    href: role === "security" ? "/workspace/tracking" : role === "value" ? "/workspace/exchange" : "/workspace/institutional-reports",
    icon: role === "security" ? AlertTriangle : role === "health" ? Stethoscope : ClipboardList,
  }));
  if (unread !== null) metrics.push({ label: "Unread", value: String(unread), detail: "Notifications for this account", href: "/workspace/notifications", icon: Bell });
  const cases = role === "health" || role === "supervisor" ? await optional<Page<CaseItem>>("/health/cases?limit=20") : null;
  const waiting = (cases?.items ?? []).filter(item => item.status !== "resolved");
  return {
    metrics,
    attention: waiting.slice(0, 5).map(item => ({ id: item.id, title: item.symptoms, detail: `${words(item.status)} · ${item.urgency ? words(item.urgency) : "reported"}`, href: "/workspace/health" })),
    note: aggregate ? "These totals are calculated on the server for your authorized area. Registry entries are not the same as animal headcount." : district ? "This account cannot view that area report." : "Complete your assigned local government area to see operational totals.",
  };
}

async function loadAdmin() {
  const accounts = await optional<Page<{ id: string; active?: boolean }>>("/staff/accounts?limit=100");
  const organisations = await optional<Page<{ id: string; status?: string }>>("/trade/organizations?limit=100");
  return {
    metrics: [
      { label: "Accounts in scope", value: accounts ? String(accounts.items.length) : "—", detail: accounts ? pageNote(accounts.items.length) || "Assigned local government areas" : "Account management is not assigned", href: "/workspace/access", icon: ClipboardList },
      { label: "Organisations", value: organisations ? String(organisations.items.length) : "—", detail: organisations ? pageNote(organisations.items.length) || "Market organisations you can review" : "Organisation review is not assigned", href: "/workspace/organizations", icon: Store },
    ],
    attention: [] as Attention[],
    note: "Administration stays inside assigned permissions. This screen does not show every farmer record.",
  };
}
