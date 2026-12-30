"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, ArrowRight, Bell, ClipboardList, MapPin, MessageSquare, Stethoscope, Store, Tractor, Wallet,
  type LucideIcon,
} from "lucide-react";
import { live } from "@/lib/ilms-live-client";

type Action = { href: string; label: string; icon: LucideIcon };
type Metric = { key: string; label: string; value: string; detail: string; href: string; available: boolean };
type Attention = { priority: boolean; id: string; title: string; detail: string; href: string };
type Summary = { scope: string; period: string; metrics: Metric[]; attention: Attention[]; upcoming?: Attention[]; recent?: Attention[]; clear: string };

const icons: Record<string, LucideIcon> = {
  livestock: Tractor, expense: Wallet, difference: Wallet, income: Wallet, outstanding: Wallet, illness: Stethoscope, trackers: MapPin,
  incidents: AlertTriangle, messages: MessageSquare, listings: Store, requests: ClipboardList,
  assignments: Tractor, activities: MapPin, warnings: Bell, farms: Tractor, entries: ClipboardList,
  accounts: ClipboardList, organisations: Store,
};

export function OperationalOverview({ actorId, actions }: { actorId: string; actions: Action[] }) {
  return <Dashboard key={actorId} actions={actions} />;
}

function Dashboard({ actions }: { actions: Action[] }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    // Skip a discarded mount and never apply a previous account's response.
    queueMicrotask(async () => {
      if (!active) return;
      try {
        const data = await live<Summary>("/workspace/summary");
        if (active) setSummary(data);
      } catch (cause) {
        if (active) setError((cause instanceof Error && cause.message) || "Could not load your records.");
      }
    });
    return () => { active = false; };
  }, [attempt]);

  const money = summary?.metrics.filter(item => item.href === "/workspace/finance") ?? [];
  const counts = summary?.metrics.filter(item => item.href !== "/workspace/finance") ?? [];
  const needsMembership = counts.some(item => item.key === "listings" && !item.available);
  const firstAnimal = counts.some(item => item.key === "livestock" && item.available && item.value === "0")
    && actions.some(action => action.href === "/workspace/livestock#register");
  const alerts = summary?.attention ?? [];
  const visible = Math.max(2, alerts.filter(item => item.priority).length);
  return <div className="ilms-stack overview" data-dashboard={error ? "error" : summary ? "ready" : "loading"}>
    {!!actions.length && <section aria-labelledby="overview-actions">
      <h2 id="overview-actions">Quick actions</h2>
      {firstAnimal && <p>No active livestock yet. Choose Add animal to register an individual or a group.</p>}
      <div className="overview-actions">
        {actions.map(({ href, label, icon: Icon }) =>
          <Link key={href} href={href}><Icon size={19} aria-hidden />{label}</Link>)}
      </div>
    </section>}
    {!summary && !error && <p role="status" className="ilms-empty">Checking records and alerts…</p>}
    {error && <div className="ilms-feedback error" role="alert">
      <strong>Records and alerts unavailable</strong><p>{error}</p>
      <button type="button" className="ilms-secondary" onClick={() => { setError(""); setAttempt(n => n + 1); }}>Try again</button>
    </div>}
    {summary && <>
      {alerts.length > 0 && <section className="overview-alerts">
        <h2><AlertTriangle size={19} aria-hidden />Needs attention</h2>
        <AttentionList items={alerts.slice(0, visible)} />
        {alerts.length > visible && <details><summary>More items ({alerts.length - visible})</summary>
          <AttentionList items={alerts.slice(visible)} />
        </details>}
      </section>}
      {!!summary.upcoming?.length && <section className="overview-timeline ilms-card">
        <h2>Upcoming vaccination follow-ups</h2><AttentionList items={summary.upcoming}/>
      </section>}
      <section className="ilms-card">
        <header><h2>Your records</h2><p>{summary.scope}</p><p>{summary.period}</p></header>
        {!alerts.length && summary.clear && <p className="ilms-empty">{summary.clear}
          {needsMembership && <> <Link href="/support" className="font-semibold underline">Contact L-PRES</Link></>}
        </p>}
        {!!counts.length && <div className="overview-counts">{counts.map(item => <Figure key={item.key} item={item} />)}</div>}
        {!!money.length && <div>
          <h3>Farm finances · All time</h3>
          <div className="overview-money">{money.map(item => <Figure key={item.key} item={item} />)}</div>
        </div>}
      </section>
      {!!summary.recent?.length && <section className="overview-timeline ilms-card">
        <h2>Recently added records</h2><AttentionList items={summary.recent}/>
      </section>}
    </>}
  </div>;
}

function AttentionList({ items }: { items: Attention[] }) {
  return <ul>{items.map(item => <li key={item.id}>
    <Link href={item.href}><span><strong>{item.title}</strong><small>{item.detail}</small></span><ArrowRight size={18} aria-hidden /></Link>
  </li>)}</ul>;
}

function Figure({ item }: { item: Metric }) {
  const Icon = icons[item.key] || ClipboardList;
  const body = <>
    <span><Icon size={17} aria-hidden />{item.label}</span>
    <strong>{item.available ? item.value : "Unavailable"}</strong>
    {item.available && <small>{item.detail}</small>}
  </>;
  return item.available ? <Link data-metric={item.key} href={item.href}>{body}</Link>
    : <div data-metric={item.key}>{body}</div>;
}
