"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp } from "@/lib/client";
import { Page, card, Empty, Modal, Confirm, input, label, btnPrimary, btnGhost, Pill } from "@/components/ui";
import { fmtPKR } from "@/lib/utils";
import { useState } from "react";
import { Plus, Pencil, Trash2, Search } from "lucide-react";

function Customers() {
  const { data, act, toast } = useApp();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<any>(null);
  const [detail, setDetail] = useState<any>(null);
  const [f, setF] = useState({ name: "", phone: "", email: "", notes: "" });
  const open = (c: any) => { setF({ name: c?.name || "", phone: c?.phone || "", email: c?.email || "", notes: c?.notes || "" }); c ? setEditing(c) : setAdding(true); };
  const customers = (data?.customers || []).filter((c: any) => c.name.toLowerCase().includes(q.toLowerCase()) || (c.phone || "").includes(q));
  const stats = (c: any) => { const os = (data?.orders || []).filter((o: any) => o.customerId === c.id && o.status !== "CANCELLED"); const agg = data?.aggregates?.customerStats?.[c.id]; return { count: agg ? agg.count : os.length, spent: agg ? agg.spent : os.reduce((s: number, o: any) => s + o.total, 0), orders: os }; };
  return (
    <Page title="Customers" sub="Basic customer records with order history"
      actions={<button className={btnPrimary} onClick={() => open(null)}><span className="inline-flex items-center gap-2"><Plus size={16} /> Add Customer</span></button>}>
      <div className="relative mb-4 max-w-sm">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name or phone…" className={`${input} pl-9`} />
      </div>
      {customers.length === 0 ? <Empty title="No customers" body="Add a customer to track their orders." /> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {customers.map((c: any) => { const s = stats(c); return (
            <div key={c.id} className={`${card} p-4`}>
              <button className="w-full text-left" onClick={() => setDetail(c)}>
                <p className="font-bold">{c.name}</p><p className="text-sm opacity-60">{c.phone || "No phone"}{c.email ? " · " + c.email : ""}</p>
                <p className="mt-2 text-sm">{s.count} orders · <b>{fmtPKR(s.spent)}</b> total · <b className="text-amber-700 dark:text-amber-300">{c.loyaltyPoints || 0} loyalty pts</b></p>
              </button>
              <div className="mt-2 flex justify-end gap-1">
                <button className="rounded-lg p-2 hover:bg-amber-50 dark:hover:bg-white/10" onClick={() => open(c)} aria-label="Edit"><Pencil size={15} /></button>
                <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => setDeleting(c)} aria-label="Delete"><Trash2 size={15} /></button>
              </div>
            </div>); })}
        </div>
      )}
      {(adding || editing) && (
        <Modal title={editing ? "Edit Customer" : "Add Customer"} onClose={() => { setAdding(false); setEditing(null); }}>
          <div className="space-y-3">
            <div><label className={label}>Name *</label><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} className={input} /></div>
            <div><label className={label}>Phone</label><input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} className={input} /></div>
            <div><label className={label}>Email</label><input value={f.email} onChange={e => setF({ ...f, email: e.target.value })} className={input} /></div>
            <div><label className={label}>Notes</label><input value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} className={input} /></div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => { setAdding(false); setEditing(null); }}>Cancel</button>
            <button disabled={!f.name.trim()} className={btnPrimary} onClick={async () => { try { await act("saveCustomer", { id: editing?.id, ...f }); toast("Customer saved"); setAdding(false); setEditing(null); } catch {} }}>Save</button>
          </div>
        </Modal>
      )}
      {detail && (
        <Modal title={detail.name} onClose={() => setDetail(null)} wide>
          <p className="text-sm opacity-70">{detail.phone || ""} {detail.email || ""} {detail.notes || ""} · <b>{detail.loyaltyPoints || 0} loyalty points</b></p>
          <div className="mt-3 space-y-2">
            {stats(detail).orders.length === 0 ? <p className="text-sm opacity-60">No orders yet.</p> : stats(detail).orders.map((o: any) => (
              <div key={o.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 dark:bg-white/5 px-4 py-2.5 text-sm">
                <b className="flex-1">{o.number}</b><Pill value={o.status} /><Pill value={o.paymentStatus} /><b>{fmtPKR(o.total)}</b>
                <span className="text-xs opacity-60">{new Date(o.createdAt).toLocaleDateString("en-GB")}</span>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {deleting && <Confirm title={"Delete " + deleting.name + "?"} body="This customer record will be removed." confirmLabel="Delete"
        onCancel={() => setDeleting(null)} onConfirm={async () => { await act("deleteCustomer", { id: deleting.id }); toast("Customer deleted"); setDeleting(null); }} />}
    </Page>
  );
}
export default function CustomersPage() { return <Customers />; }
