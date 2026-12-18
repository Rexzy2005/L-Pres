"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, Bell, ClipboardList, MapPin, MessageSquare, Stethoscope, Store, Tractor, Wallet,
  type LucideIcon,
} from "lucide-react";
import { live } from "@/lib/ilms-live-client";

type Action = { href: string; label: string; icon: LucideIcon };
type Metric = { key: string; label: string; value: string; detail: string; href: string; available: boolean };
type Attention = { id: string; title: string; detail: string; href: string };
type Summary = { scope: string; period: string; metrics: Metric[]; attention: Attention[]; clear: string };

const icons: Record<string, LucideIcon> = {
  livestock: Tractor, income: Wallet, outstanding: Wallet, illness: Stethoscope, trackers: MapPin,
  incidents: AlertTriangle, messages: MessageSquare, listings: Store, requests: ClipboardList,
  assignments: Tractor, activities: MapPin, warnings: Bell, farms: Tractor, entries: ClipboardList,
  accounts: ClipboardList, organisations: Store,
};

export function OperationalOverview({ actorId, actions }: { actorId: string; actions: Action[] }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setSummary(await live<Summary>("/workspace/summary"));
    } catch (cause) {
      setSummary(null);
      setError(cause instanceof Error ? cause.message : "The workspace figures could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load, actorId]);

  return <div className="ilms-stack" data-dashboard={error ? "error" : loading ? "loading" : "ready"}>
    <section className="ilms-card">
      <header className="ilms-cardhead">
        <h2>Your records</h2>
        <p>{summary?.period || "Figures are loaded from your authorized records."}</p>
      </header>
      {loading && <p role="status" className="ilms-empty">Loading your records…</p>}
      {error && <div className="ilms-feedback error" role="alert"><p>{error}</p><button type="button" className="ilms-secondary" onClick={() => void load()}>Try again</button></div>}
      {!loading && !error && summary && <>
        <p className="ilms-muted">{summary.scope}</p>
        <div className="ilms-metrics">
          {summary.metrics.map(item => {
            const Icon = icons[item.key] || ClipboardList;
            return <Link key={item.key} href={item.href} data-metric={item.key}>
              <Icon size={18} aria-hidden />
              <strong>{item.available ? item.value : "Unavailable"}</strong>
              <span>{item.label}</span>
              <small>{item.detail}</small>
            </Link>;
          })}
        </div>
      </>}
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
      {loading && <p role="status" className="ilms-empty">Checking items that need attention…</p>}
      {error && <p role="alert" className="ilms-feedback error">Attention items were not loaded. The figures above are not available either.</p>}
      {!loading && !error && summary && summary.attention.length === 0 && <p className="ilms-empty">{summary.clear}</p>}
      {!loading && !error && summary && summary.attention.length > 0 && <ul className="ilms-list">
        {summary.attention.map(item => <li key={item.id} className="ilms-entry">
          <Link href={item.href}><strong>{item.title}</strong><span>{item.detail}</span></Link>
        </li>)}
      </ul>}
    </section>
  </div>;
}
