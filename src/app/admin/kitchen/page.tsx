"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp } from "@/lib/client";
import { Page, card, Pill, Pills, Empty, btnPrimary } from "@/components/ui";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ChefHat, Clock, Printer } from "lucide-react";
import { KitchenTicketModal } from "@/components/orderbits";
import { fmtPKR } from "@/lib/utils";

function Kitchen() {
  const { data, act, toast, refresh } = useApp();
  const [station, setStation] = useState("All");
  const [, setTick] = useState(0);
  const [ticket, setTicket] = useState<any>(null);
  useEffect(() => { const t = setInterval(() => { setTick(x => x + 1); refresh(); }, 30000); return () => clearInterval(t); }, [refresh]);
  const tickets = (data?.orders || [])
    .filter((o: any) => ["CONFIRMED", "PREPARING", "READY"].includes(o.status))
    .filter((o: any) => station === "All" || o.items.some((it: any) => it.station === station && it.status !== "READY"))
    .sort((a: any, b: any) => +new Date(a.createdAt) - +new Date(b.createdAt));
  const elapsed = (o: any) => Math.max(0, Math.floor((Date.now() - +new Date(o.createdAt)) / 60000));
  return (
    <Page title="Kitchen Display" sub="Station queues · oldest first · Ready orders stay here until completed">
      <Pills options={["All", "Grill", "Pizza/Oven", "Beverage", "Dessert"]} value={station} onChange={setStation} />
      {tickets.length === 0 ? <div className="mt-4"><Empty title="Kitchen is clear" body="New POS orders will appear here as tickets." /></div> : (
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {tickets.map((o: any, i: number) => {
            const mins = elapsed(o);
            const items = o.items.filter((it: any) => station === "All" || it.station === station);
            return (
              <motion.div key={o.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
                className={`${card} p-5 ${mins >= 20 ? "ring-2 ring-red-400" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-extrabold">{o.number}</p><Pill value={o.status} />
                </div>
                <p className="mt-1 flex items-center gap-2 text-sm opacity-70">
                  <ChefHat size={15} /> {o.channel === "DINE_IN" ? `Table ${o.table?.name || "—"}` : "Takeaway"}
                  <span className={`inline-flex items-center gap-1 font-bold ${mins >= 20 ? "text-red-600" : mins >= 12 ? "text-amber-600" : ""}`}><Clock size={14} /> {mins} min</span>
                </p>
                <button className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-amber-900/15 dark:border-white/15 px-3 py-1.5 text-xs font-bold hover:bg-amber-50 dark:hover:bg-white/10"
                  onClick={() => setTicket(o)}><Printer size={13} /> Kitchen Ticket (80mm)</button>
                <p className="mt-1 text-xs font-semibold">{o.paymentStatus === "PAID" ? <span className="text-emerald-700">Paid</span> : <span className="text-red-600">Payment due {fmtPKR(o.total - o.paidAmount)}</span>}</p>
                <div className="mt-3 space-y-2">
                  {items.map((it: any) => (
                    <div key={it.id} className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 dark:bg-white/5 px-3 py-2.5">
                      <div className="min-w-0"><p className="text-sm font-semibold">{it.quantity} × {it.nameSnapshot}</p>
                        <p className="text-xs opacity-60">{it.station}{it.note ? " · " + it.note : ""}</p></div>
                      {it.status === "READY" ? <Pill value="READY" /> : (
                        <button className="shrink-0 rounded-xl bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-700"
                          onClick={async () => { const next = it.status === "QUEUED" ? "PREPARING" : "READY"; try { await act("advanceItem", { itemId: it.id }, { optimistic: (d: any) => ({ ...d, orders: (d.orders || []).map((x: any) => x.id !== o.id ? x : { ...x, status: next === "PREPARING" && x.status === "CONFIRMED" ? "PREPARING" : x.status, items: x.items.map((y: any) => y.id === it.id ? { ...y, status: next } : y) }) }) }); toast(it.nameSnapshot + (it.status === "QUEUED" ? " started" : " ready")); } catch {} }}>
                          {it.status === "QUEUED" ? "Start" : "Ready ✓"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {station === "All" && (o.status === "READY" ? (
                  <button className="mt-4 w-full rounded-2xl bg-emerald-600 px-4 py-3 font-bold text-white hover:bg-emerald-700" onClick={async () => { try { await act("advanceOrder", { orderId: o.id, complete: true }, { optimistic: (d: any) => ({ ...d, orders: (d.orders || []).map((x: any) => x.id === o.id ? { ...x, status: "COMPLETED" } : x) }) }); toast("Order " + o.number + " completed" + (o.paymentStatus !== "PAID" ? " — payment balance stays due" : "")); } catch {} }}>
                    Serve &amp; Complete Order ✓</button>
                ) : (
                  <button className={`${btnPrimary} mt-4 w-full`} onClick={async () => { const next = o.status === "CONFIRMED" ? "PREPARING" : "READY"; try { await act("advanceOrder", { orderId: o.id }, { optimistic: (d: any) => ({ ...d, orders: (d.orders || []).map((x: any) => x.id === o.id ? { ...x, status: next, items: x.items.map((y: any) => ({ ...y, status: next === "READY" ? "READY" : y.status === "QUEUED" ? "PREPARING" : y.status })) } : x) }) }); toast(o.status === "CONFIRMED" ? "Order started" : "Order ready"); } catch {} }}>
                    {o.status === "CONFIRMED" ? "Start Whole Order" : "Mark Whole Order Ready"}</button>
                ))}
              </motion.div>
            );
          })}
        </div>
      )}
      {ticket && <KitchenTicketModal order={ticket} onClose={() => setTicket(null)} />}
    </Page>
  );
}
export default function KitchenPage() { return <Kitchen />; }
