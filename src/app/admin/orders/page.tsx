"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp, inBranch } from "@/lib/client";
import { Page, card, Pill, Pills, Empty, Modal, input, label, btnPrimary, btnGhost } from "@/components/ui";
import { OrderDetail } from "@/components/orderbits";
import { fmtPKR } from "@/lib/utils";
import { useState } from "react";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import AnimatedList, { AnimatedItem } from "@/components/reactbits/AnimatedList";

function Orders() {
  const { data, act, toast, branchId } = useApp();
  const [filter, setFilter] = useState("All");
  const [channel, setChannel] = useState("All");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<any>(null);
  const [cancelling, setCancelling] = useState<any>(null);
  const [reason, setReason] = useState("");
  const mainId = (data?.branches || []).find((b: any) => b.isMain)?.id;
  const orders = (data?.orders || []).filter((o: any) =>
    inBranch(o, branchId, mainId) &&
    (filter === "All" || o.status === filter.toUpperCase()) &&
    (channel === "All" || o.channel === (channel === "Dine-in" ? "DINE_IN" : channel === "Delivery" ? "DELIVERY" : "TAKEAWAY")) &&
    (o.number.toLowerCase().includes(q.toLowerCase()) || (o.customer?.name || "").toLowerCase().includes(q.toLowerCase()) || (o.table?.name || "").toLowerCase().includes(q.toLowerCase())));
  return (
    <Page title="Orders" sub="Live order flow · payment status stays in sync with payments"
      actions={<Link href="/admin/pos" className="rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-bold text-white inline-flex items-center gap-2"><Plus size={16} /> New Order</Link>}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Pills options={["All", "Confirmed", "Preparing", "Ready", "Served", "Completed", "Cancelled"]} value={filter} onChange={setFilter} />
        <Pills options={["All", "Dine-in", "Takeaway", "Delivery"]} value={channel} onChange={setChannel} />
        <div className="relative min-w-[180px] flex-1 max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search order, customer, table…" className={`${input} pl-9`} />
        </div>
      </div>
      {orders.length === 0 ? <Empty title="No orders found" body="Try another filter, or place a new order from POS." /> : (
        <AnimatedList>{orders.map((o: any, i: number) => (
          <AnimatedItem key={o.id} index={i}>
            <div className={`${card} flex flex-wrap items-center gap-3 p-4`}>
              <button onClick={() => setSelected(o)} className="min-w-0 flex-1 text-left">
                <p className="font-bold">{o.number} <span className="ml-1 text-xs font-medium opacity-60">{new Date(o.createdAt).toLocaleString("en-GB")}</span></p>
                <p className="truncate text-sm opacity-70">{o.channel === "DINE_IN" ? `Table ${o.table?.name || "—"}` : o.channel === "DELIVERY" ? `Delivery${o.deliveryAddress ? " · " + o.deliveryAddress : ""}${o.riderName ? " · Rider " + o.riderName : ""}` : "Takeaway"}{o.customer ? ` · ${o.customer.name}` : ""} · {o.items.map((it: any) => `${it.quantity}× ${it.nameSnapshot}`).join(", ")}</p>
              </button>
              <Pill value={o.status} />{o.channel === "DELIVERY" && <Pill value={o.deliveryStatus || "PENDING"} />}<Pill value={o.paymentStatus} />
              <div className="text-right"><b>{fmtPKR(o.total)}</b>{o.total - o.paidAmount > 0 && o.status !== "CANCELLED" && <p className="text-xs text-red-600">Balance {fmtPKR(o.total - o.paidAmount)}</p>}</div>
              {["CONFIRMED", "PREPARING"].includes(o.status) && (
                <button className="rounded-xl border border-red-200 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50" onClick={() => { setCancelling(o); setReason(""); }}>Cancel</button>
              )}
            </div>
          </AnimatedItem>
        ))}</AnimatedList>
      )}
      {selected && <OrderDetail order={selected} onClose={() => setSelected(null)} />}
      {cancelling && (
        <Modal title={"Cancel " + cancelling.number + "?"} onClose={() => setCancelling(null)}>
          <p className="text-sm opacity-80">{cancelling.status === "PREPARING"
            ? "This order is already in preparation. A reason is required and stock will not be restored."
            : "Stock reserved for this order will be restored."}</p>
          <div className="mt-3"><label className={label}>Reason {cancelling.status === "PREPARING" ? "*" : "(optional)"}</label>
            <input value={reason} onChange={e => setReason(e.target.value)} className={input} placeholder="e.g. Customer changed mind" /></div>
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => setCancelling(null)}>Keep Order</button>
            <button className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white" onClick={async () => {
              try { await act("cancelOrder", { orderId: cancelling.id, reason }); toast("Order cancelled"); setCancelling(null); } catch {}
            }}>Cancel Order</button>
          </div>
        </Modal>
      )}
    </Page>
  );
}
export default function OrdersPage() { return <Orders />; }
