"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { useApp } from "@/lib/client";
import { Modal, Pill, input, label, btnPrimary, btnGhost } from "./ui";
import { fmtPKR } from "@/lib/utils";
import { Printer, ChefHat } from "lucide-react";
import { PAYMENT_METHODS, paymentLabel } from "@/lib/features";

const NEXT: Record<string, { status: string; label: string }> = {
  ASSIGNED: { status: "OUT_FOR_DELIVERY", label: "Out for Delivery →" },
  OUT_FOR_DELIVERY: { status: "DELIVERED", label: "Mark Delivered ✓" },
};

export function DeliveryControls({ order }: { order: any }) {
  const { data, act, toast } = useApp();
  const [busy, setBusy] = useState(false);
  if (order.channel !== "DELIVERY") return null;
  const riders = data?.riders || [];
  const status = order.deliveryStatus || "PENDING";
  const next = NEXT[status];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select value={order.riderId || ""} disabled={busy || status === "DELIVERED"} aria-label="Assign rider"
        className={`${input} max-w-[190px]`}
        onChange={async e => {
          setBusy(true);
          try {
            const r = await act("assignRider", { orderId: order.id, riderId: e.target.value || null });
            toast(r.riderName ? `Rider ${r.riderName} assigned` : "Rider unassigned");
          } catch { /* toast */ } finally { setBusy(false); }
        }}>
        <option value="">Assign rider…</option>
        {riders.map((r: any) => <option key={r.id} value={r.id}>{r.name} · {r.role}</option>)}
      </select>
      {riders.length === 0 && <span className="text-xs opacity-60">Add staff first (Staff page) to assign riders.</span>}
      {next && (
        <button disabled={busy} className="rounded-xl bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
          onClick={async () => {
            setBusy(true);
            try { await act("setDeliveryStatus", { orderId: order.id, status: next.status }); toast("Delivery: " + next.status.replace(/_/g, " ")); }
            catch { /* toast */ } finally { setBusy(false); }
          }}>{next.label}</button>
      )}
    </div>
  );
}


export function PaymentModal({ order, onClose, refund = false }: { order: any; onClose: () => void; refund?: boolean }) {
  const { data, act, toast } = useApp();
  const balance = Math.max(0, order.total - order.paidAmount);
  const [amount, setAmount] = useState(refund ? order.paidAmount : balance);
  const [method, setMethod] = useState(order.paymentMethod || "CASH");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`${refund ? "Record Refund" : "Record Payment"} — ${order.number}`} onClose={onClose}>
      <div className="mb-4 grid grid-cols-3 gap-2 text-center text-sm">
        <div className="rounded-xl bg-amber-50 dark:bg-white/5 p-3"><p className="text-xs opacity-60">Total</p><b>{fmtPKR(order.total)}</b></div>
        <div className="rounded-xl bg-amber-50 dark:bg-white/5 p-3"><p className="text-xs opacity-60">Paid</p><b>{fmtPKR(order.paidAmount)}</b></div>
        <div className="rounded-xl bg-amber-50 dark:bg-white/5 p-3"><p className="text-xs opacity-60">Balance</p><b className={balance > 0 ? "text-red-600" : "text-emerald-600"}>{fmtPKR(balance)}</b></div>
      </div>
      <div className="space-y-3">
        <div><label className={label}>Amount ({data?.setting?.currency || "PKR"})</label><input type="number" min={1} value={amount} onChange={e => setAmount(Number(e.target.value))} className={input} /></div>
        <div><label className={label}>Method</label>
          <select value={method} onChange={e => setMethod(e.target.value)} className={input}>
            {PAYMENT_METHODS.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
            <option value="OTHER">Other</option>
          </select></div>
        <div><label className={label}>Reference / Transaction ID{["BANK", "EASYPAISA", "JAZZCASH"].includes(method) && !refund ? " *" : " (optional)"}</label>
          <input value={reference} onChange={e => setReference(e.target.value)} className={input}
            placeholder={method === "CARD" ? "e.g. card last 4 digits" : "Transaction ID from customer"} /></div>
        {!refund && order.paymentMethod && order.paymentMethod !== "CASH" && (
          <p className="rounded-xl bg-amber-50 dark:bg-white/5 px-3 py-2 text-xs">
            Customer chose <b>{paymentLabel(order.paymentMethod)}</b>{order.paymentReference ? <> · ref <b>{order.paymentReference}</b></> : ""} — verify the transfer, then mark paid. Manual verification, no gateway.
          </p>
        )}
        {refund && <div><label className={label}>Refund reason *</label><input value={reason} onChange={e => setReason(e.target.value)} className={input} placeholder="Why is this being refunded?" /></div>}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button className={btnGhost} onClick={onClose}>Cancel</button>
        <button disabled={busy || amount <= 0 || (!refund && ["BANK", "EASYPAISA", "JAZZCASH"].includes(method) && !reference.trim())} className={btnPrimary} onClick={async () => {
          setBusy(true);
          try { const r = await act("recordPayment", { orderId: order.id, method, amount, reference, isRefund: refund, reason }); toast(`${refund ? "Refund" : "Payment"} recorded — status ${r.paymentStatus}`); onClose(); }
          catch { /* toast shown */ } finally { setBusy(false); }
        }}>{busy ? "Saving…" : refund ? "Record Refund" : "Record Payment"}</button>
      </div>
    </Modal>
  );
}

