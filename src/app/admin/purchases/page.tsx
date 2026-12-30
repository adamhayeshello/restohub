"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp } from "@/lib/client";
import { Page, card, Pill, Pills, Empty, Modal, Confirm, input, label, btnPrimary, btnGhost } from "@/components/ui";
import { fmtPKR } from "@/lib/utils";
import { useState } from "react";
import { Plus, Pencil, Trash2, PackageCheck, ChevronDown } from "lucide-react";

const today = () => new Date().toISOString().slice(0, 10);

function Purchases() {
  const { data, act, toast } = useApp();
  const suppliers: any[] = data?.suppliers || [];
  const purchases: any[] = data?.purchases || [];
  const inventory: any[] = data?.inventory || [];
  const [tab, setTab] = useState("Purchases");
  const [supEditing, setSupEditing] = useState<any>(null);
  const [supAdding, setSupAdding] = useState(false);
  const [supDeleting, setSupDeleting] = useState<any>(null);
  const [sf, setSf] = useState<any>({ name: "", phone: "", email: "", address: "" });
  const [purEditing, setPurEditing] = useState<any>(null);
  const [purAdding, setPurAdding] = useState(false);
  const [purDeleting, setPurDeleting] = useState<any>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [pf, setPf] = useState<any>({ supplierId: "", date: today(), note: "" });
  const [lines, setLines] = useState<any[]>([{ inventoryItemId: "", quantity: 1, unitCost: 0 }]);
  const [busy, setBusy] = useState(false);

  const openSupplier = (s: any) => {
    setSf(s ? { name: s.name, phone: s.phone || "", email: s.email || "", address: s.address || "" }
            : { name: "", phone: "", email: "", address: "" });
    s ? setSupEditing(s) : setSupAdding(true);
  };
  const openPurchase = (p: any) => {
    if (p) {
      setPf({ supplierId: p.supplierId, date: p.date, note: p.note || "" });
      setLines((p.items || []).map((i: any) => ({ inventoryItemId: i.inventoryItemId, quantity: i.quantity, unitCost: i.unitCost })));
      setPurEditing(p);
    } else {
      setPf({ supplierId: suppliers[0]?.id || "", date: today(), note: "" });
      setLines([{ inventoryItemId: inventory[0]?.id || "", quantity: 1, unitCost: inventory[0]?.costPerUnit || 0 }]);
      setPurAdding(true);
    }
  };
  const lineTotal = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0);
  const savePurchase = async () => {
    setBusy(true);
    try {
      await act("savePurchase", { id: purEditing?.id, supplierId: pf.supplierId, date: pf.date, note: pf.note || undefined,
        items: lines.filter(l => l.inventoryItemId && l.quantity > 0).map(l => ({ inventoryItemId: l.inventoryItemId, quantity: Number(l.quantity), unitCost: Number(l.unitCost) })) });
      toast(purEditing ? "Purchase updated" : "Purchase recorded — receive it to add stock");
      setPurAdding(false); setPurEditing(null);
    } catch {} finally { setBusy(false); }
  };

  return (
    <Page title="Purchases & Suppliers" sub="Record supplier purchases — receiving adds stock and updates item cost"
      actions={<div className="flex gap-2">
        <button className={btnGhost} onClick={() => openSupplier(null)}>+ Supplier</button>
        <button className={btnPrimary} onClick={() => openPurchase(null)}><span className="inline-flex items-center gap-2"><Plus size={16} /> New Purchase</span></button>
      </div>}>
      <Pills options={["Purchases", "Suppliers"]} value={tab} onChange={setTab} />

      {tab === "Suppliers" ? (
        suppliers.length === 0 ? <div className="mt-4"><Empty title="No suppliers yet" body="Add your first supplier with the + Supplier button." /></div> : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {suppliers.map((s: any) => (
              <div key={s.id} className={`${card} p-4`}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-bold">{s.name}</p>
                  <span className="flex gap-1">
                    <button className="rounded-lg p-2 hover:bg-amber-50 dark:hover:bg-white/10" onClick={() => openSupplier(s)} aria-label="Edit supplier"><Pencil size={15} /></button>
                    <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => setSupDeleting(s)} aria-label="Delete supplier"><Trash2 size={15} /></button>
                  </span>
                </div>
                <p className="text-sm opacity-70">{[s.phone, s.email, s.address].filter(Boolean).join(" · ") || "No contact details"}</p>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-amber-50 dark:bg-white/5 p-2"><p className="text-[11px] uppercase opacity-60">Purchases</p><b>{s.purchaseCount}</b></div>
                  <div className="rounded-xl bg-amber-50 dark:bg-white/5 p-2"><p className="text-[11px] uppercase opacity-60">Received</p><b>{fmtPKR(s.totalSpent)}</b></div>
                  <div className="rounded-xl bg-amber-50 dark:bg-white/5 p-2"><p className="text-[11px] uppercase opacity-60">Pending</p><b>{fmtPKR(s.pendingTotal)}</b></div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        purchases.length === 0 ? <div className="mt-4"><Empty title="No purchases yet" body="Create a purchase from a supplier, then receive it to add the stock to inventory." /></div> : (
          <div className="mt-4 space-y-3">
            {purchases.map((p: any) => (
              <div key={p.id} className={`${card} p-4`}>
                <div className="flex flex-wrap items-center gap-3">
                  <button className="flex flex-1 flex-wrap items-center gap-3 text-left min-w-[220px]"
                    onClick={() => setExpanded(expanded === p.id ? null : p.id)}>
                    <span><b>{p.supplierName}</b><span className="block text-xs opacity-60">{p.date} · {(p.items || []).length} item{(p.items || []).length === 1 ? "" : "s"} · by {p.createdByName}{p.note ? ` · ${p.note}` : ""}</span></span>
                    <ChevronDown size={16} className={`opacity-50 transition ${expanded === p.id ? "rotate-180" : ""}`} />
                  </button>
                  <Pill value={p.status} />
                  <b className="text-lg">{fmtPKR(p.total)}</b>
                  {p.status !== "RECEIVED" && <>
                    <button className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-sm font-bold inline-flex items-center gap-1.5"
                      onClick={async () => { try { await act("receivePurchase", { id: p.id }); toast("Purchase received — stock added"); } catch {} }}>
                      <PackageCheck size={15} /> Receive</button>
                    <button className="rounded-lg p-2 hover:bg-amber-50 dark:hover:bg-white/10" onClick={() => openPurchase(p)} aria-label="Edit purchase"><Pencil size={15} /></button>
                    <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => setPurDeleting(p)} aria-label="Delete purchase"><Trash2 size={15} /></button>
                  </>}
                  {p.status === "RECEIVED" && <span className="text-xs opacity-60">Received by {p.receivedByName}</span>}
                </div>
                {expanded === p.id && (
                  <div className="mt-3 overflow-x-auto border-t border-amber-900/10 dark:border-white/10 pt-3">
                    <table className="w-full min-w-[480px] text-sm">
                      <thead><tr className="text-left text-xs uppercase tracking-wide opacity-60"><th className="py-1">Item</th><th>Qty</th><th>Unit Cost</th><th>Line Total</th></tr></thead>
                      <tbody>{(p.items || []).map((i: any, idx: number) => (
                        <tr key={idx} className="border-t border-amber-900/5 dark:border-white/5">
                          <td className="py-2 font-semibold">{i.name}</td><td>{i.quantity} {i.unit}</td>
                          <td>{fmtPKR(i.unitCost)}</td><td><b>{fmtPKR(i.lineTotal)}</b></td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )
      )}

      {(supAdding || supEditing) && (
        <Modal title={supEditing ? "Edit Supplier" : "Add Supplier"} onClose={() => { setSupAdding(false); setSupEditing(null); }}>
          <div className="grid gap-3">
            <div><label className={label}>Name *</label><input value={sf.name} onChange={e => setSf({ ...sf, name: e.target.value })} className={input} /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className={label}>Phone</label><input value={sf.phone} onChange={e => setSf({ ...sf, phone: e.target.value })} className={input} /></div>
              <div><label className={label}>Email</label><input value={sf.email} onChange={e => setSf({ ...sf, email: e.target.value })} className={input} /></div>
            </div>
            <div><label className={label}>Address</label><input value={sf.address} onChange={e => setSf({ ...sf, address: e.target.value })} className={input} /></div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => { setSupAdding(false); setSupEditing(null); }}>Cancel</button>
            <button disabled={!sf.name.trim()} className={btnPrimary} onClick={async () => {
              try { await act("saveSupplier", { id: supEditing?.id, ...sf }); toast("Supplier saved"); setSupAdding(false); setSupEditing(null); } catch {}
            }}>Save Supplier</button>
          </div>
        </Modal>
      )}

      {(purAdding || purEditing) && (
        <Modal wide title={purEditing ? "Edit Purchase" : "New Purchase"} onClose={() => { setPurAdding(false); setPurEditing(null); }}>
          {suppliers.length === 0 ? <p className="text-sm">Add a supplier first, then record the purchase.</p> : inventory.length === 0 ? (
            <p className="text-sm">Add inventory items first (Inventory page), then record purchases against them.</p>
          ) : (<>
            <div className="grid gap-3 sm:grid-cols-3">
              <div><label className={label}>Supplier</label>
                <select value={pf.supplierId} onChange={e => setPf({ ...pf, supplierId: e.target.value })} className={input}>
                  {suppliers.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
              <div><label className={label}>Date</label>
                <input type="date" value={pf.date} onChange={e => setPf({ ...pf, date: e.target.value })} className={input} /></div>
              <div><label className={label}>Note (optional)</label>
                <input value={pf.note} onChange={e => setPf({ ...pf, note: e.target.value })} className={input} /></div>
            </div>
            <p className={`${label} mt-4`}>Items</p>
            <div className="space-y-2">
              {lines.map((l, i) => {
                const inv = inventory.find((x: any) => x.id === l.inventoryItemId);
                return (
                  <div key={i} className="flex flex-wrap items-end gap-2">
                    <div className="min-w-[170px] flex-1"><label className={label}>Inventory Item</label>
                      <select value={l.inventoryItemId} className={input} onChange={e => {
                        const item = inventory.find((x: any) => x.id === e.target.value);
                        setLines(s => s.map((x, j) => j === i ? { ...x, inventoryItemId: e.target.value, unitCost: item?.costPerUnit || 0 } : x));
                      }}>{inventory.map((x: any) => <option key={x.id} value={x.id}>{x.name} ({x.unit})</option>)}</select></div>
                    <div className="w-24"><label className={label}>Qty{inv ? ` (${inv.unit})` : ""}</label>
                      <input type="number" step="0.01" min={0} value={l.quantity} className={input}
                        onChange={e => setLines(s => s.map((x, j) => j === i ? { ...x, quantity: Number(e.target.value) } : x))} /></div>
                    <div className="w-28"><label className={label}>Unit Cost</label>
                      <input type="number" step="0.01" min={0} value={l.unitCost} className={input}
                        onChange={e => setLines(s => s.map((x, j) => j === i ? { ...x, unitCost: Number(e.target.value) } : x))} /></div>
                    <div className="w-24 pb-2 text-sm font-bold">{fmtPKR((Number(l.quantity) || 0) * (Number(l.unitCost) || 0))}</div>
                    <button className="p-2 text-red-600" aria-label="Remove line"
                      onClick={() => setLines(s => s.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
                  </div>
                );
              })}
              <button className={btnGhost} onClick={() => setLines(s => [...s, { inventoryItemId: inventory[0]?.id || "", quantity: 1, unitCost: inventory[0]?.costPerUnit || 0 }])}>+ Add item</button>
            </div>
            <div className="mt-4 flex justify-between border-t border-amber-900/10 dark:border-white/10 pt-3">
              <span className="text-sm opacity-70">Stock is added when you press <b>Receive</b> on the purchase.</span>
              <span className="text-lg">Total <b>{fmtPKR(lineTotal)}</b></span>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button className={btnGhost} onClick={() => { setPurAdding(false); setPurEditing(null); }}>Cancel</button>
              <button disabled={busy || !pf.supplierId || !lines.some(l => l.inventoryItemId && l.quantity > 0)} className={btnPrimary} onClick={savePurchase}>
                {busy ? "Saving…" : purEditing ? "Save Purchase" : "Record Purchase"}</button>
            </div>
          </>)}
        </Modal>
      )}

      {supDeleting && <Confirm title={"Delete supplier " + supDeleting.name + "?"} body="The supplier will be removed from the list. Past purchase history keeps the supplier name."
        confirmLabel="Delete" onCancel={() => setSupDeleting(null)}
        onConfirm={async () => { await act("deleteSupplier", { id: supDeleting.id }); toast("Supplier deleted"); setSupDeleting(null); }} />}
      {purDeleting && <Confirm title="Delete this purchase?" body={`${purDeleting.supplierName} — ${fmtPKR(purDeleting.total)}. It has not been received, so no stock changes.`}
        confirmLabel="Delete" onCancel={() => setPurDeleting(null)}
        onConfirm={async () => { await act("deletePurchase", { id: purDeleting.id }); toast("Purchase deleted"); setPurDeleting(null); }} />}
    </Page>
  );
}
export default function PurchasesPage() { return <Purchases />; }
