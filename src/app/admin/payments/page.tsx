"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp } from "@/lib/client";
import { Page, card, Pill, Pills, Empty, btnPrimary, btnGhost } from "@/components/ui";
import { OrderDetail } from "@/components/orderbits";
import { fmtPKR, moneySymbol } from "@/lib/utils";
import { paymentLabel } from "@/lib/features";
import { useState } from "react";
import CountUp from "@/components/reactbits/CountUp";

function Payments() {
  const { data, act, toast } = useApp();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [method, setMethod] = useState("All");
  const [selected, setSelected] = useState<any>(null);
  const methodKey: Record<string, string> = { Cash: "CASH", Card: "CARD", Bank: "BANK", Easypaisa: "EASYPAISA", JazzCash: "JAZZCASH", Other: "OTHER" };
  const payments = (data?.payments || []).filter((p: any) => method === "All" || p.method === methodKey[method]);
  const today = new Date().toDateString();
  const agg: any = data?.aggregates?.dashboard;
  const collectedToday = agg ? agg.collectedToday : (data?.payments || []).filter((p: any) => new Date(p.createdAt).toDateString() === today).reduce((s: number, p: any) => s + (p.isRefund ? -p.amount : p.amount), 0);
  const outstanding = agg ? agg.outstanding : (data?.orders || []).filter((o: any) => o.status !== "CANCELLED").reduce((s: number, o: any) => s + Math.max(0, o.total - o.paidAmount), 0);
  const unpaid = (data?.orders || []).filter((o: any) => o.status !== "CANCELLED" && o.paymentStatus !== "PAID");
  // Manual verification queue: online non-cash payments waiting for staff
  // to confirm the transfer actually arrived (verify records the payment,
  // reject leaves the balance due). Cancelled orders can only be rejected.
  const pendingVerification = (data?.orders || []).filter((o: any) => o.paymentVerification === "PENDING");
  const verify = async (o: any) => {
    setBusyId(o.id);
    try { await act("verifyPayment", { orderId: o.id }); toast(`Payment verified for ${o.number}`); }
    catch { /* act() already toasted the error */ } finally { setBusyId(null); }
  };
  const reject = async (o: any) => {
    const reason = window.prompt(`Reject the claimed ${paymentLabel(o.paymentMethod)} payment for ${o.number}? The balance stays due. Reason (optional):`, "");
    if (reason === null) return;
    setBusyId(o.id);
    try { await act("rejectPayment", { orderId: o.id, reason: reason || undefined }); toast(`Payment rejected for ${o.number}`); }
    catch { /* act() already toasted the error */ } finally { setBusyId(null); }
  };
  return (
    <Page title="Payments" sub="Manual payment recording · partial payments stay in sync · refunds need Owner/Manager">
      <div className="grid gap-4 sm:grid-cols-3">
        {[["Collected Today", collectedToday], ["Outstanding Balance", outstanding], ["Unpaid / Partial Orders", agg ? agg.unpaidCount : unpaid.length]].map(([k, v]: any) => (
          <div key={k} className={`${card} p-5`}><p className="text-xs font-bold uppercase tracking-wide opacity-60">{k}</p>
            <p className="mt-2 text-3xl font-extrabold">{k.includes("Orders") ? <CountUp to={v} /> : <CountUp to={v} prefix={moneySymbol()} />}</p></div>
        ))}
      </div>
      {pendingVerification.length > 0 && (
        <div className={`${card} mt-4 border-amber-400/60 p-5`}>
          <h2 className="mb-1 font-bold">Payments Awaiting Verification ({pendingVerification.length})</h2>
          <p className="mb-3 text-xs opacity-60">Online orders paid by card / bank / Easypaisa / JazzCash. Verify only after the money actually arrives — verifying records the payment for the full balance.</p>
          <div className="space-y-2">{pendingVerification.map((o: any) => (
            <div key={o.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 dark:bg-white/5 px-4 py-3 text-sm">
              <button onClick={() => setSelected(o)} className="min-w-0 flex-1 text-left">
                <b>{o.number}</b> <Pill value={o.status} />
                <span className="block text-xs opacity-70">
                  {paymentLabel(o.paymentMethod)}{o.paymentReference ? ` · ref ${o.paymentReference}` : " · no reference given"}
                  {o.customer?.name ? ` · ${o.customer.name}` : ""}{o.customer?.phone ? ` · ${o.customer.phone}` : ""}
                </span>
                <span className="block">Total {fmtPKR(o.total)} · Paid {fmtPKR(o.paidAmount)} · <b className="text-red-600">Balance {fmtPKR(Math.max(0, o.total - o.paidAmount))}</b></span>
              </button>
              {o.status !== "CANCELLED" && (
                <button className={btnPrimary} disabled={busyId === o.id} onClick={() => verify(o)}>
                  {busyId === o.id ? "Working…" : "Verify payment"}
                </button>
              )}
              <button className={btnGhost} disabled={busyId === o.id} onClick={() => reject(o)}>Reject</button>
            </div>
          ))}</div>
        </div>
      )}
      {unpaid.length > 0 && (
        <div className={`${card} mt-4 p-5`}>
          <h2 className="mb-3 font-bold">Orders Needing Payment</h2>
          <div className="space-y-2">{unpaid.map((o: any) => (
            <button key={o.id} onClick={() => setSelected(o)} className="flex w-full flex-wrap items-center gap-3 rounded-2xl bg-amber-50 dark:bg-white/5 px-4 py-3 text-left text-sm hover:bg-amber-100/70 dark:hover:bg-white/10">
              <b className="flex-1">{o.number}</b><Pill value={o.status} /><Pill value={o.paymentStatus} />
              {o.paymentVerification === "PENDING" && <span className="rounded-full bg-amber-200 px-2 py-0.5 text-xs font-bold text-amber-900">Verification pending</span>}
              {o.paymentVerification === "REJECTED" && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">Payment rejected{o.paymentVerifiedBy ? ` by ${o.paymentVerifiedBy}` : ""}</span>}
              <span>Total {fmtPKR(o.total)} · Paid {fmtPKR(o.paidAmount)} · <b className="text-red-600">Balance {fmtPKR(o.total - o.paidAmount)}</b></span>
            </button>
          ))}</div>
        </div>
      )}
      <div className="mt-4"><Pills options={["All", "Cash", "Card", "Bank", "Easypaisa", "JazzCash", "Other"]} value={method} onChange={setMethod} /></div>
      <div className={`${card} mt-3 overflow-x-auto`}>
        {payments.length === 0 ? <Empty title="No payments" body="Record a payment from an order to see it here." /> : (
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b border-amber-900/10 dark:border-white/10 text-left text-xs uppercase tracking-wide opacity-60">
              <th className="px-4 py-3">Order</th><th className="px-4 py-3">Method</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">By</th><th className="px-4 py-3">When</th></tr></thead>
            <tbody>{payments.map((p: any) => (
              <tr key={p.id} className="border-b border-amber-900/5 dark:border-white/5">
                <td className="px-4 py-3 font-semibold">{p.order?.number}</td><td className="px-4 py-3">{paymentLabel(p.method)}{p.reference ? <span className="block text-xs opacity-60">ref {p.reference}</span> : null}</td>
                <td className="px-4 py-3">{p.isRefund ? <span className="font-bold text-purple-700">Refund{p.reason ? " · " + p.reason : ""}</span> : "Payment"}</td>
                <td className="px-4 py-3 font-bold">{p.isRefund ? "−" : ""}{fmtPKR(p.amount)}</td>
                <td className="px-4 py-3 opacity-70">{p.createdByName || "—"}</td>
                <td className="px-4 py-3 opacity-70">{new Date(p.createdAt).toLocaleString("en-GB")}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {selected && <OrderDetail order={selected} onClose={() => setSelected(null)} />}
    </Page>
  );
}
export default function PaymentsPage() { return <Payments />; }
