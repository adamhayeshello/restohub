"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useApp } from "@/lib/client";
import { Page, card, Pill, Empty, Modal, Confirm, input, label, btnPrimary, btnGhost } from "@/components/ui";
import { fmtPKR } from "@/lib/utils";
import { useState } from "react";
import { Plus, Pencil, Trash2, Gift } from "lucide-react";
import Link from "next/link";

function PromoForm({ item, onClose }: { item: any; onClose: () => void }) {
  const { act, toast } = useApp();
  const [f, setF] = useState({
    code: item?.code || "", type: item?.type || "PERCENT", value: item?.value || 10,
    minOrder: item?.minOrder || 0, expiryDate: item?.expiryDate || "",
    usageLimit: item?.usageLimit || 0, isActive: item?.isActive ?? true,
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setF(s => ({ ...s, [k]: v }));
  return (
    <Modal title={item ? "Edit Promo Code" : "New Promo Code"} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className={label}>Code *</label>
          <input value={f.code} onChange={e => set("code", e.target.value.toUpperCase())} className={input} placeholder="e.g. WELCOME10" /></div>
        <div><label className={label}>Discount type</label>
          <select value={f.type} onChange={e => set("type", e.target.value)} className={input}>
            <option value="PERCENT">Percent %</option><option value="FIXED">Fixed amount</option>
          </select></div>
        <div><label className={label}>{f.type === "PERCENT" ? "Percent off" : "Amount off"}</label>
          <input type="number" min={0} value={f.value} onChange={e => set("value", Number(e.target.value))} className={input} /></div>
        <div><label className={label}>Minimum order (0 = none)</label>
          <input type="number" min={0} value={f.minOrder} onChange={e => set("minOrder", Number(e.target.value))} className={input} /></div>
        <div><label className={label}>Expiry date (optional)</label>
          <input type="date" value={f.expiryDate} onChange={e => set("expiryDate", e.target.value)} className={input} /></div>
        <div><label className={label}>Usage limit (0 = unlimited)</label>
          <input type="number" min={0} value={f.usageLimit} onChange={e => set("usageLimit", Number(e.target.value))} className={input} /></div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={f.isActive} onChange={e => set("isActive", e.target.checked)} className="h-4 w-4 accent-amber-600" /> Active
        </label>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button className={btnGhost} onClick={onClose}>Cancel</button>
        <button disabled={busy || f.code.trim().length < 2 || f.value <= 0} className={btnPrimary} onClick={async () => {
          setBusy(true);
          try { await act("savePromo", { id: item?.id, ...f, expiryDate: f.expiryDate || null }); toast("Promo code saved"); onClose(); }
          catch { /* toast */ } finally { setBusy(false); }
        }}>{busy ? "Saving…" : "Save Code"}</button>
      </div>
    </Modal>
  );
}

function Offers() {
  const { data, act, toast } = useApp();
  const [editing, setEditing] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<any>(null);
  const [adjusting, setAdjusting] = useState<any>(null);
  const [adj, setAdj] = useState({ points: 0, reason: "" });
  const promos = data?.promos || [];
  const customers = [...(data?.customers || [])].sort((a: any, b: any) => (b.loyaltyPoints || 0) - (a.loyaltyPoints || 0));
  const entries = data?.loyaltyEntries || [];
  const per100 = data?.setting?.loyaltyPointsPer100 ?? 1;
  const pointValue = data?.setting?.loyaltyPointValue ?? 1;
  const canAdjust = data?.user?.isSuperAdmin || data?.user?.roleKey === "ADMIN";
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Page title="Loyalty & Offers" sub={`Customers earn ${per100} point${per100 === 1 ? "" : "s"} per Rs. 100 paid · 1 point = ${fmtPKR(pointValue)} discount (change in Settings)`}
      actions={<button className={btnPrimary} onClick={() => setAdding(true)}><span className="inline-flex items-center gap-2"><Plus size={16} /> New Promo Code</span></button>}>
      <h2 className="mb-3 font-bold">Promo Codes</h2>
      {promos.length === 0 ? <Empty title="No promo codes" body="Create a code like WELCOME10 — customers apply it on the order page and staff at POS." /> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {promos.map((p: any) => {
            const expired = p.expiryDate && today > p.expiryDate;
            const exhausted = p.usageLimit > 0 && (p.usedCount || 0) >= p.usageLimit;
            return (
              <div key={p.id} className={`${card} p-4 ${!p.isActive || expired || exhausted ? "opacity-60" : ""}`}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-mono text-lg font-extrabold tracking-wide">{p.code}</p>
                  <Pill value={!p.isActive ? "INACTIVE" : expired ? "NO_SHOW" : exhausted ? "CANCELLED" : "ACTIVE"} />
                </div>
                <p className="mt-1 text-sm font-semibold text-amber-700 dark:text-amber-300">
                  {p.type === "PERCENT" ? `${p.value}% off` : `${fmtPKR(p.value)} off`}
                  {p.minOrder > 0 ? ` · min order ${fmtPKR(p.minOrder)}` : ""}
                </p>
                <p className="mt-1 text-xs opacity-60">
                  Used {p.usedCount || 0}{p.usageLimit > 0 ? ` / ${p.usageLimit}` : " times"}
                  {p.expiryDate ? ` · expires ${p.expiryDate}` : " · no expiry"}
                  {expired ? " · EXPIRED" : exhausted ? " · LIMIT REACHED" : ""}
                </p>
                <div className="mt-3 flex justify-end gap-1">
                  <button className="rounded-lg p-2 hover:bg-amber-50 dark:hover:bg-white/10" onClick={() => setEditing(p)} aria-label="Edit"><Pencil size={16} /></button>
                  {p.isActive && <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => setDeleting(p)} aria-label="Deactivate"><Trash2 size={16} /></button>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <h2 className="mb-3 mt-8 flex items-center gap-2 font-bold"><Gift size={18} /> Customer Loyalty Points</h2>
      {customers.length === 0 ? <Empty title="No customers yet" body="Points appear here after customers order and pay." /> : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr className="border-b border-amber-900/10 dark:border-white/10 text-left text-xs uppercase tracking-wide opacity-60">
              <th className="px-4 py-3">Customer</th><th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">Points</th><th className="px-4 py-3">Worth</th><th className="px-4 py-3" /></tr></thead>
            <tbody>
              {customers.slice(0, 50).map((c: any) => (
                <tr key={c.id} className="border-b border-amber-900/5 dark:border-white/5">
                  <td className="px-4 py-3 font-semibold">{c.name}</td>
                  <td className="px-4 py-3 opacity-70">{c.phone || "—"}</td>
                  <td className="px-4 py-3 font-bold">{c.loyaltyPoints || 0}</td>
                  <td className="px-4 py-3">{fmtPKR((c.loyaltyPoints || 0) * pointValue)}</td>
                  <td className="px-4 py-3 text-right">
                    {canAdjust && <button className={`${btnGhost} px-3 py-1.5 text-xs`} onClick={() => { setAdjusting(c); setAdj({ points: 0, reason: "" }); }}>Adjust</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs opacity-60">Points are earned automatically when an order is fully paid, and redeemed by phone lookup at POS / order page. Rate: <Link href="/admin/settings" className="font-semibold text-amber-700 dark:text-amber-300">Settings</Link>.</p>

      {entries.length > 0 && (
        <>
          <h2 className="mb-3 mt-8 font-bold">Recent Points Activity</h2>
          <div className={`${card} p-4`}>
            {entries.slice(0, 20).map((e: any) => {
              const c = customers.find((x: any) => x.id === e.customerId);
              return (
                <div key={e.id} className="flex flex-wrap items-baseline gap-x-3 border-b border-amber-900/5 dark:border-white/5 py-2 text-sm last:border-0">
                  <b className={e.points > 0 ? "text-emerald-600" : "text-red-600"}>{e.points > 0 ? "+" : ""}{e.points} pts</b>
                  <span className="min-w-0 flex-1">{c?.name || "Customer"} · {e.note || e.type}</span>
                  <span className="text-xs opacity-50">{new Date(e.createdAt).toLocaleString("en-GB")}</span>
                </div>
              );
            })}
          </div>
        </>
      )}

      {(adding || editing) && <PromoForm item={editing} onClose={() => { setAdding(false); setEditing(null); }} />}
      {deleting && <Confirm title={"Deactivate " + deleting.code + "?"} body="The code will stop working immediately. Past orders keep their discount history." confirmLabel="Deactivate"
        onCancel={() => setDeleting(null)} onConfirm={async () => { await act("deletePromo", { id: deleting.id }); toast("Promo deactivated"); setDeleting(null); }} />}
      {adjusting && (
        <Modal title={"Adjust points — " + adjusting.name} onClose={() => setAdjusting(null)}>
          <p className="text-sm opacity-70">Current balance: <b>{adjusting.loyaltyPoints || 0} points</b>. Use a negative number to remove points.</p>
          <div className="mt-3 space-y-3">
            <div><label className={label}>Points (+ / −)</label>
              <input type="number" value={adj.points} onChange={e => setAdj({ ...adj, points: Number(e.target.value) })} className={input} /></div>
            <div><label className={label}>Reason *</label>
              <input value={adj.reason} onChange={e => setAdj({ ...adj, reason: e.target.value })} className={input} placeholder="e.g. Goodwill for late delivery" /></div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => setAdjusting(null)}>Cancel</button>
            <button disabled={!adj.points || !adj.reason.trim()} className={btnPrimary} onClick={async () => {
              try { await act("adjustLoyalty", { customerId: adjusting.id, points: adj.points, reason: adj.reason }); toast("Points adjusted"); setAdjusting(null); } catch { /* toast */ }
            }}>Save Adjustment</button>
          </div>
        </Modal>
      )}
    </Page>
  );
}
export default function OffersPage() { return <Offers />; }
