"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import Link from "next/link";

import { useApp } from "@/lib/client";
import { Page, card, Empty, btnGhost, btnPrimary, Modal, Pill } from "@/components/ui";
import AnimatedList, { AnimatedItem } from "@/components/reactbits/AnimatedList";
import { Bell, ReceiptText, Boxes, CreditCard, Armchair, ChevronRight } from "lucide-react";
const icons: Record<string, any> = { ORDER: ReceiptText, STOCK: Boxes, PAYMENT: CreditCard, TABLE: Armchair };
const typeLabel: Record<string, string> = { ORDER: "Order", STOCK: "Low stock", PAYMENT: "Payment", TABLE: "Table" };
import { fmtPKR as rs } from "@/lib/utils";

function related(data: any, n: any) {
  const text = `${n.title} ${n.body}`;
  const orderNumber = text.match(/[A-Z]{1,6}-(?:\d{8}-\d{4}|\d{4,})/)?.[0];
  const order = orderNumber ? (data?.orders || []).find((o: any) => o.number === orderNumber) : null;
  let item = null;
  if (n.type === "STOCK") {
    const name = n.title.replace(/^Low stock:\s*/i, "").trim();
    item = (data?.inventory || []).find((i: any) => i.name.toLowerCase() === name.toLowerCase()) || null;
  }
  return { order, item };
}

function Detail({ label, value }: { label: string; value: any }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="flex items-start justify-between gap-4 border-b border-amber-900/10 dark:border-white/10 py-2 last:border-0">
      <span className="text-xs font-semibold uppercase tracking-wide opacity-50">{label}</span>
      <span className="text-right text-sm font-semibold">{value}</span>
    </div>
  );
}

function Notifications() {
  const { data, act, toast } = useApp();
  const [selected, setSelected] = useState<any>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const list = data?.notifications || [];
  const unread = list.filter((n: any) => !n.isRead).length;

  async function open(n: any) {
    setSelected(n);
    if (!n.isRead) {
      try { await act("markNotificationRead", { id: n.id }, { optimistic: (d: any) => ({ ...d, notifications: (d.notifications || []).map((x: any) => x.id === n.id ? { ...x, isRead: true } : x) }) }); } catch { toast("Could not mark as read", false); }
    }
  }
  async function markAll() {
    setMarkingAll(true);
    try { await act("markNotificationsRead", {}, { optimistic: (d: any) => ({ ...d, notifications: (d.notifications || []).map((x: any) => ({ ...x, isRead: true })) }) }); toast("All notifications marked read"); }
    catch { toast("Could not mark all read", false); }
    finally { setMarkingAll(false); }
  }

  const rel = selected ? related(data, selected) : { order: null, item: null };
  const SelectedIcon = selected ? (icons[selected.type] || Bell) : Bell;

  return (
    <Page title="Notifications" sub={`${unread} unread · new orders, ready orders, payments, low stock`}
      actions={unread > 0 ? <button className={btnGhost} disabled={markingAll} onClick={markAll}>{markingAll ? "Marking…" : "Mark all read"}</button> : undefined}>
      {list.length === 0 ? <Empty title="No notifications" body="Events like new orders and low stock will appear here." /> : (
        <AnimatedList>{list.map((n: any, i: number) => { const Icon = icons[n.type] || Bell; return (
          <AnimatedItem key={n.id} index={i}>
            <button type="button" onClick={() => open(n)} aria-label={`Open notification: ${n.title}`}
              className={`${card} flex w-full cursor-pointer gap-3 p-4 text-left transition hover:ring-2 hover:ring-amber-400 active:scale-[.995] ${!n.isRead ? "ring-1 ring-amber-400" : "opacity-75"}`}>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300"><Icon size={18} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold">{n.title}</span>
                <span className="block truncate text-sm opacity-70">{n.body}</span>
                <span className="mt-0.5 block text-xs opacity-50">{new Date(n.createdAt).toLocaleString("en-GB")} · Tap to view details</span>
              </span>
              {!n.isRead && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />}
              <ChevronRight size={16} className="shrink-0 self-center opacity-40" />
            </button>
          </AnimatedItem>); })}</AnimatedList>
      )}

      {selected && (
        <Modal title="Notification details" onClose={() => setSelected(null)}>
          <div className="flex gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300"><SelectedIcon size={20} /></span>
            <div className="min-w-0">
              <p className="font-bold leading-snug">{selected.title}</p>
              <p className="mt-1 text-sm opacity-75">{selected.body}</p>
            </div>
          </div>
          <div className="mt-4">
            <Detail label="Type" value={typeLabel[selected.type] || selected.type} />
            <Detail label="Date & time" value={new Date(selected.createdAt).toLocaleString("en-GB")} />
            {rel.order && <>
              <Detail label="Order" value={rel.order.number} />
              <Detail label="Customer" value={rel.order.customer?.name || rel.order.customerName} />
              <Detail label="Table" value={rel.order.table?.name ? `${rel.order.table.name}${rel.order.table.zone ? " · " + rel.order.table.zone : ""}` : (rel.order.channel === "DINE_IN" ? "Dine-in" : rel.order.channel)} />
              <Detail label="Items" value={(rel.order.items || []).map((it: any) => `${it.quantity}× ${it.nameSnapshot || it.name}`).join(", ")} />
              <Detail label="Total" value={rs(rel.order.total)} />
              <Detail label="Order status" value={<Pill value={rel.order.status} />} />
              <Detail label="Payment" value={<Pill value={rel.order.paymentStatus} />} />
            </>}
            {rel.item && <>
              <Detail label="Item" value={rel.item.name} />
              <Detail label="Current stock" value={`${rel.item.stockQty} ${rel.item.unit}`} />
              <Detail label="Reorder level" value={`${rel.item.reorderLevel} ${rel.item.unit}`} />
              <Detail label="Cost / unit" value={rs(rel.item.costPerUnit)} />
            </>}
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            {rel.order && <Link href="/admin/orders" className={btnPrimary} onClick={() => setSelected(null)}>Open order</Link>}
            {selected.type === "STOCK" && <Link href="/admin/inventory" className={btnPrimary} onClick={() => setSelected(null)}>Open inventory</Link>}
            {selected.type === "PAYMENT" && !rel.order && <Link href="/admin/payments" className={btnPrimary} onClick={() => setSelected(null)}>Open payments</Link>}
            {selected.type === "TABLE" && !rel.order && <Link href="/admin#tables" className={btnPrimary} onClick={() => setSelected(null)}>Open tables</Link>}
            <button className={btnGhost} onClick={() => setSelected(null)}>Close</button>
          </div>
        </Modal>
      )}
    </Page>
  );
}
export default function NotificationsPage() { return <Notifications />; }