export function ReceiptModal({ order, setting, onClose }: { order: any; setting: any; onClose: () => void }) {
  const balance = Math.max(0, order.total - order.paidAmount);
  return (
    <Modal title={"Receipt — " + order.number} onClose={onClose}>
      <div id="receipt" className="rounded-2xl border border-dashed border-amber-900/25 bg-white p-5 text-stone-900">
        <p className="text-center text-lg font-extrabold">{setting?.restaurantName || "RestoHub"}</p>
        <p className="text-center text-xs text-stone-500">{order.number} · {new Date(order.createdAt).toLocaleString("en-GB")}</p>
        <p className="text-center text-xs text-stone-500">{order.channel === "DINE_IN" ? `Dine-in · Table ${order.table?.name || "—"}` : order.channel === "DELIVERY" ? "Delivery" : "Takeaway"}{order.customer ? ` · ${order.customer.name}` : ""}</p>
        {order.channel === "DELIVERY" && order.deliveryAddress && <p className="text-center text-xs text-stone-500">{order.deliveryAddress}{order.riderName ? ` · Rider: ${order.riderName}` : ""}</p>}
        <div className="my-3 border-t border-dashed" />
        {order.items.map((it: any) => (
          <div key={it.id} className="flex justify-between py-1 text-sm"><span>{it.quantity} × {it.nameSnapshot}{it.note ? <span className="block text-xs text-stone-500">{it.note}</span> : null}</span><span>{fmtPKR(it.priceSnapshot * it.quantity)}</span></div>
        ))}
        <div className="my-3 border-t border-dashed" />
        <div className="space-y-1 text-sm">
          <div className="flex justify-between"><span>Subtotal</span><span>{fmtPKR(order.subtotal)}</span></div>
          {order.discountAmount > 0 && <div className="flex justify-between"><span>Discount{order.promoCode ? ` (${order.promoCode})` : ""}</span><span>−{fmtPKR(order.discountAmount)}</span></div>}
          {order.loyaltyDiscount > 0 && <div className="flex justify-between text-xs text-stone-500"><span>of which loyalty ({order.loyaltyPointsRedeemed} pts)</span><span>−{fmtPKR(order.loyaltyDiscount)}</span></div>}
          {order.taxAmount > 0 && <div className="flex justify-between"><span>Tax ({order.taxRate}%)</span><span>{fmtPKR(order.taxAmount)}</span></div>}
          {order.serviceCharge > 0 && <div className="flex justify-between"><span>Service charge</span><span>{fmtPKR(order.serviceCharge)}</span></div>}
          {order.deliveryCharge > 0 && <div className="flex justify-between"><span>Delivery charge</span><span>{fmtPKR(order.deliveryCharge)}</span></div>}
          <div className="flex justify-between text-base font-extrabold"><span>Total</span><span>{fmtPKR(order.total)}</span></div>
          <div className="flex justify-between"><span>Paid{order.paymentMethod ? ` (${paymentLabel(order.paymentMethod)})` : ""}</span><span>{fmtPKR(order.paidAmount)}</span></div>
          {order.loyaltyPointsEarned > 0 && <div className="flex justify-between text-xs text-stone-500"><span>Loyalty points earned</span><span>+{order.loyaltyPointsEarned} pts</span></div>}
          <div className="flex justify-between font-bold"><span>Balance</span><span className={balance > 0 ? "text-red-600" : "text-emerald-600"}>{fmtPKR(balance)}</span></div>
        </div>
        <div className="my-3 border-t border-dashed" />
        <p className="text-center text-xs text-stone-500">{setting?.receiptFooter || "Thank you!"}</p>
        <p className="text-center text-[10px] text-stone-400">Powered by RestoHub</p>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button className={btnGhost} onClick={onClose}>Close</button>
        <button className={btnPrimary} onClick={() => window.print()}><span className="inline-flex items-center gap-2"><Printer size={15} /> Print Receipt (80mm)</span></button>
      </div>
    </Modal>
  );
}

