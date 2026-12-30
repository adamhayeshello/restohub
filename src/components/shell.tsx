"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, ReactNode } from "react";
import { LayoutDashboard, MonitorSmartphone, ReceiptText, ChefHat, BookOpen, Users, Boxes, UserCog, CreditCard, Banknote, Receipt, Truck, BarChart3, Bell, Settings, Menu, X, Search, Moon, Sun, LogOut, UtensilsCrossed, CalendarCheck, Bike, TicketPercent, Building2, ChevronDown, ChevronsLeft, PanelLeft } from "lucide-react";
import { useApp, clearAppCache } from "@/lib/client";
import { Loading } from "./ui";

export const NAV = [
  { key: "dashboard", label: "Dashboard", href: "/admin", icon: LayoutDashboard },
  { key: "pos", label: "Point of Sale", href: "/admin/pos", icon: MonitorSmartphone },
  { key: "orders", label: "Orders", href: "/admin/orders", icon: ReceiptText },
  { key: "kitchen", label: "Kitchen Display", href: "/admin/kitchen", icon: ChefHat },
  { key: "menu", label: "Menu", href: "/admin/menu", icon: BookOpen },
  { key: "customers", label: "Customers", href: "/admin/customers", icon: Users },
  { key: "inventory", label: "Inventory", href: "/admin/inventory", icon: Boxes },
  { key: "staff", label: "Staff", href: "/admin/staff", icon: UserCog },
  { key: "payments", label: "Payments", href: "/admin/payments", icon: CreditCard },
  { key: "cash", label: "Cash Register", href: "/admin/cash", icon: Banknote },
  { key: "expenses", label: "Expenses", href: "/admin/expenses", icon: Receipt },
  { key: "purchases", label: "Purchases", href: "/admin/purchases", icon: Truck },
  { key: "reservations", label: "Reservations", href: "/admin/reservations", icon: CalendarCheck },
  { key: "delivery", label: "Delivery", href: "/admin/delivery", icon: Bike },
  { key: "offers", label: "Loyalty & Offers", href: "/admin/offers", icon: TicketPercent },
  { key: "reports", label: "Reports", href: "/admin/reports", icon: BarChart3 },
  { key: "notifications", label: "Notifications", href: "/admin/notifications", icon: Bell },
  { key: "settings", label: "Settings", href: "/admin/settings", icon: Settings },
];

export const NAV_GROUPS: { label: string; keys: string[] }[] = [
  { label: "Overview", keys: ["dashboard"] },
  { label: "Operations", keys: ["pos", "orders", "kitchen", "reservations", "delivery"] },
  { label: "Menu & Stock", keys: ["menu", "inventory", "purchases"] },
  { label: "Business", keys: ["payments", "cash", "expenses", "reports"] },
  { label: "People", keys: ["customers", "staff", "offers"] },
  { label: "Admin", keys: ["notifications", "settings"] },
];

