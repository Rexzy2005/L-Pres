"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Bell, ChevronDown, LogOut, Menu, X } from "lucide-react";
import { getSavedSession, logoutSimulation, restoreSession, type ActiveSession } from "@/lib/auth";
import { JariLogo } from "@/components/brand/jari-logo";
import { DashboardTour } from "@/components/layout/dashboard-tour";
import { getFarmNotifications, type FarmNotification } from "@/lib/notifications";
import { getFarmerOnboarding } from "@/services";

type NavigationItem = { href: string; label: string; soon?: boolean };
type NavigationGroup = { label: string; items: NavigationItem[]; collapsible?: boolean };

type RoleShellProps = {
  children: React.ReactNode;
  workspace: string;
  eyebrow: string;
  navigation: NavigationGroup[];
  allowedRoles: Array<"farmer" | "admin" | "verification_agent" | "institutional_user">;
};

function homeForRole(role: string) {
  if (role === "farmer") return "/dashboard";
  if (role === "institutional_user") return "/institution";
  return "/admin";
}

function isActivePath(pathname: string, item: NavigationItem, homePath: string) {
  return pathname === item.href || (item.href !== homePath && pathname.startsWith(`${item.href}/`));
}

function WorkspaceNavigation({
  navigation,
  pathname,
  homePath,
  label,
  onNavigate,
}: {
  navigation: NavigationGroup[];
  pathname: string;
  homePath: string;
  label: string;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label={label} className="workspace-navigation space-y-1.5">
      {navigation.map((group) => {
        const groupIsActive = group.items.some((item) => !item.soon && isActivePath(pathname, item, homePath));
        if (group.collapsible === false && group.items.length === 1) {
          const item = group.items[0];
          const active = !item.soon && isActivePath(pathname, item, homePath);
          const itemContent = <><span>{item.label}</span>{item.soon ? <span className="rounded-full bg-[#eef0e9] px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#7c8375]">Soon</span> : active && <span className="h-1.5 w-1.5 rounded-full bg-[#cbd9c3]" />}</>;
          if (item.soon) return <span key={group.label} aria-disabled="true" title="Planned for a future module" className="flex min-h-11 cursor-not-allowed items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium text-[#9a9f94]">{itemContent}</span>;
          return <Link key={group.label} href={item.href} aria-current={active ? "page" : undefined} onClick={onNavigate} className={`workspace-nav-link flex min-h-11 items-center justify-between rounded-xl px-3.5 py-2.5 text-sm transition-colors ${active ? "bg-[#244b35] font-semibold text-white" : "font-medium text-[#566256] hover:bg-white/80 hover:text-[#294430]"}`}>{itemContent}</Link>;
        }

        return (
          <details key={group.label} open={groupIsActive} className="workspace-nav-group group rounded-xl">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[#526052] transition-colors hover:bg-white/75 hover:text-[#294430] [&::-webkit-details-marker]:hidden">
              <span>{group.label}</span><ChevronDown size={15} className="shrink-0 text-[#879182] transition-transform duration-200 group-open:rotate-180" />
            </summary>
            <div className="space-y-1 pb-1 pl-2 pt-1">
              {group.items.map((item) => {
                const active = !item.soon && isActivePath(pathname, item, homePath);
                const itemContent = <><span>{item.label}</span>{item.soon ? <span className="rounded-full bg-[#eef0e9] px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#7c8375]">Soon</span> : active && <span className="h-1.5 w-1.5 rounded-full bg-[#547253]" />}</>;
                if (item.soon) return <span key={item.href} aria-disabled="true" title="Planned for a future module" className="flex min-h-10 cursor-not-allowed items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium text-[#9a9f94]">{itemContent}</span>;
                return <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} onClick={onNavigate} className={`workspace-nav-link flex min-h-10 items-center justify-between rounded-lg px-3 py-2 text-[13px] transition-colors ${active ? "bg-[#e1eadb] font-semibold text-[#294b32]" : "font-medium text-[#667064] hover:bg-white/75 hover:text-[#294430]"}`}>{itemContent}</Link>;
              })}
            </div>
          </details>
        );
      })}
    </nav>
  );
}