export function KitchenTicketModal({ order, onClose }: { order: any; onClose: () => void }) {
  return (
    <Modal title={"Kitchen Ticket — " + order.number} onClose={onClose}>
      <div id="receipt" className="rounded-2xl border border-dashed border-amber-900/25 bg-white p-5 text-stone-900">
        <p className="text-center text-xl font-extrabold">KITCHEN</p>
        <p className="text-center text-lg font-extrabold">{order.number}</p>
        <p className="text-center text-xs text-stone-500">{new Date(order.createdAt).toLocaleString("en-GB")} · {order.channel === "DINE_IN" ? `Table ${order.table?.name || "—"}` : order.channel === "DELIVERY" ? "DELIVERY" : "Takeaway"}</p>
        <div className="my-3 border-t-2 border-dashed" />
        {order.items.filter((it: any) => it.status !== "CANCELLED").map((it: any) => (
          <div key={it.id} className="py-1.5">
            <p className="text-base font-bold">{it.quantity} × {it.nameSnapshot} <span className="text-xs font-semibold text-stone-500">[{it.station}]</span></p>
            {it.note && <p className="text-sm font-semibold">** {it.note}</p>}
          </div>
        ))}
        {order.note && <><div className="my-3 border-t border-dashed" /><p className="text-sm font-bold">Note: {order.note}</p></>}
        {order.channel === "DELIVERY" && order.deliveryAddress && <p className="mt-2 text-xs text-stone-500">Deliver to: {order.deliveryAddress}</p>}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button className={btnGhost} onClick={onClose}>Close</button>
        <button className={btnPrimary} onClick={() => window.print()}><span className="inline-flex items-center gap-2"><Printer size={15} /> Print Ticket (80mm)</span></button>
      </div>
    </Modal>
  );
}

