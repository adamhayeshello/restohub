"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { useApp } from "@/lib/client";
import { Modal, Pill, input, label, btnPrimary, btnGhost } from "./ui";
import { fmtPKR } from "@/lib/utils";
import { Printer } from "lucide-react";

export function PaymentModal({ order, onClose, refund = false }: { order: any; onClose: () => void; refund?: boolean }) {
  const { data, act, toast } = useApp();
  const balance = Math.max(0, order.total - order.paidAmount);
  const [amount, setAmount] = useState(refund ? order.paidAmount : balance);
  const [method, setMethod] = useState("CASH");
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
            <option value="CASH">Cash</option><option value="CARD">Card</option><option value="BANK">Bank Transfer</option><option value="OTHER">Other</option>
          </select></div>
        <div><label className={label}>Reference (optional)</label><input value={reference} onChange={e => setReference(e.target.value)} className={input} placeholder="e.g. card last 4 digits" /></div>
        {refund && <div><label className={label}>Refund reason *</label><input value={reason} onChange={e => setReason(e.target.value)} className={input} placeholder="Why is this being refunded?" /></div>}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button className={btnGhost} onClick={onClose}>Cancel</button>
        <button disabled={busy || amount <= 0} className={btnPrimary} onClick={async () => {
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
        <p className="text-center text-xs text-stone-500">{order.channel === "DINE_IN" ? `Dine-in · Table ${order.table?.name || "—"}` : "Takeaway"}{order.customer ? ` · ${order.customer.name}` : ""}</p>
        <div className="my-3 border-t border-dashed" />
        {order.items.map((it: any) => (
          <div key={it.id} className="flex justify-between py-1 text-sm"><span>{it.quantity} × {it.nameSnapshot}{it.note ? <span className="block text-xs text-stone-500">{it.note}</span> : null}</span><span>{fmtPKR(it.priceSnapshot * it.quantity)}</span></div>
        ))}
        <div className="my-3 border-t border-dashed" />
        <div className="space-y-1 text-sm">
          <div className="flex justify-between"><span>Subtotal</span><span>{fmtPKR(order.subtotal)}</span></div>
          {order.discountAmount > 0 && <div className="flex justify-between"><span>Discount</span><span>−{fmtPKR(order.discountAmount)}</span></div>}
          {order.taxAmount > 0 && <div className="flex justify-between"><span>Tax ({order.taxRate}%)</span><span>{fmtPKR(order.taxAmount)}</span></div>}
          {order.serviceCharge > 0 && <div className="flex justify-between"><span>Service charge</span><span>{fmtPKR(order.serviceCharge)}</span></div>}
          <div className="flex justify-between text-base font-extrabold"><span>Total</span><span>{fmtPKR(order.total)}</span></div>
          <div className="flex justify-between"><span>Paid</span><span>{fmtPKR(order.paidAmount)}</span></div>
          <div className="flex justify-between font-bold"><span>Balance</span><span className={balance > 0 ? "text-red-600" : "text-emerald-600"}>{fmtPKR(balance)}</span></div>
        </div>
        <div className="my-3 border-t border-dashed" />
        <p className="text-center text-xs text-stone-500">{setting?.receiptFooter || "Thank you!"}</p>
        <p className="text-center text-[10px] text-stone-400">Powered by RestoHub</p>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button className={btnGhost} onClick={onClose}>Close</button>
        <button className={btnPrimary} onClick={() => window.print()}><span className="inline-flex items-center gap-2"><Printer size={15} /> Print Receipt</span></button>
      </div>
    </Modal>
  );
}

export function OrderDetail({ order, onClose }: { order: any; onClose: () => void }) {
  const { data, act, toast } = useApp();
  const [pay, setPay] = useState(false);
  const [refund, setRefund] = useState(false);
  const [receipt, setReceipt] = useState(false);
  const fresh = (data?.orders || []).find((o: any) => o.id === order.id) || order;
  const nextLabel: Record<string, string> = { CONFIRMED: "Start Preparing", PREPARING: "Mark Ready", READY: "Mark Served", SERVED: "Complete Order" };
  return (
    <Modal title={fresh.number} onClose={onClose} wide>
      <div className="mb-3 flex flex-wrap gap-2"><Pill value={fresh.status} /><Pill value={fresh.paymentStatus} />
        <span className="text-sm opacity-70">{fresh.channel === "DINE_IN" ? `Table ${fresh.table?.name || "—"}` : "Takeaway"}{fresh.customer ? ` · ${fresh.customer.name}` : ""} · {new Date(fresh.createdAt).toLocaleString("en-GB")}</span></div>
      <div className="space-y-2">
        {fresh.items.map((it: any) => (
          <div key={it.id} className="flex items-center justify-between rounded-xl bg-amber-50 dark:bg-white/5 px-4 py-2.5 text-sm">
            <span>{it.quantity} × {it.nameSnapshot} <span className="opacity-50">· {it.station}</span>{it.note && <span className="block text-xs opacity-60">{it.note}</span>}</span>
            <span className="flex items-center gap-2"><Pill value={it.status === "QUEUED" ? "CONFIRMED" : it.status} /><b>{fmtPKR(it.priceSnapshot * it.quantity)}</b></span>
          </div>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {[["Subtotal", fresh.subtotal], ["Discount", -fresh.discountAmount], ["Tax", fresh.taxAmount], ["Total", fresh.total], ["Paid", fresh.paidAmount], ["Balance", Math.max(0, fresh.total - fresh.paidAmount)]].map(([k, v]: any) => (
          <div key={k} className="rounded-xl bg-amber-50 dark:bg-white/5 p-3"><p className="text-xs opacity-60">{k}</p><b>{fmtPKR(v)}</b></div>
        ))}
      </div>
      {fresh.payments?.length > 0 && <div className="mt-3 text-sm">{fresh.payments.map((p: any) => (
        <p key={p.id} className="py-1 opacity-80">{p.isRefund ? "Refund" : "Payment"} · {p.method} · {fmtPKR(p.amount)} · {new Date(p.createdAt).toLocaleString("en-GB")}{p.reason ? ` · ${p.reason}` : ""}</p>))}</div>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button className={btnGhost} onClick={() => setReceipt(true)}>Receipt</button>
        {fresh.paidAmount > 0 && (data?.user?.isSuperAdmin || (data?.user?.permissions?.actions || []).includes("refund")) && <button className={btnGhost} onClick={() => setRefund(true)}>Refund</button>}
        {fresh.paymentStatus !== "PAID" && fresh.status !== "CANCELLED" && <button className={btnPrimary} onClick={() => setPay(true)}>Record Payment</button>}
        {nextLabel[fresh.status] && <button className={btnPrimary} onClick={async () => { const flow: Record<string,string> = { CONFIRMED: "PREPARING", PREPARING: "READY", READY: "SERVED", SERVED: "COMPLETED" }; try { await act("advanceOrder", { orderId: fresh.id }, { optimistic: (d: any) => ({ ...d, orders: (d.orders || []).map((x: any) => x.id === fresh.id ? { ...x, status: flow[x.status] || x.status } : x) }) }); toast("Order " + fresh.number + " advanced"); } catch {} }}>{nextLabel[fresh.status]}</button>}
      </div>
      {pay && <PaymentModal order={fresh} onClose={() => setPay(false)} />}
      {refund && <PaymentModal order={fresh} refund onClose={() => setRefund(false)} />}
      {receipt && <ReceiptModal order={fresh} setting={data?.setting} onClose={() => setReceipt(false)} />}
    </Modal>
  );
}