export function RoleShell({ children, workspace, eyebrow, navigation, allowedRoles }: RoleShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [drawerMounted, setDrawerMounted] = useState(false);
  const [drawerVisible, setDrawerVisible] = useState(false);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const notificationPanelRef = useRef<HTMLDivElement>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [expandedNotification, setExpandedNotification] = useState<string | null>(null);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const signOutConfirmRef = useRef<HTMLButtonElement>(null);
  const [notifications, setNotifications] = useState<FarmNotification[]>([]);
  const [setupIncomplete, setSetupIncomplete] = useState(false);
  const homePath = session ? homeForRole(session.role) : "/dashboard";
  const visibleNavigation = setupIncomplete ? [{ label: "Setup", collapsible: false, items: [{ href: "/dashboard", label: "Continue setup" }] }] : navigation;

  useEffect(() => {
    let active = true;
    setMounted(true);
    const currentSession = getSavedSession();
    if (!currentSession) {
      router.replace("/login");
      return;
    }
    if (!allowedRoles.includes(currentSession.role)) {
      router.replace(homeForRole(currentSession.role));
      return;
    }
    setSession(currentSession);
    setSetupIncomplete(Boolean(currentSession.role === "farmer" && getFarmerOnboarding(currentSession.id) && !getFarmerOnboarding(currentSession.id)?.completed));

    // Verify session against real backend if token exists
    restoreSession().then((verified) => {
      if (!active) return;
      if (!verified) {
        router.replace("/login");
      } else {
        setSession(verified);
      }
    });

    const handleAuthExpired = () => {
      router.replace("/login");
    };
    window.addEventListener("jari:auth-expired", handleAuthExpired);

    return () => {
      active = false;
      window.removeEventListener("jari:auth-expired", handleAuthExpired);
    };
  }, [allowedRoles, router]);

  useEffect(() => {
    if (!session || session.role !== "farmer") return;
    const onboarding = getFarmerOnboarding(session.id);
    const incomplete = Boolean(onboarding && !onboarding.completed);
    setSetupIncomplete(incomplete);
    if (incomplete && pathname !== "/dashboard" && pathname !== "/setup") router.replace("/dashboard");
  }, [pathname, router, session]);

  useEffect(() => {
    setMobileNavigationOpen(false);
    setNotificationsOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!notificationsOpen) return;
    const closeOutside = (event: MouseEvent) => {
      if (notificationPanelRef.current && !notificationPanelRef.current.contains(event.target as Node)) setNotificationsOpen(false);
    };
    document.addEventListener("mousedown", closeOutside);
    return () => document.removeEventListener("mousedown", closeOutside);
  }, [notificationsOpen]);

  useEffect(() => {
    if (session?.role !== "farmer") return;
    const sync = () => setNotifications(getFarmNotifications());
    sync(); window.addEventListener("jari:mock-data-changed", sync);
    return () => window.removeEventListener("jari:mock-data-changed", sync);
  }, [session?.role]);

  useEffect(() => {
    const syncOtherTab = (event: StorageEvent) => {
      if (event.key?.startsWith("jari-demo:v1:") || event.key?.startsWith("jari-simulated-")) {
        window.dispatchEvent(new CustomEvent("jari:mock-data-changed", { detail: { key: event.key || "*" } }));
      }
      if (event.key === "jari-simulated-session" && !event.newValue) router.replace("/login");
    };
    window.addEventListener("storage", syncOtherTab);
    return () => window.removeEventListener("storage", syncOtherTab);
  }, [router]);

  useEffect(() => {
    if (mobileNavigationOpen) {
      setDrawerMounted(true);
      requestAnimationFrame(() => setDrawerVisible(true));
      return;
    }
    setDrawerVisible(false);
    const timer = window.setTimeout(() => setDrawerMounted(false), 300);
    return () => window.clearTimeout(timer);
  }, [mobileNavigationOpen]);

  useEffect(() => {
    if (!mobileNavigationOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileNavigationOpen(false);
        mobileMenuButtonRef.current?.focus();
      }
    };
    const closeOnDesktop = () => {
      if (window.matchMedia("(min-width: 1024px)").matches) setMobileNavigationOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", closeOnDesktop);
    return () => {
      document.body.style.overflow = originalOverflow;
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", closeOnDesktop);
    };
  }, [mobileNavigationOpen]);

  useEffect(() => {
    if (!signOutOpen) return;
    signOutConfirmRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSignOutOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [signOutOpen]);

  if (!mounted || !session || !allowedRoles.includes(session.role)) return null;

  const confirmSignOut = () => {
    logoutSimulation();
    router.push("/login");
  };

  const closeMobileNavigation = () => setMobileNavigationOpen(false);

  return (
    <div className="workspace-shell min-h-screen bg-[#f4f5f0] text-[#20261f]">
      <div className="mx-auto flex min-h-screen max-w-[1680px] gap-4 px-3 py-3 sm:gap-5 sm:px-5 sm:py-5 lg:gap-5 lg:px-6 lg:py-5">
        <aside className="workspace-sidebar hidden w-[252px] shrink-0 flex-col rounded-[1.35rem] bg-[#edf1e8] p-3.5 lg:sticky lg:top-5 lg:flex lg:h-[calc(100svh-2.5rem)] lg:overflow-y-auto">
          <Link href={homePath} className="workspace-brand flex min-h-[4.2rem] items-center rounded-xl px-2.5 py-2"><JariLogo size={28} /></Link>
          <div className="workspace-menu-label mb-3 mt-5 px-3 text-[10px] font-bold uppercase tracking-[.16em] text-[#859080]">Workspace</div>
          <div data-tour="workspace-navigation"><WorkspaceNavigation navigation={visibleNavigation} pathname={pathname} homePath={homePath} label={`${workspace} navigation`} /></div>
          <div className="mt-auto pt-6"><div className="rounded-[1.2rem] bg-white/75 p-4">
            <p className="text-xs font-semibold text-[#354537]">Need a hand?</p>
            <p className="mt-1 text-xs leading-5 text-[#72796f]">Contact the L-PRES team if you need help with your workspace.</p>
            <a href="mailto:info@lpres.ng" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#496b50] hover:text-[#244a35]">Get support <ArrowUpRight size={13} /></a>
            <button onClick={() => setSignOutOpen(true)} className="mt-3 block text-xs font-semibold text-[#a53f38] transition-colors hover:text-[#842e29] focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c97068]">Sign out</button>
          </div></div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="workspace-header sticky top-3 z-40 mb-3 rounded-[1.2rem] bg-white/90 px-4 py-3 shadow-[0_10px_30px_-25px_rgba(31,48,33,.4)] backdrop-blur-md sm:top-5 sm:mb-4 sm:px-5 sm:py-3.5 lg:px-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3 lg:block"><Link href={homePath} aria-label="L-PRES home" className="lg:hidden"><JariLogo size={23} /></Link><div className="hidden min-w-0 lg:block"><p className="text-[9px] font-bold uppercase tracking-[.17em] text-[#71806f]">{eyebrow}</p><h1 className="mt-0.5 truncate font-serif text-[1.4rem] leading-tight tracking-[-.025em] text-[#263329]">{workspace}</h1></div></div>
              <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                {session.role === "farmer" && <div ref={notificationPanelRef} className="relative"><button type="button" aria-label="Notifications" aria-expanded={notificationsOpen} aria-controls={notificationsOpen ? "notification-preview" : undefined} onClick={() => setNotificationsOpen((open) => !open)} className="relative flex h-10 w-10 items-center justify-center rounded-full bg-[#e9eee4] text-[#526052] transition-colors hover:bg-[#dfe8d9]"><Bell size={17} strokeWidth={1.7} />{notifications.length > 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#76916a]" />}</button>{notificationsOpen && <div id="notification-preview" className="absolute right-0 top-full z-[60] mt-3 w-[min(360px,calc(100vw-24px))] rounded-[1.25rem] bg-white p-3 shadow-[0_18px_55px_-25px_rgba(25,42,28,.42)]"><div className="flex items-center justify-between px-2 pb-2"><h2 className="text-sm font-semibold text-[#354237]">Notifications</h2><span className="text-[10px] text-[#899184]">Latest {Math.min(4, notifications.length)}</span></div><div className="space-y-1">{notifications.slice(0, 4).map((notification) => <div key={notification.id} className="rounded-xl bg-[#f7f8f4]"><button type="button" aria-expanded={expandedNotification === notification.id} onClick={() => setExpandedNotification((id) => id === notification.id ? null : notification.id)} className="w-full rounded-xl p-3 text-left hover:bg-[#eef2e9]"><span className="flex items-start justify-between gap-2"><span className="text-xs font-semibold text-[#354237]">{notification.title}</span><span className="shrink-0 text-[9px] text-[#899184]">{notification.time}</span></span><span className="mt-1 block text-[11px] leading-4 text-[#788174]">{notification.detail}</span>{expandedNotification === notification.id && <span className="mt-2 block pt-2 text-[11px] leading-5 text-[#59645a]">{notification.fullText}</span>}</button></div>)}</div>{notifications.length === 0 && <p className="px-3 py-4 text-xs text-[#788174]">No farm updates yet.</p>}<span aria-disabled="true" className="mt-2 flex min-h-10 cursor-not-allowed items-center justify-center gap-2 rounded-full bg-[#f2f3ef] text-xs font-semibold text-[#8b9086]">View all notifications <span className="rounded-full bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#7c8375]">Soon</span></span></div>}</div>}
                {session.role === "farmer" ? <Link href="/farm" data-tour="farm-profile" aria-label="View your farm profile" title="View farm profile" className="flex h-10 w-10 items-center justify-center rounded-full bg-[#dfe8d9] text-sm font-semibold text-[#37533b] transition-colors hover:bg-[#cdddc4]">{session.fullName.charAt(0).toUpperCase()}</Link> : <span className="hidden h-10 w-10 items-center justify-center rounded-full bg-[#dfe8d9] text-sm font-semibold text-[#37533b] sm:flex" aria-label={session.fullName}>{session.fullName.charAt(0).toUpperCase()}</span>}
                <button ref={mobileMenuButtonRef} data-tour="workspace-menu" type="button" aria-label={mobileNavigationOpen ? "Close workspace menu" : "Open workspace menu"} aria-expanded={mobileNavigationOpen} aria-controls={mobileNavigationOpen ? "mobile-workspace-navigation" : undefined} onClick={() => setMobileNavigationOpen((open) => !open)} className="flex h-10 w-10 items-center justify-center rounded-full bg-[#244b35] text-white transition-colors hover:bg-[#193d2b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#76916a] lg:hidden">{mobileNavigationOpen ? <X size={19} /> : <Menu size={19} />}</button>
              </div>
            </div>
          </header>

          <main data-tour="workspace-content" className="min-w-0 flex-1 py-2 sm:py-3">{children}</main>
        </div>
      </div>

      {drawerMounted && <>
        <button type="button" aria-hidden="true" tabIndex={-1} onClick={closeMobileNavigation} className={`fixed inset-0 z-40 bg-[#17231a]/45 transition-opacity duration-300 lg:hidden ${drawerVisible ? "opacity-100" : "opacity-0"}`} />
        <aside id="mobile-workspace-navigation" aria-label={`${workspace} menu`} aria-hidden={!mobileNavigationOpen} className={`fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col bg-[#f7f8f3] p-4 transition-transform duration-300 ease-out motion-reduce:transition-none lg:hidden sm:p-6 ${drawerVisible ? "translate-x-0" : "-translate-x-full"}`}>
          <div className="flex items-center justify-between gap-3 pb-4">
            <Link href={homePath} onClick={closeMobileNavigation} aria-label="L-PRES home"><JariLogo size={25} /></Link>
            <button type="button" onClick={closeMobileNavigation} aria-label="Close workspace menu" className="flex h-10 w-10 items-center justify-center rounded-full bg-[#e9eee4] text-[#405742] transition-colors hover:bg-[#dfe8d9]"><X size={18} /></button>
          </div>
          <p className="px-2 pb-2 pt-5 text-[10px] font-bold uppercase tracking-[.16em] text-[#859080]">Menu</p>
          <div className="min-h-0 flex-1 overflow-y-auto pb-3">
            <WorkspaceNavigation navigation={visibleNavigation} pathname={pathname} homePath={homePath} label={`${workspace} navigation`} onNavigate={closeMobileNavigation} />
          </div>
          <div className="pt-3"><button onClick={() => setSignOutOpen(true)} className="flex min-h-11 w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[#a53f38] transition-colors hover:bg-[#f9e9e6] hover:text-[#842e29] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c97068]">Sign out <ArrowUpRight size={15} /></button></div>
        </aside>
      </>}
      {signOutOpen && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#17231a]/45 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) setSignOutOpen(false); }}>
        <section role="alertdialog" aria-modal="true" aria-labelledby="sign-out-title" aria-describedby="sign-out-description" className="w-full max-w-sm rounded-[1.5rem] bg-[#f9faf6] p-6 shadow-[0_24px_80px_-24px_rgba(20,34,23,.45)]">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#f8e8e5] text-[#a53f38]"><LogOut size={19} /></div>
          <h2 id="sign-out-title" className="mt-4 font-serif text-xl font-medium tracking-tight text-[#263328]">Sign out of L-PRES?</h2>
          <p id="sign-out-description" className="mt-2 text-sm leading-6 text-[#6f796e]">You can sign back in any time with your account details.</p>
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setSignOutOpen(false)} className="min-h-11 rounded-full bg-[#e9eee4] px-5 text-sm font-semibold text-[#405742] transition-colors hover:bg-[#dfe8d9]">Stay signed in</button>
            <button ref={signOutConfirmRef} type="button" onClick={confirmSignOut} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#a53f38] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#842e29] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c97068]"><LogOut size={15} />Sign out</button>
          </div>
        </section>
      </div>}
      <DashboardTour enabled={session.role === "farmer"} userId={session.id} />
    </div>
  );
}