export default function Shell({ children }: { children: ReactNode }) {
  const { data, loading, error, refresh, dark, setDark, branchId, setBranchId } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [mini, setMini] = useState(false);
  useEffect(() => { try { setMini(localStorage.getItem("rh-sidebar-mini") === "1"); } catch { /* ignore */ } }, []);
  const toggleMini = () => setMini(prev => { try { localStorage.setItem("rh-sidebar-mini", prev ? "0" : "1"); } catch { /* ignore */ } return !prev; });
  useEffect(() => { try { setCollapsed(JSON.parse(localStorage.getItem("rh-sidebar-collapsed") || "[]")); } catch { /* ignore */ } }, []);
  const toggleGroup = (label: string) => setCollapsed(prev => {
    const next = prev.includes(label) ? prev.filter(x => x !== label) : [...prev, label];
    try { localStorage.setItem("rh-sidebar-collapsed", JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  });
  // Smooth tabs: prefetch every sidebar route once, and silently refresh
  // data in the background on navigation (cached UI renders instantly,
  // no skeleton flash — skeleton is first-load only).
  useEffect(() => { NAV.forEach(n => router.prefetch(n.href)); }, [router]);
  useEffect(() => { refresh(); }, [pathname, refresh]);
  if (loading && !data) return <div className="min-h-screen bg-[#faf3e7] dark:bg-[#17100a]"><Loading /></div>;
  if (error && !data) return (
    <div className="flex min-h-screen items-center justify-center bg-[#faf3e7] dark:bg-[#17100a] p-6">
      <div className="text-center"><p className="font-bold text-lg">Could not load RestoHub</p><p className="text-sm opacity-70 mt-1">{error}</p>
      <button onClick={refresh} className="mt-4 rounded-xl bg-amber-600 text-white px-4 py-2 text-sm font-semibold">Retry</button></div>
    </div>
  );
  const user = data?.user;
  const allowed: string[] = user?.isSuperAdmin ? NAV.map(n => n.key) : (user?.permissions?.modules || []);
  const nav = NAV.filter(n => allowed.includes(n.key));
  const unread = (data?.notifications || []).filter((n: { isRead: boolean }) => !n.isRead).length;
  const currentKey = NAV.find(n => n.href === pathname)?.key;
  const denied = currentKey && !allowed.includes(currentKey);
  const searchResults = q.trim() ? [
    ...nav.filter(n => n.label.toLowerCase().includes(q.toLowerCase())).map(n => ({ label: n.label, href: n.href, kind: "Screen" })),
    ...(data?.orders || []).filter((o: { number: string }) => o.number.toLowerCase().includes(q.toLowerCase())).slice(0, 4).map((o: { number: string }) => ({ label: o.number, href: "/admin/orders", kind: "Order" })),
    ...(data?.menuItems || []).filter((m: { name: string }) => m.name.toLowerCase().includes(q.toLowerCase())).slice(0, 4).map((m: { name: string }) => ({ label: m.name, href: "/admin/menu", kind: "Menu item" })),
  ] : [];
  const logout = async () => { clearAppCache(); await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "logout" }) }); router.replace("/admin/login"); };
  const EASE = "duration-[1000ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";
  const renderSidebar = (isMini: boolean) => (
    <div className="flex h-full flex-col bg-[#221610] text-amber-50">

      <div className={`flex items-center py-5 transition-[padding] ${EASE} ${isMini ? "justify-center px-2" : "gap-3 px-5"}`}>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-600 shadow-lg shadow-amber-900/40" title="RestoHub"><UtensilsCrossed size={20} /></div>
        <div className={`overflow-hidden whitespace-nowrap transition-[opacity,width] duration-300 motion-reduce:transition-none ${isMini ? "w-0 opacity-0" : "w-auto opacity-100 delay-300"}`}><p className="font-bold leading-tight">RestoHub</p><p className="text-[11px] text-amber-200/60">Restaurant OS</p></div>
        <button className="ml-auto lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X size={20} /></button>
      </div>
      <nav className={`no-scrollbar flex-1 overflow-y-auto overflow-x-hidden pb-4 transition-[padding] ${EASE} ${isMini ? "px-2" : "px-3"}`}>
        {NAV_GROUPS.map(group => {
          const items = group.keys.map(k => nav.find(n => n.key === k)).filter(Boolean) as typeof nav;
          if (items.length === 0) return null;
          const hasActive = items.some(n => pathname === n.href);
          const isOpen = isMini || hasActive || !collapsed.includes(group.label);
          const groupUnread = group.keys.includes("notifications") ? unread : 0;
          return (
            <div key={group.label} className="mb-1">
              {isMini ? (
                <div className="flex items-center justify-center py-2" title={group.label} aria-label={group.label}>
                  <span className={`h-1 w-6 rounded-full transition-colors duration-500 ${hasActive ? "bg-amber-500" : "bg-amber-200/25"}`} />
                </div>
              ) : (
              <button onClick={() => toggleGroup(group.label)} aria-expanded={isOpen}
                className="flex w-full items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold uppercase tracking-widest text-amber-200/50 hover:bg-white/5 hover:text-amber-100/80 transition">
                <span className="flex-1 text-left">{group.label}</span>
                {!isOpen && groupUnread > 0 && <span className="rounded-full bg-red-500 px-2 py-0.5 text-[11px] font-bold normal-case tracking-normal text-white">{groupUnread}</span>}
                <ChevronDown size={14} className={`transition-transform duration-200 ${isOpen ? "" : "-rotate-90"}`} />
              </button>
              )}
              {isOpen && (
                <div className="space-y-0.5">
                  {items.map(n => {
                    const active = pathname === n.href;
                    return (
                      <Link key={n.key} href={n.href} prefetch onClick={() => setOpen(false)} title={isMini ? n.label : undefined} aria-label={n.label}
                        className={`relative flex items-center rounded-xl py-2 text-sm font-medium transition-[background-color,color,padding,transform] duration-500 motion-reduce:transition-none ${isMini ? "justify-center px-0" : "gap-3 px-3 hover:translate-x-0.5"} ${active ? "bg-amber-600 text-white shadow" : "text-amber-100/80 hover:bg-white/10"}`}>
                        <span className="relative shrink-0">
                          <n.icon size={isMini ? 19 : 17} className="transition-[width,height] duration-500 motion-reduce:transition-none" />
                          {isMini && n.key === "notifications" && unread > 0 && <span className="absolute -right-1.5 -top-1.5 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-[#221610]" />}
                        </span>
                        <span className={`overflow-hidden whitespace-nowrap transition-[opacity,width] duration-300 motion-reduce:transition-none ${isMini ? "w-0 opacity-0" : "w-auto opacity-100 delay-300"}`}>{n.label}</span>
                        {!isMini && n.key === "notifications" && unread > 0 && <span className="ml-auto rounded-full bg-red-500 px-2 py-0.5 text-[11px] font-bold text-white">{unread}</span>}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>
      <div className={`border-t border-white/10 transition-[padding] ${EASE} ${isMini ? "p-2" : "p-4"}`}>
        <div className={`flex items-center ${isMini ? "justify-center" : "gap-3"}`} title={isMini ? `${user?.name || ""} · ${user?.role || ""}` : undefined}>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-600/25 text-sm font-bold text-amber-200">{(user?.name || "R").trim().charAt(0).toUpperCase()}</div>
          <div className={`min-w-0 overflow-hidden whitespace-nowrap transition-[opacity,width] duration-300 motion-reduce:transition-none ${isMini ? "w-0 opacity-0" : "w-auto opacity-100 delay-300"}`}>
            <p className="text-sm font-semibold truncate">{user?.name}</p>
            <p className="text-[11px] uppercase tracking-wide text-amber-200/60">{user?.role}</p>
          </div>
        </div>
        <button onClick={logout} title={isMini ? "Logout" : undefined} aria-label="Logout" className={`mt-3 flex items-center rounded-xl bg-white/10 py-2 text-sm transition-[background-color,padding] duration-500 motion-reduce:transition-none hover:bg-white/15 w-full ${isMini ? "justify-center px-0" : "gap-2 px-3"}`}><LogOut size={16} className="shrink-0" /><span className={`overflow-hidden whitespace-nowrap transition-[opacity,width] duration-300 motion-reduce:transition-none ${isMini ? "w-0 opacity-0" : "w-auto opacity-100 delay-300"}`}>Logout</span></button>
      </div>
    </div>
  );
  return (
    <div className="min-h-screen bg-[#faf3e7] text-stone-900 dark:bg-[#17100a] dark:text-amber-50">
      <aside className={`fixed inset-y-0 left-0 z-40 hidden transition-[width] ${EASE} lg:block ${mini ? "w-[76px]" : "w-64"}`}>
        {renderSidebar(mini)}
        <button onClick={toggleMini} aria-label={mini ? "Expand sidebar" : "Collapse sidebar"} title={mini ? "Expand sidebar" : "Collapse sidebar"}
          className="absolute -right-3.5 top-1/2 z-50 flex h-14 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-amber-900/20 bg-[#221610] text-amber-200 shadow-xl transition hover:bg-amber-700 hover:text-white">
          <ChevronsLeft size={16} className={`transition-transform ${EASE} ${mini ? "rotate-180" : ""}`} />
        </button>
      </aside>
      {open && <div className="fixed inset-0 z-50 lg:hidden"><div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} /><div className="absolute inset-y-0 left-0 w-72">{renderSidebar(false)}</div></div>}
      <div className={`transition-[padding] ${EASE} ${mini ? "lg:pl-[76px]" : "lg:pl-64"}`}>
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-amber-900/10 dark:border-white/10 bg-[#faf3e7]/90 dark:bg-[#17100a]/90 backdrop-blur px-4 py-3 sm:px-6">
          <button className="lg:hidden rounded-xl border border-amber-900/15 dark:border-white/15 p-2" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={18} /></button>
          <button className="hidden lg:block rounded-xl border border-amber-900/15 dark:border-white/15 p-2 transition hover:bg-amber-100/60 dark:hover:bg-white/10" onClick={toggleMini} aria-label={mini ? "Expand sidebar" : "Collapse sidebar"} title={mini ? "Expand sidebar" : "Collapse sidebar"}><PanelLeft size={18} /></button>
          <div className="relative flex-1 max-w-md">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search screens, orders, menu…"
              className="w-full rounded-full border border-amber-900/15 dark:border-white/15 bg-white dark:bg-white/10 py-2 pl-9 pr-4 text-sm outline-none focus:ring-2 focus:ring-amber-500" />
            {searchResults.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-2 overflow-hidden rounded-2xl border border-amber-900/10 bg-white dark:bg-[#2d2015] shadow-xl">
                {searchResults.map((r, i) => <Link key={i} href={r.href} onClick={() => setQ("")} className="flex justify-between px-4 py-2.5 text-sm hover:bg-amber-50 dark:hover:bg-white/5"><span>{r.label}</span><span className="text-xs opacity-50">{r.kind}</span></Link>)}
              </div>
            )}
          </div>
          {(data?.branches || []).length > 0 && (
            <label className="flex items-center gap-1.5 rounded-full border border-amber-900/15 dark:border-white/15 bg-white dark:bg-white/10 px-2.5 py-1.5 text-xs font-semibold">
              <Building2 size={14} className="opacity-60" />
              <select value={branchId} onChange={e => setBranchId(e.target.value)} aria-label="Branch"
                className="max-w-[130px] bg-transparent outline-none">
                <option value="ALL">All Branches</option>
                {(data.branches || []).filter((b: any) => b.isActive).map((b: any) => (
                  <option key={b.id} value={b.id}>{b.name}{b.isMain ? " (Main)" : ""}</option>
                ))}
              </select>
            </label>
          )}
          <button onClick={() => setDark(!dark)} className="rounded-full border border-amber-900/15 dark:border-white/15 p-2" aria-label="Toggle theme">{dark ? <Sun size={17} /> : <Moon size={17} />}</button>
          <Link href="/admin/notifications" className="relative rounded-full border border-amber-900/15 dark:border-white/15 p-2" aria-label="Notifications">
            <Bell size={17} />{unread > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{unread}</span>}
          </Link>
        </header>
        <main>
          {denied ? (
            <div className="mx-auto max-w-lg p-10 text-center">
              <p className="text-xl font-bold">Access denied</p>
              <p className="mt-2 text-sm opacity-70">Your role ({user?.role}) does not have access to this screen. Use the sidebar to go to your screens.</p>
            </div>
          ) : children}
        </main>
      </div>
    </div>
  );
}
