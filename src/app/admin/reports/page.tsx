"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp } from "@/lib/client";
import { Page, card, Pills, Empty } from "@/components/ui";
import { fmtPKR, moneySymbol } from "@/lib/utils";
import { useMemo, useState } from "react";
import CountUp from "@/components/reactbits/CountUp";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, PieChart, Pie, Cell } from "recharts";

function Reports() {
  const { data } = useApp();
  const [range, setRange] = useState("Weekly");
  const days = range === "Daily" ? 1 : range === "Weekly" ? 7 : 30;
  const since = useMemo(() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (days - 1)); return d; }, [days]);
  const orders = (data?.orders || []).filter((o: any) => o.status !== "CANCELLED" && new Date(o.createdAt) >= since);
  const aggEarly: any = data?.aggregates?.ranges?.[range];
  const sales = aggEarly ? aggEarly.sales : orders.reduce((s: number, o: any) => s + o.total, 0);
  const collected = aggEarly ? aggEarly.collected : (data?.payments || []).filter((p: any) => new Date(p.createdAt) >= since).reduce((s: number, p: any) => s + (p.isRefund ? -p.amount : p.amount), 0);
  const orderCount = aggEarly ? aggEarly.orderCount : orders.length;
  const prevSince = useMemo(() => { const d = new Date(since); d.setDate(d.getDate() - days); return d; }, [since, days]);
  const prevSales = aggEarly ? aggEarly.prevSales : (data?.orders || []).filter((o: any) => o.status !== "CANCELLED" && new Date(o.createdAt) >= prevSince && new Date(o.createdAt) < since).reduce((s: number, o: any) => s + o.total, 0);
  const salesChange = aggEarly ? aggEarly.salesChange : (prevSales > 0 ? Math.round((sales - prevSales) / prevSales * 100) : null);
  const dailyLocal = range === "Daily"
    ? Array.from({ length: 24 }, (_, h) => ({ label: `${h}:00`, sales: orders.filter((o: any) => new Date(o.createdAt).getHours() === h).reduce((s: number, o: any) => s + o.total, 0) })).filter((x, i, a) => x.sales > 0 || (i > 8 && i < 24))
    : Array.from({ length: days }, (_, i) => {
    const d = new Date(since); d.setDate(d.getDate() + i);
    return { label: days === 1 ? "Today" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
      sales: orders.filter((o: any) => new Date(o.createdAt).toDateString() === d.toDateString()).reduce((s: number, o: any) => s + o.total, 0) };
  });
  const daily: any[] = aggEarly ? aggEarly.daily : dailyLocal;
  const topItemsLocal = useMemo(() => {
    const map: Record<string, { name: string; qty: number; revenue: number }> = {};
    for (const o of orders) for (const it of o.items) { map[it.nameSnapshot] ??= { name: it.nameSnapshot, qty: 0, revenue: 0 }; map[it.nameSnapshot].qty += it.quantity; map[it.nameSnapshot].revenue += it.priceSnapshot * it.quantity; }
    return Object.values(map).sort((a, b) => b.revenue - a.revenue).slice(0, 8);
  }, [orders]);
  const topItems: any[] = aggEarly ? aggEarly.topItems : topItemsLocal;
  const payMixLocal = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of (data?.payments || []).filter((x: any) => new Date(x.createdAt) >= since && !x.isRefund)) map[p.method] = (map[p.method] || 0) + p.amount;
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [data, since]);
  const payMix: any[] = aggEarly ? aggEarly.payMix : payMixLocal;
  const channelsLocal = ["DINE_IN", "TAKEAWAY", "DELIVERY"].map(c => ({ name: c === "DINE_IN" ? "Dine-in" : c === "TAKEAWAY" ? "Takeaway" : "Delivery", value: orders.filter((o: any) => o.channel === c).reduce((s: number, o: any) => s + o.total, 0), count: orders.filter((o: any) => o.channel === c).length }));
  // Server aggregates over ALL orders (bootstrap list is trimmed for speed)
  const agg: any = data?.aggregates?.ranges?.[range];
  const channels: any[] = agg ? agg.channels : channelsLocal;
  const colors = ["#d97706", "#059669", "#2563eb", "#9333ea"];
  return (
    <Page title="Reports" sub="Daily, weekly and monthly sales from real order data"
      actions={<Pills options={["Daily", "Weekly", "Monthly"]} value={range} onChange={setRange} />}>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[["Total Sales", sales, moneySymbol()], ["Collected", collected, moneySymbol()], ["Orders", orderCount, ""], ["Avg Order Value", aggEarly ? aggEarly.avgOrderValue : (orders.length ? Math.round(sales / orders.length) : 0), moneySymbol()],
          ["Expenses (approved)", aggEarly?.expenses ?? 0, moneySymbol()], ["Net Profit (Sales − Expenses)", aggEarly?.netProfit ?? sales, moneySymbol()]].map(([k, v, p]: any) => (
          <div key={k} className={`${card} p-5`}><p className="text-xs font-bold uppercase tracking-wide opacity-60">{k}</p>
            <p className="mt-2 text-3xl font-extrabold"><CountUp to={v} prefix={p} /></p></div>
        ))}
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className={`${card} p-5 xl:col-span-2`}>
          <h2 className="mb-3 font-bold">{range === "Daily" ? "Today — Hourly Sales" : range === "Weekly" ? "Last 7 Days — Daily Sales" : "Last 30 Days — Daily Sales"}{salesChange !== null && <span className={`ml-2 text-sm ${salesChange >= 0 ? "text-emerald-600" : "text-red-600"}`}>{salesChange >= 0 ? "▲" : "▼"} {Math.abs(salesChange)}% vs previous {range === "Daily" ? "day" : range === "Weekly" ? "week" : "month"}</span>}</h2>
          <div className="h-64"><ResponsiveContainer width="100%" height="100%">
            <BarChart data={daily}><XAxis dataKey="label" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v: any) => fmtPKR(Number(v))} /><Bar dataKey="sales" fill="#d97706" radius={[6, 6, 0, 0]} animationDuration={900} /></BarChart>
          </ResponsiveContainer></div>
          <div className="mt-3 grid grid-cols-3 gap-3">
            {channels.map(c => <div key={c.name} className="rounded-2xl bg-amber-50 dark:bg-white/5 p-4"><p className="text-sm opacity-70">{c.name}</p><b className="text-lg">{fmtPKR(c.value)}</b><p className="text-xs opacity-60">{c.count} orders</p></div>)}
          </div>
        </div>
        <div className={`${card} p-5`}>
          <h2 className="mb-3 font-bold">Payment Mix</h2>
          {payMix.length === 0 ? <Empty title="No payments" body="Payments in this range will appear here." /> : (
            <>
              <div className="h-48"><ResponsiveContainer width="100%" height="100%">
                <PieChart><Pie data={payMix} dataKey="value" innerRadius={50} outerRadius={76} paddingAngle={2} animationDuration={900}>
                  {payMix.map((_, i) => <Cell key={i} fill={colors[i % colors.length]} />)}</Pie>
                  <Tooltip formatter={(v: any) => fmtPKR(Number(v))} /></PieChart>
              </ResponsiveContainer></div>
              {payMix.map((p, i) => <div key={p.name} className="flex justify-between py-1 text-sm"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: colors[i % colors.length] }} />{p.name}</span><b>{fmtPKR(p.value)}</b></div>)}
            </>
          )}
        </div>
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <div className={`${card} p-5`}>
          <h2 className="mb-3 font-bold">Expenses by Category</h2>
          {(aggEarly?.expenseByCategory || []).length === 0 ? <p className="text-sm opacity-60">No approved expenses in this range.</p> :
            (aggEarly.expenseByCategory).map((e: any) => (
              <div key={e.name} className="flex justify-between py-1.5 text-sm border-b border-amber-900/5 dark:border-white/5">
                <span>{e.name}</span><b>{fmtPKR(e.value)}</b></div>
            ))}
          <div className="mt-2 flex justify-between text-sm font-bold"><span>Total expenses</span><span>{fmtPKR(aggEarly?.expenses ?? 0)}</span></div>
          <div className="flex justify-between text-sm font-bold"><span>Net profit</span>
            <span className={(aggEarly?.netProfit ?? 0) >= 0 ? "text-emerald-600" : "text-red-600"}>{fmtPKR(aggEarly?.netProfit ?? 0)}</span></div>
        </div>
        <div className={`${card} p-5`}>
          <h2 className="mb-3 font-bold">Waste Cost</h2>
          <p className="text-3xl font-extrabold">{fmtPKR(aggEarly?.wasteCost ?? 0)}</p>
          <p className="mt-1 text-sm opacity-60">Value of stock logged as waste (expiry / spoilage / other) in this range. Log waste from the Inventory page.</p>
        </div>
      </div>
      <div className={`${card} mt-4 p-5`}>
        <h2 className="mb-3 font-bold">Top Items</h2>
        {topItems.length === 0 ? <p className="text-sm opacity-60">No sales in this range.</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b border-amber-900/10 dark:border-white/10 text-left text-xs uppercase tracking-wide opacity-60"><th className="py-2">#</th><th>Item</th><th>Qty Sold</th><th>Revenue</th><th>Recipe Cost</th><th>Profit</th><th>Margin</th></tr></thead>
            <tbody>{topItems.map((t, i) => <tr key={t.name} className="border-b border-amber-900/5 dark:border-white/5"><td className="py-2.5 font-bold text-amber-600">{i + 1}</td><td className="font-semibold">{t.name}</td><td>{t.qty}</td><td><b>{fmtPKR(t.revenue)}</b></td><td>{fmtPKR(t.cost || 0)}</td><td><b className={(t.profit ?? t.revenue) >= 0 ? "text-emerald-600" : "text-red-600"}>{fmtPKR(t.profit ?? t.revenue)}</b></td><td>{t.marginPct ?? 100}%</td></tr>)}</tbody>
          </table></div>
        )}
      </div>
    </Page>
  );
}
export default function ReportsPage() { return <Reports />; }
