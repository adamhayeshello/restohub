"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp, inBranch } from "@/lib/client";
import { Page, card, Pill, Pills, Empty } from "@/components/ui";
import CountUp from "@/components/reactbits/CountUp";
import SpotlightCard from "@/components/reactbits/SpotlightCard";
import AnimatedList, { AnimatedItem } from "@/components/reactbits/AnimatedList";
import TablesSection from "@/components/tables-section";
import { fmtPKR, moneySymbol } from "@/lib/utils";
import { useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, PieChart, Pie, Cell } from "recharts";
import { TrendingUp, ReceiptText, Flame, Armchair, Plus, AlertTriangle } from "lucide-react";

function Dashboard() {
  const { data, branchId } = useApp();
  const mainId = (data?.branches || []).find((b: any) => b.isMain)?.id;
  const [range, setRange] = useState("Today");
  const [filter, setFilter] = useState("All");
  const orders = data?.orders || [];
  const agg: any = data?.aggregates?.dashboard; // server totals over ALL orders
  const today = new Date().toDateString();
  const todayOrders = orders.filter((o: any) => new Date(o.createdAt).toDateString() === today && o.status !== "CANCELLED");
  const salesToday = agg ? agg.salesToday : todayOrders.reduce((s: number, o: any) => s + o.total, 0);
  const active = orders.filter((o: any) => ["CONFIRMED","PREPARING","READY","SERVED"].includes(o.status));
  const branchTables = (data?.tables || []).filter((t: any) => inBranch(t, branchId, mainId));
  const occupied = branchTables.filter((t: any) => t.status === "OCCUPIED").length;
  const chart: any[] = useMemo(() => {
    if (agg) return range === "Today" ? agg.chartToday : agg.chartWeek;
    if (range === "Today") {
      const hours = Array.from({ length: 12 }, (_, i) => ({ label: `${10 + i}:00`, sales: 0 }));
      for (const o of todayOrders) { const h = new Date(o.createdAt).getHours() - 10; if (h >= 0 && h < 12) hours[h].sales += o.total; }
      return hours;
    }
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(); d.setDate(d.getDate() - (6 - i));
      const sales = orders.filter((o: any) => new Date(o.createdAt).toDateString() === d.toDateString() && o.status !== "CANCELLED").reduce((s: number, o: any) => s + o.total, 0);
      return { label: d.toLocaleDateString("en-GB", { weekday: "short" }), sales };
    });
  }, [range, orders, todayOrders, agg]);
  const donut: any[] = useMemo(() => {
    if (agg) return agg.categorySales;
    const map: Record<string, number> = {};
    for (const o of orders.filter((x: any) => x.status !== "CANCELLED"))
      for (const it of o.items) {
        const mi = (data?.menuItems || []).find((m: any) => m.id === it.menuItemId);
        const cat = mi?.category?.name || "Other";
        map[cat] = (map[cat] || 0) + it.priceSnapshot * it.quantity;
      }
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [orders, data, agg]);
  const popular: any[] = useMemo(() => {
    if (agg) return agg.popular;
    const map: Record<string, { name: string; qty: number; revenue: number }> = {};
    for (const o of orders.filter((x: any) => x.status !== "CANCELLED"))
      for (const it of o.items) { map[it.nameSnapshot] ??= { name: it.nameSnapshot, qty: 0, revenue: 0 }; map[it.nameSnapshot].qty += it.quantity; map[it.nameSnapshot].revenue += it.priceSnapshot * it.quantity; }
    return Object.values(map).sort((a, b) => b.qty - a.qty).slice(0, 5);
  }, [orders, agg]);
  const lowStock = (data?.inventory || []).filter((i: any) => i.stockQty <= i.reorderLevel);
  const liveOrders = active.filter((o: any) => inBranch(o, branchId, mainId) && (filter === "All" || o.status === filter.toUpperCase()));
  const kpis = [
    { label: "Today's Sales", value: salesToday, prefix: moneySymbol(), icon: TrendingUp, note: "Live · " + (data?.setting?.currency || "PKR") },
    { label: "Orders Today", value: agg ? agg.ordersToday : todayOrders.length, prefix: "", icon: ReceiptText, note: "Dine-in, takeaway + online" },
    { label: "Active Orders", value: agg ? agg.activeCount : active.length, prefix: "", icon: Flame, note: "In kitchen / serving" },
    { label: "Tables Busy", value: occupied, prefix: "", suffix: ` / ${branchTables.length}`, icon: Armchair, note: "Live floor status" },
  ];
  const colors = ["#d97706", "#059669", "#2563eb", "#9333ea", "#dc2626", "#0891b2"];
  return (
    <Page title={`Welcome back, ${data?.user?.name?.split(" ")[0] || ""}`} sub={`${data?.setting?.restaurantName || "RestoHub"} · ${new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}`}
      actions={<Link href="/admin/pos" className="rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-amber-700 inline-flex items-center gap-2"><Plus size={16} /> New Order</Link>}>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k, i) => (
          <motion.div key={k.label} initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08, duration: 0.4 }}>
            <SpotlightCard className={`${card} p-5 h-full`}>
              <div className="flex items-start justify-between"><p className="text-xs font-bold uppercase tracking-wide text-stone-500 dark:text-amber-200/60">{k.label}</p>
                <span className="rounded-xl bg-amber-100 dark:bg-amber-500/20 p-2 text-amber-700 dark:text-amber-300"><k.icon size={18} /></span></div>
              <p className="mt-2 text-3xl font-extrabold tracking-tight"><CountUp to={k.value} prefix={k.prefix} suffix={k.suffix || ""} /></p>
              <p className="mt-1 text-xs text-stone-500 dark:text-amber-200/60">{k.note}</p>
            </SpotlightCard>
          </motion.div>
        ))}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className={`${card} p-5 xl:col-span-2`}>
          <div className="mb-3 flex items-center justify-between"><h2 className="font-bold">Sales</h2><Pills options={["Today", "Week"]} value={range} onChange={setRange} /></div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart}><XAxis dataKey="label" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: any) => fmtPKR(Number(v))} />
                <Bar dataKey="sales" fill="#d97706" radius={[6, 6, 0, 0]} animationDuration={900} /></BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className={`${card} p-5`}>
          <h2 className="mb-3 font-bold">Sales by Category</h2>
          {donut.length === 0 ? <Empty title="No sales yet" body="Category sales appear here after your first order." /> : (
            <>
              <div className="h-48"><ResponsiveContainer width="100%" height="100%">
                <PieChart><Pie data={donut} dataKey="value" innerRadius={52} outerRadius={78} paddingAngle={2} animationDuration={900}>
                  {donut.map((_, i) => <Cell key={i} fill={colors[i % colors.length]} />)}</Pie>
                  <Tooltip formatter={(v: any) => fmtPKR(Number(v))} /></PieChart>
              </ResponsiveContainer></div>
              <div className="space-y-1">{donut.map((d, i) => <div key={d.name} className="flex justify-between text-sm"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: colors[i % colors.length] }} />{d.name}</span><b>{fmtPKR(d.value)}</b></div>)}</div>
            </>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className={`${card} p-5 xl:col-span-2`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Live Orders</h2>
            <Pills options={["All", "Confirmed", "Preparing", "Ready", "Served"]} value={filter} onChange={setFilter} /></div>
          {liveOrders.length === 0 ? <Empty title="No live orders" body="New POS and online orders will slide in here." /> : (
            <AnimatedList>{liveOrders.map((o: any, i: number) => (
              <AnimatedItem key={o.id} index={i}>
                <Link href="/admin/orders" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-900/10 dark:border-white/10 bg-amber-50/60 dark:bg-white/5 px-4 py-3 hover:bg-amber-50 dark:hover:bg-white/10">
                  <div className="min-w-0 flex-1"><p className="font-bold text-sm">{o.number}</p>
                    <p className="truncate text-xs opacity-60">{o.channel === "DINE_IN" ? `Table ${o.table?.name || "—"}` : o.channel === "DELIVERY" ? "Delivery" : "Takeaway"} · {o.items.map((it: any) => `${it.quantity}× ${it.nameSnapshot}`).join(", ")}</p></div>
                  <Pill value={o.status} /><Pill value={o.paymentStatus} /><b className="text-sm">{fmtPKR(o.total)}</b>
                </Link>
              </AnimatedItem>
            ))}</AnimatedList>
          )}
          <TablesSection />
        </div>
        <div className="space-y-4">
          <div className={`${card} p-5`}>
            <h2 className="mb-3 font-bold">Popular Items</h2>
            {popular.length === 0 ? <p className="text-sm opacity-60">No orders yet.</p> : popular.map((p, i) => (
              <SpotlightCard key={p.name} className="mb-2 rounded-2xl border border-amber-900/10 dark:border-white/10 px-4 py-3">
                <div className="flex justify-between text-sm"><span><b className="text-amber-600">#{i + 1}</b> {p.name}</span><b>{p.qty} sold</b></div>
                <p className="text-xs opacity-60">{fmtPKR(p.revenue)} revenue</p>
              </SpotlightCard>
            ))}
          </div>
          <div className={`${card} p-5`}>
            <h2 className="mb-3 flex items-center gap-2 font-bold"><AlertTriangle size={17} className="text-amber-600" /> Low Stock</h2>
            {(data?.inventory || []).length === 0 ? <p className="text-sm opacity-60">No inventory items yet. Add stock in Inventory.</p> : lowStock.length === 0 ? <p className="text-sm opacity-60">All stock levels are healthy.</p> : lowStock.map((i: any) => (
              <div key={i.id} className="flex justify-between py-1.5 text-sm"><span>{i.name}</span><b className="text-red-600">{i.stockQty} {i.unit}</b></div>
            ))}
            <Link href="/admin/inventory" className="mt-2 inline-block text-sm font-semibold text-amber-700 dark:text-amber-300">Open Inventory →</Link>
          </div>
          <div className={`${card} p-5`}>
            <h2 className="mb-3 font-bold">Recent Activity</h2>
            {(data?.activity || []).length === 0 ? <p className="text-sm opacity-60">No activity yet. Orders and actions will appear here.</p> : (data?.activity || []).slice(0, 6).map((a: any) => (
              <div key={a.id} className="border-b border-amber-900/5 dark:border-white/5 py-2 text-sm last:border-0">
                <p>{a.detail}</p><p className="text-xs opacity-50">{a.actorName || "System"} · {new Date(a.createdAt).toLocaleString("en-GB")}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Page>
  );
}
export default function Home() { return <Dashboard />; }
