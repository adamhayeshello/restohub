"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp } from "@/lib/client";
import { Page, card, Pills, Empty, Modal, Confirm, input, label, btnPrimary, btnGhost } from "@/components/ui";
import { fmtPKR } from "@/lib/utils";
import { useState } from "react";
import { Plus, Pencil, Trash2, Search } from "lucide-react";

function ItemForm({ item, onClose }: { item: any; onClose: () => void }) {
  const { data, act, toast } = useApp();
  const [f, setF] = useState({
    name: item?.name || "", categoryId: item?.categoryId || data?.categories?.[0]?.id || "", price: item?.price || 0,
    station: item?.station || "Grill", dietaryTags: item?.dietaryTags || "", prepMinutes: item?.prepMinutes || 10,
    description: item?.description || "", isAvailable: item?.isAvailable ?? true,
    imageUrl: item?.imageUrl || "", branchId: item?.branchId || "",
  });
  const [uploading, setUploading] = useState(false);
  const [recipe, setRecipe] = useState<{ inventoryItemId: string; quantity: number }[]>((item?.recipe || []).map((r: any) => ({ inventoryItemId: r.inventoryItemId, quantity: r.quantity })));
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setF(s => ({ ...s, [k]: v }));
  return (
    <Modal title={item ? "Edit Menu Item" : "Add Menu Item"} onClose={onClose} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className={label}>Name *</label><input value={f.name} onChange={e => set("name", e.target.value)} className={input} /></div>
        <div><label className={label}>Category</label><select value={f.categoryId} onChange={e => set("categoryId", e.target.value)} className={input}>
          {(data?.categories || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div><label className={label}>Price ({data?.setting?.currency || "PKR"})</label><input type="number" min={0} value={f.price} onChange={e => set("price", Number(e.target.value))} className={input} /></div>
        <div><label className={label}>Kitchen Station</label><select value={f.station} onChange={e => set("station", e.target.value)} className={input}>
          {["Grill", "Pizza/Oven", "Beverage", "Dessert"].map(s => <option key={s}>{s}</option>)}</select></div>
        <div><label className={label}>Dietary Tags (comma separated)</label><input value={f.dietaryTags} onChange={e => set("dietaryTags", e.target.value)} className={input} placeholder="Spicy, Vegetarian" /></div>
        <div><label className={label}>Prep Minutes</label><input type="number" min={1} value={f.prepMinutes} onChange={e => set("prepMinutes", Number(e.target.value))} className={input} /></div>
        <div className="sm:col-span-2"><label className={label}>Description</label><input value={f.description} onChange={e => set("description", e.target.value)} className={input} /></div>
        <div className="sm:col-span-2"><label className={label}>Photo — upload or paste image URL</label>
          <div className="flex flex-wrap items-center gap-2">
            {f.imageUrl && /* eslint-disable-next-line @next/next/no-img-element */ <img src={f.imageUrl} alt="" className="h-14 w-14 rounded-xl object-cover border border-amber-900/10" />}
            <input value={f.imageUrl} onChange={e => set("imageUrl", e.target.value)} className={`${input} min-w-[200px] flex-1`} placeholder="https://… (or upload →)" />
            <label className={`${btnGhost} cursor-pointer`}>
              {uploading ? "Uploading…" : "Upload Photo"}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={uploading}
                onChange={async e => {
                  const file = e.target.files?.[0]; e.target.value = "";
                  if (!file) return;
                  if (file.size > 3 * 1024 * 1024) { toast("Image must be 3 MB or smaller", false); return; }
                  setUploading(true);
                  try {
                    const fd = new FormData(); fd.append("file", file);
                    const r = await fetch("/api/upload", { method: "POST", body: fd });
                    const j = await r.json().catch(() => ({}));
                    if (!r.ok || !j.url) throw new Error(j.error || "Upload failed");
                    set("imageUrl", j.url); toast("Photo uploaded");
                  } catch (err) { toast(err instanceof Error ? err.message : "Upload failed", false); }
                  finally { setUploading(false); }
                }} />
            </label>
            {f.imageUrl && <button className="text-sm font-semibold text-red-600" onClick={() => set("imageUrl", "")}>Remove</button>}
          </div>
          <p className="mt-1 text-xs opacity-60">JPG, PNG or WebP, max 3 MB. Shown on the customer order page.</p>
        </div>
        <div><label className={label}>Branch</label>
          <select value={f.branchId} onChange={e => set("branchId", e.target.value)} className={input}>
            <option value="">All branches</option>
            {(data?.branches || []).filter((b: any) => b.isActive).map((b: any) => <option key={b.id} value={b.id}>{b.name} only</option>)}
          </select></div>
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={f.isAvailable} onChange={e => set("isAvailable", e.target.checked)} className="h-4 w-4 accent-amber-600" /> Available in POS</label>
      </div>
      <div className="mt-4">
        <p className={label}>Recipe — stock deducted per item sold</p>
        <div className="space-y-2">
          {recipe.map((r, i) => (
            <div key={i} className="flex gap-2">
              <select value={r.inventoryItemId} onChange={e => setRecipe(s => s.map((x, j) => j === i ? { ...x, inventoryItemId: e.target.value } : x))} className={input}>
                {(data?.inventory || []).map((inv: any) => <option key={inv.id} value={inv.id}>{inv.name} ({inv.unit})</option>)}
              </select>
              <input type="number" step="0.01" min={0} value={r.quantity} onChange={e => setRecipe(s => s.map((x, j) => j === i ? { ...x, quantity: Number(e.target.value) } : x))} className={`${input} max-w-[110px]`} />
              <button className="p-2 text-red-600" onClick={() => setRecipe(s => s.filter((_, j) => j !== i))} aria-label="Remove ingredient"><Trash2 size={16} /></button>
            </div>
          ))}
          <button className={btnGhost} onClick={() => setRecipe(s => [...s, { inventoryItemId: data?.inventory?.[0]?.id || "", quantity: 1 }])}>+ Add ingredient</button>
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button className={btnGhost} onClick={onClose}>Cancel</button>
        <button disabled={busy || !f.name || !f.categoryId} className={btnPrimary} onClick={async () => {
          setBusy(true);
          try { await act("saveMenuItem", { id: item?.id, ...f, imageUrl: f.imageUrl || null, branchId: f.branchId || null, recipe: recipe.filter(r => r.inventoryItemId && r.quantity > 0) }); toast("Menu item saved"); onClose(); }
          catch {} finally { setBusy(false); }
        }}>{busy ? "Saving…" : "Save Item"}</button>
      </div>
    </Modal>
  );
}

function Menu() {
  const { data, act, toast } = useApp();
  const [cat, setCat] = useState("All");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<any>(null);
  const [newCat, setNewCat] = useState("");
  const items = (data?.menuItems || []).filter((m: any) => (cat === "All" || m.category?.name === cat) && m.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Page title="Menu" sub="Categories, items, availability and recipe stock links"
      actions={<button className={btnPrimary} onClick={() => setAdding(true)}><span className="inline-flex items-center gap-2"><Plus size={16} /> Add Item</span></button>}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Pills options={["All", ...(data?.categories || []).map((c: any) => c.name)]} value={cat} onChange={setCat} />
        <div className="relative min-w-[180px] flex-1 max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search items…" className={`${input} pl-9`} />
        </div>
        <div className="flex gap-2">
          <input value={newCat} onChange={e => setNewCat(e.target.value)} placeholder="New category" className={`${input} max-w-[160px]`} />
          <button className={btnGhost} disabled={!newCat.trim()} onClick={async () => { try { await act("saveCategory", { name: newCat.trim() }); toast("Category added"); setNewCat(""); } catch {} }}>Add Category</button>
        </div>
      </div>
      {items.length === 0 ? <Empty title="No menu items" body="Add your first item with the Add Item button." /> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((m: any) => (
            <div key={m.id} className={`${card} overflow-hidden ${!m.isAvailable ? "opacity-60" : ""}`}>
              {m.imageUrl && /* eslint-disable-next-line @next/next/no-img-element */ <img src={m.imageUrl} alt={m.name} className="h-36 w-full object-cover" loading="lazy" />}
              <div className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div><p className="font-bold">{m.name}</p><p className="text-xs opacity-60">{m.category?.name} · {m.station} · {m.prepMinutes} min{m.branchId ? " · " + ((data?.branches || []).find((b: any) => b.id === m.branchId)?.name || "One branch") + " only" : ""}</p></div>
                <b className="text-amber-700 dark:text-amber-300">{fmtPKR(m.price)}</b>
              </div>
              {m.dietaryTags && <p className="mt-2 flex flex-wrap gap-1">{m.dietaryTags.split(",").map((t: string) => <span key={t} className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">{t.trim()}</span>)}</p>}
              <p className="mt-2 text-xs opacity-60">{m.recipe?.length ? "Recipe: " + m.recipe.map((r: any) => `${r.quantity} ${r.inventoryItem.unit} ${r.inventoryItem.name}`).join(", ") : "No recipe link"}</p>
              {(() => { const cost = (m.recipe || []).reduce((sum: number, r: any) => sum + r.quantity * (r.inventoryItem?.costPerUnit || 0), 0);
                const margin = m.price - cost; const pct = m.price > 0 ? Math.round(margin / m.price * 100) : 0;
                return m.recipe?.length ? (
                  <p className="mt-2 rounded-xl bg-amber-50 dark:bg-white/5 px-3 py-2 text-xs">
                    Recipe cost <b>{fmtPKR(cost)}</b> · Margin <b className={margin >= 0 ? "text-emerald-600" : "text-red-600"}>{fmtPKR(margin)} ({pct}%)</b>
                  </p>) : null; })()}
              <div className="mt-3 flex items-center justify-between">
                <button onClick={async () => { try { await act("toggleItemAvailability", { id: m.id }); toast(m.name + (m.isAvailable ? " marked unavailable" : " now available")); } catch {} }}
                  className={`rounded-full px-3 py-1 text-xs font-bold ${m.isAvailable ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>{m.isAvailable ? "Available" : "Unavailable"}</button>
                <span className="flex gap-1">
                  <button className="rounded-lg p-2 hover:bg-amber-50 dark:hover:bg-white/10" onClick={() => setEditing(m)} aria-label="Edit"><Pencil size={16} /></button>
                  <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => setDeleting(m)} aria-label="Delete"><Trash2 size={16} /></button>
                </span>
              </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {(adding || editing) && <ItemForm item={editing} onClose={() => { setAdding(false); setEditing(null); }} />}
      {deleting && <Confirm title={"Delete " + deleting.name + "?"} body="The item will be removed from the menu. Past orders keep their history." confirmLabel="Delete Item"
        onCancel={() => setDeleting(null)} onConfirm={async () => { await act("deleteMenuItem", { id: deleting.id }); toast("Item deleted"); setDeleting(null); }} />}
    </Page>
  );
}
export default function MenuPage() { return <Menu />; }
