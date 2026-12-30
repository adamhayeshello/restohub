"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, ReactNode } from "react";
import { LayoutDashboard, MonitorSmartphone, ReceiptText, ChefHat, BookOpen, LayoutGrid, Users, Boxes, UserCog, CreditCard, BarChart3, Bell, Settings, Menu, X, Search, Moon, Sun, LogOut, UtensilsCrossed } from "lucide-react";
import { useApp, ROLE_ACCESS } from "@/lib/client";
import { Loading } from "./ui";

export const NAV = [
  { key: "dashboard", label: "Dashboard", href: "/", icon: LayoutDashboard },
  { key: "pos", label: "Point of Sale", href: "/pos", icon: MonitorSmartphone },
  { key: "orders", label: "Orders", href: "/orders", icon: ReceiptText },
  { key: "kitchen", label: "Kitchen Display", href: "/kitchen", icon: ChefHat },
  { key: "menu", label: "Menu", href: "/menu", icon: BookOpen },
  { key: "tables", label: "Tables & Floor", href: "/tables", icon: LayoutGrid },
  { key: "customers", label: "Customers", href: "/customers", icon: Users },
  { key: "inventory", label: "Inventory", href: "/inventory", icon: Boxes },
  { key: "staff", label: "Staff", href: "/staff", icon: UserCog },
  { key: "payments", label: "Payments", href: "/payments", icon: CreditCard },
  { key: "reports", label: "Reports", href: "/reports", icon: BarChart3 },
  { key: "notifications", label: "Notifications", href: "/notifications", icon: Bell },
  { key: "settings", label: "Settings", href: "/settings", icon: Settings },
];

export default function Shell({ children }: { children: ReactNode }) {
  const { data, loading, error, refresh, dark, setDark } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  if (loading && !data) return <div className="min-h-screen bg-[#faf3e7] dark:bg-[#17100a]"><Loading /></div>;
  if (error && !data) return (
    <div className="flex min-h-screen items-center justify-center bg-[#faf3e7] dark:bg-[#17100a] p-6">
      <div className="text-center"><p className="font-bold text-lg">Could not load RestoHub</p><p className="text-sm opacity-70 mt-1">{error}</p>
      <button onClick={refresh} className="mt-4 rounded-xl bg-amber-600 text-white px-4 py-2 text-sm font-semibold">Retry</button></div>
    </div>
  );
  const user = data?.user;
  const allowed = ROLE_ACCESS[user?.role || ""] || [];
  const nav = NAV.filter(n => allowed.includes(n.key));
  const unread = (data?.notifications || []).filter((n: { isRead: boolean }) => !n.isRead).length;
  const currentKey = NAV.find(n => n.href === pathname)?.key;
  const denied = currentKey && !allowed.includes(currentKey);
  const searchResults = q.trim() ? [
    ...nav.filter(n => n.label.toLowerCase().includes(q.toLowerCase())).map(n => ({ label: n.label, href: n.href, kind: "Screen" })),
    ...(data?.orders || []).filter((o: { number: string }) => o.number.toLowerCase().includes(q.toLowerCase())).slice(0, 4).map((o: { number: string }) => ({ label: o.number, href: "/orders", kind: "Order" })),
    ...(data?.menuItems || []).filter((m: { name: string }) => m.name.toLowerCase().includes(q.toLowerCase())).slice(0, 4).map((m: { name: string }) => ({ label: m.name, href: "/menu", kind: "Menu item" })),
  ] : [];
  const logout = async () => { await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "logout" }) }); router.replace("/login"); };
  const sidebar = (
    <div className="flex h-full flex-col bg-[#221610] text-amber-50">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-600"><UtensilsCrossed size={20} /></div>
        <div><p className="font-bold leading-tight">RestoHub</p><p className="text-[11px] text-amber-200/60">Restaurant OS · Demo data</p></div>
        <button className="ml-auto lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X size={20} /></button>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4 space-y-1">
        {nav.map(n => {
          const active = pathname === n.href;
          return (
            <Link key={n.key} href={n.href} onClick={() => setOpen(false)}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition hover:translate-x-0.5 ${active ? "bg-amber-600 text-white shadow" : "text-amber-100/80 hover:bg-white/10"}`}>
              <n.icon size={18} />{n.label}
              {n.key === "notifications" && unread > 0 && <span className="ml-auto rounded-full bg-red-500 px-2 py-0.5 text-[11px] font-bold text-white">{unread}</span>}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-white/10 p-4">
        <p className="text-sm font-semibold truncate">{user?.name}</p>
        <p className="text-[11px] uppercase tracking-wide text-amber-200/60">{user?.role}</p>
        <button onClick={logout} className="mt-3 flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm hover:bg-white/15 w-full"><LogOut size={16} /> Logout</button>
      </div>
    </div>
  );
  return (
    <div className="min-h-screen bg-[#faf3e7] text-stone-900 dark:bg-[#17100a] dark:text-amber-50">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">{sidebar}</aside>
      {open && <div className="fixed inset-0 z-50 lg:hidden"><div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} /><div className="absolute inset-y-0 left-0 w-72">{sidebar}</div></div>}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-amber-900/10 dark:border-white/10 bg-[#faf3e7]/90 dark:bg-[#17100a]/90 backdrop-blur px-4 py-3 sm:px-6">
          <button className="lg:hidden rounded-xl border border-amber-900/15 dark:border-white/15 p-2" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={18} /></button>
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
          <span className="hidden sm:inline rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-200 px-3 py-1 text-[11px] font-bold">DEMO DATA</span>
          <button onClick={() => setDark(!dark)} className="rounded-full border border-amber-900/15 dark:border-white/15 p-2" aria-label="Toggle theme">{dark ? <Sun size={17} /> : <Moon size={17} />}</button>
          <Link href="/notifications" className="relative rounded-full border border-amber-900/15 dark:border-white/15 p-2" aria-label="Notifications">
            <Bell size={17} />{unread > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{unread}</span>}
          </Link>
        </header>
        <main>
          {denied ? (
            <div className="mx-auto max-w-lg p-10 text-center">
              <p className="text-xl font-bold">Access denied</p>
              <p className="mt-2 text-sm opacity-70">Your role ({user?.role}) cannot open this screen. Use the sidebar to go to your screens.</p>
            </div>
          ) : children}
        </main>
      </div>
    </div>
  );
}