export function OrderDetail({ order, onClose }: { order: any; onClose: () => void }) {
  const { data, act, toast } = useApp();
  const [pay, setPay] = useState(false);
  const [refund, setRefund] = useState(false);
  const [receipt, setReceipt] = useState(false);
  const [ticket, setTicket] = useState(false);
  const fresh = (data?.orders || []).find((o: any) => o.id === order.id) || order;
  const nextLabel: Record<string, string> = { CONFIRMED: "Start Preparing", PREPARING: "Mark Ready", READY: "Mark Served", SERVED: "Complete Order" };
  return (
    <Modal title={fresh.number} onClose={onClose} wide>
      <div className="mb-3 flex flex-wrap gap-2"><Pill value={fresh.status} /><Pill value={fresh.paymentStatus} />
        <span className="text-sm opacity-70">{fresh.channel === "DINE_IN" ? `Table ${fresh.table?.name || "—"}` : fresh.channel === "DELIVERY" ? "Delivery" : "Takeaway"}{fresh.customer ? ` · ${fresh.customer.name}` : ""} · {new Date(fresh.createdAt).toLocaleString("en-GB")}</span>
        {fresh.channel === "DELIVERY" && <Pill value={fresh.deliveryStatus || "PENDING"} />}</div>
      {fresh.channel === "DELIVERY" && (
        <div className="mb-3 rounded-2xl bg-amber-50 dark:bg-white/5 p-3 text-sm">
          <p><b>Deliver to:</b> {fresh.deliveryAddress || "—"}{fresh.customer?.phone ? ` · ${fresh.customer.phone}` : ""}</p>
          <div className="mt-2"><DeliveryControls order={fresh} /></div>
        </div>
      )}
      {fresh.paymentMethod && fresh.paymentStatus !== "PAID" && fresh.status !== "CANCELLED" && (
        <p className="mb-3 rounded-2xl bg-amber-50 dark:bg-white/5 px-3 py-2 text-sm">
          Payment pending — customer chose <b>{paymentLabel(fresh.paymentMethod)}</b>{fresh.paymentReference ? <> · ref <b>{fresh.paymentReference}</b></> : ""}. Verify manually, then Record Payment.
        </p>
      )}
      <div className="space-y-2">
        {fresh.items.map((it: any) => (
          <div key={it.id} className="flex items-center justify-between rounded-xl bg-amber-50 dark:bg-white/5 px-4 py-2.5 text-sm">
            <span>{it.quantity} × {it.nameSnapshot} <span className="opacity-50">· {it.station}</span>{it.note && <span className="block text-xs opacity-60">{it.note}</span>}</span>
            <span className="flex items-center gap-2"><Pill value={it.status === "QUEUED" ? "CONFIRMED" : it.status} /><b>{fmtPKR(it.priceSnapshot * it.quantity)}</b></span>
          </div>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {[["Subtotal", fresh.subtotal], ["Discount", -fresh.discountAmount], ["Tax", fresh.taxAmount], ...(fresh.deliveryCharge > 0 ? [["Delivery", fresh.deliveryCharge]] : []), ["Total", fresh.total], ["Paid", fresh.paidAmount], ["Balance", Math.max(0, fresh.total - fresh.paidAmount)]].map(([k, v]: any) => (
          <div key={k} className="rounded-xl bg-amber-50 dark:bg-white/5 p-3"><p className="text-xs opacity-60">{k}</p><b>{fmtPKR(v)}</b></div>
        ))}
      </div>
      {fresh.payments?.length > 0 && <div className="mt-3 text-sm">{fresh.payments.map((p: any) => (
        <p key={p.id} className="py-1 opacity-80">{p.isRefund ? "Refund" : "Payment"} · {paymentLabel(p.method)} · {fmtPKR(p.amount)}{p.reference ? ` · ref ${p.reference}` : ""} · {new Date(p.createdAt).toLocaleString("en-GB")}{p.reason ? ` · ${p.reason}` : ""}</p>))}</div>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button className={btnGhost} onClick={() => setReceipt(true)}>Receipt</button>
        <button className={btnGhost} onClick={() => setTicket(true)}><span className="inline-flex items-center gap-1.5"><ChefHat size={15} /> Kitchen Ticket</span></button>
        {fresh.paidAmount > 0 && (data?.user?.isSuperAdmin || (data?.user?.permissions?.actions || []).includes("refund")) && <button className={btnGhost} onClick={() => setRefund(true)}>Refund</button>}
        {fresh.paymentStatus !== "PAID" && fresh.status !== "CANCELLED" && <button className={btnPrimary} onClick={() => setPay(true)}>Record Payment</button>}
        {nextLabel[fresh.status] && <button className={btnPrimary} onClick={async () => { const flow: Record<string,string> = { CONFIRMED: "PREPARING", PREPARING: "READY", READY: "SERVED", SERVED: "COMPLETED" }; try { await act("advanceOrder", { orderId: fresh.id }, { optimistic: (d: any) => ({ ...d, orders: (d.orders || []).map((x: any) => x.id === fresh.id ? { ...x, status: flow[x.status] || x.status } : x) }) }); toast("Order " + fresh.number + " advanced"); } catch {} }}>{nextLabel[fresh.status]}</button>}
      </div>
      {pay && <PaymentModal order={fresh} onClose={() => setPay(false)} />}
      {refund && <PaymentModal order={fresh} refund onClose={() => setRefund(false)} />}
      {receipt && <ReceiptModal order={fresh} setting={data?.setting} onClose={() => setReceipt(false)} />}
      {ticket && <KitchenTicketModal order={fresh} onClose={() => setTicket(false)} />}
    </Modal>
  );
}
