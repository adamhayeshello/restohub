"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp } from "@/lib/client";
import { Page, card, Empty, Modal, Confirm, input, label, btnPrimary, btnGhost, Pills } from "@/components/ui";
import { fmtPKR } from "@/lib/utils";
import { useState } from "react";
import { Plus, Pencil, Trash2, AlertTriangle, Search, Trash } from "lucide-react";

function Inventory() {
  const { data, act, toast } = useApp();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("All");
  const [editing, setEditing] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<any>(null);
  const [adjusting, setAdjusting] = useState<any>(null);
  const [delta, setDelta] = useState(0);
  const [f, setF] = useState({ name: "", unit: "pcs", stockQty: 0, reorderLevel: 0, costPerUnit: 0 });
  const [wasting, setWasting] = useState<any>(null);
  const [wasteQty, setWasteQty] = useState(0);
  const [wasteReason, setWasteReason] = useState("SPOILAGE");
  const [wasteNote, setWasteNote] = useState("");
  const [wasteDeleting, setWasteDeleting] = useState<any>(null);
  const wasteLogs: any[] = data?.wasteLogs || [];
  const wasteTotal = wasteLogs.reduce((sum: number, w: any) => sum + (w.cost || 0), 0);
  const open = (i: any) => { setF(i ? { name: i.name, unit: i.unit, stockQty: i.stockQty, reorderLevel: i.reorderLevel, costPerUnit: i.costPerUnit } : { name: "", unit: "pcs", stockQty: 0, reorderLevel: 0, costPerUnit: 0 }); i ? setEditing(i) : setAdding(true); };
  const items = (data?.inventory || []).filter((i: any) => i.name.toLowerCase().includes(q.toLowerCase()) && (filter === "All" || i.stockQty <= i.reorderLevel));
  const stockValue = (data?.inventory || []).reduce((s: number, i: any) => s + i.stockQty * i.costPerUnit, 0);
  return (
    <Page title="Inventory" sub="Stock levels, low-stock alerts · recipe stock deducts on order confirm"
      actions={<button className={btnPrimary} onClick={() => open(null)}><span className="inline-flex items-center gap-2"><Plus size={16} /> Add Item</span></button>}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Pills options={["All", "Low Stock"]} value={filter} onChange={setFilter} />
        <div className="relative min-w-[180px] flex-1 max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search stock…" className={`${input} pl-9`} />
        </div>
        <span className="text-sm">Stock value <b>{fmtPKR(stockValue)}</b></span>
      </div>
      {items.length === 0 ? <Empty title="No inventory items" body="Add stock items and link them to menu recipes." /> : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-amber-900/10 dark:border-white/10 text-left text-xs uppercase tracking-wide opacity-60">
              <th className="px-4 py-3">Item</th><th className="px-4 py-3">Stock</th><th className="px-4 py-3">Reorder Level</th><th className="px-4 py-3">Cost / Unit</th><th className="px-4 py-3">Value</th><th className="px-4 py-3 text-right">Actions</th></tr></thead>
            <tbody>{items.map((i: any) => { const low = i.stockQty <= i.reorderLevel; return (
              <tr key={i.id} className="border-b border-amber-900/5 dark:border-white/5">
                <td className="px-4 py-3 font-semibold">{i.name} {low && <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800"><AlertTriangle size={11} /> LOW</span>}</td>
                <td className={`px-4 py-3 font-bold ${low ? "text-red-600" : ""}`}>{i.stockQty} {i.unit}</td>
                <td className="px-4 py-3 opacity-70">{i.reorderLevel} {i.unit}</td>
                <td className="px-4 py-3 opacity-70">{fmtPKR(i.costPerUnit)}</td>
                <td className="px-4 py-3">{fmtPKR(i.stockQty * i.costPerUnit)}</td>
                <td className="px-4 py-3"><div className="flex justify-end gap-1">
                  <button className="rounded-lg border border-amber-900/15 dark:border-white/15 px-2.5 py-1.5 text-xs font-bold" onClick={() => { setAdjusting(i); setDelta(0); }}>Adjust</button>
                  <button className="rounded-lg border border-red-200 text-red-700 px-2.5 py-1.5 text-xs font-bold" onClick={() => { setWasting(i); setWasteQty(0); setWasteReason("SPOILAGE"); setWasteNote(""); }}>Waste</button>
                  <button className="rounded-lg p-2 hover:bg-amber-50 dark:hover:bg-white/10" onClick={() => open(i)} aria-label="Edit"><Pencil size={15} /></button>
                  <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => setDeleting(i)} aria-label="Delete"><Trash2 size={15} /></button>
                </div></td>
              </tr>); })}</tbody>
          </table>
        </div>
      )}
      {(adding || editing) && (
        <Modal title={editing ? "Edit Stock Item" : "Add Stock Item"} onClose={() => { setAdding(false); setEditing(null); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><label className={label}>Name *</label><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} className={input} /></div>
            <div><label className={label}>Unit</label><select value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })} className={input}>{["pcs", "kg", "g", "L", "ml", "pack"].map(u => <option key={u}>{u}</option>)}</select></div>
            <div><label className={label}>Stock Qty</label><input type="number" step="0.01" value={f.stockQty} onChange={e => setF({ ...f, stockQty: Number(e.target.value) })} className={input} /></div>
            <div><label className={label}>Reorder Level</label><input type="number" step="0.01" value={f.reorderLevel} onChange={e => setF({ ...f, reorderLevel: Number(e.target.value) })} className={input} /></div>
            <div><label className={label}>Cost / Unit (PKR)</label><input type="number" value={f.costPerUnit} onChange={e => setF({ ...f, costPerUnit: Number(e.target.value) })} className={input} /></div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => { setAdding(false); setEditing(null); }}>Cancel</button>
            <button disabled={!f.name.trim()} className={btnPrimary} onClick={async () => { try { await act("saveInventory", { id: editing?.id, ...f }); toast("Stock item saved"); setAdding(false); setEditing(null); } catch {} }}>Save</button>
          </div>
        </Modal>
      )}
      {adjusting && (
        <Modal title={"Adjust Stock — " + adjusting.name} onClose={() => setAdjusting(null)}>
          <p className="text-sm opacity-70">Current: <b>{adjusting.stockQty} {adjusting.unit}</b>. Enter + to add stock, − to remove.</p>
          <div className="mt-3"><label className={label}>Adjustment ({adjusting.unit})</label>
            <input type="number" step="0.01" value={delta} onChange={e => setDelta(Number(e.target.value))} className={input} /></div>
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => setAdjusting(null)}>Cancel</button>
            <button disabled={delta === 0} className={btnPrimary} onClick={async () => { try { await act("adjustStock", { id: adjusting.id, delta }); toast("Stock adjusted"); setAdjusting(null); } catch {} }}>Apply</button>
          </div>
        </Modal>
      )}
      {deleting && <Confirm title={"Delete " + deleting.name + "?"} body="This stock item will be removed from inventory." confirmLabel="Delete"
        onCancel={() => setDeleting(null)} onConfirm={async () => { await act("deleteInventory", { id: deleting.id }); toast("Item deleted"); setDeleting(null); }} />}

      <div className={`${card} mt-4 p-5`}>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div><h2 className="font-bold flex items-center gap-2"><Trash size={17} className="text-red-600" /> Waste Log</h2>
          <p className="text-sm opacity-60">Expired / spoiled stock — logging waste deducts stock and records its cost.</p></div>
          <p className="text-sm">Total waste cost <b className="text-red-600">{fmtPKR(wasteTotal)}</b></p>
        </div>
        {wasteLogs.length === 0 ? <p className="mt-3 text-sm opacity-60">No waste logged yet. Use the Waste button on any stock item.</p> : (
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b border-amber-900/10 dark:border-white/10 text-left text-xs uppercase tracking-wide opacity-60">
              <th className="py-2">Date</th><th>Item</th><th>Qty</th><th>Reason</th><th>Cost</th><th>By</th><th className="text-right">Actions</th></tr></thead>
            <tbody>{wasteLogs.map((w: any) => (
              <tr key={w.id} className="border-b border-amber-900/5 dark:border-white/5">
                <td className="py-2.5">{w.date}</td><td className="font-semibold">{w.itemName}</td>
                <td>{w.quantity} {w.unit}</td><td>{w.reason}{w.note ? ` · ${w.note}` : ""}</td>
                <td><b>{fmtPKR(w.cost)}</b></td><td className="opacity-70">{w.createdByName}</td>
                <td className="text-right"><button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => setWasteDeleting(w)} aria-label="Delete waste entry"><Trash2 size={15} /></button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      {wasting && (
        <Modal title={"Log Waste — " + wasting.name} onClose={() => setWasting(null)}>
          <p className="text-sm opacity-70">In stock: <b>{wasting.stockQty} {wasting.unit}</b> at {fmtPKR(wasting.costPerUnit)} / {wasting.unit}. Waste deducts stock immediately.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div><label className={label}>Waste Qty ({wasting.unit})</label>
              <input type="number" step="0.01" min={0} value={wasteQty} onChange={e => setWasteQty(Number(e.target.value))} className={input} /></div>
            <div><label className={label}>Reason</label>
              <select value={wasteReason} onChange={e => setWasteReason(e.target.value)} className={input}>
                <option value="EXPIRY">Expiry</option><option value="SPOILAGE">Spoilage</option><option value="OTHER">Other</option></select></div>
            <div className="sm:col-span-2"><label className={label}>Note (optional)</label>
              <input value={wasteNote} onChange={e => setWasteNote(e.target.value)} className={input} /></div>
          </div>
          <p className="mt-3 text-sm">Waste cost: <b className="text-red-600">{fmtPKR(wasteQty * wasting.costPerUnit)}</b></p>
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => setWasting(null)}>Cancel</button>
            <button disabled={wasteQty <= 0 || wasteQty > wasting.stockQty} className="rounded-xl bg-red-600 hover:bg-red-700 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50"
              onClick={async () => { try { await act("logWaste", { inventoryItemId: wasting.id, quantity: wasteQty, reason: wasteReason, note: wasteNote || undefined }); toast("Waste logged — stock deducted"); setWasting(null); } catch {} }}>Log Waste</button>
          </div>
        </Modal>
      )}
      {wasteDeleting && <Confirm title="Delete this waste entry?" body={`${wasteDeleting.itemName} ${wasteDeleting.quantity} ${wasteDeleting.unit} will be restored to stock.`}
        confirmLabel="Delete & Restore" onCancel={() => setWasteDeleting(null)}
        onConfirm={async () => { await act("deleteWaste", { id: wasteDeleting.id }); toast("Waste entry deleted — stock restored"); setWasteDeleting(null); }} />}
    </Page>
  );
}
export default function InventoryPage() { return <Inventory />; }
