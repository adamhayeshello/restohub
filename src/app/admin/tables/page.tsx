"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import Wrap from "@/components/wrap";
import { useApp } from "@/lib/client";
import { Page, card, Pill, Empty, Modal, input, label, btnPrimary, btnGhost } from "@/components/ui";
import FloorPlan from "@/components/floor";
import { OrderDetail } from "@/components/orderbits";
import { fmtPKR } from "@/lib/utils";
import { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";

function Tables() {
  const { data, act, toast } = useApp();
  const [selected, setSelected] = useState<any>(null);
  const [order, setOrder] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", seats: 4, zone: "Main Hall" });
  const tables = data?.tables || [];
  const fresh = selected ? tables.find((t: any) => t.id === selected.id) : null;
  const openOrder = fresh ? (data?.orders || []).find((o: any) => o.tableId === fresh.id && ["CONFIRMED","PREPARING","READY","SERVED"].includes(o.status)) : null;
  const setStatus = async (status: string) => { try { await act("setTableStatus", { id: fresh.id, status }); toast(fresh.name + " → " + status); } catch {} };
  return (
    <Page title="Tables & Floor" sub="2D floor plan with Three.js 3D toggle · layer views · table status flow"
      actions={<button className={btnPrimary} onClick={() => setAdding(true)}><span className="inline-flex items-center gap-2"><Plus size={16} /> Add Table</span></button>}>
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className={`${card} p-5`}>
          <FloorPlan tables={tables} orders={data?.orders || []} onSelect={setSelected} selectedId={fresh?.id} />
          <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {tables.map((t: any) => (
              <button key={t.id} onClick={() => setSelected(t)} className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-left text-sm transition hover:shadow ${fresh?.id === t.id ? "border-amber-500 bg-amber-50 dark:bg-amber-500/10" : "border-amber-900/10 dark:border-white/10"}`}>
                <span><b>{t.name}</b> <span className="opacity-60">· {t.seats} seats · {t.zone}</span>{t.mergedWithId && <span className="block text-xs opacity-60">Merged with {tables.find((x: any) => x.id === t.mergedWithId)?.name}</span>}</span>
                <Pill value={t.status} />
              </button>
            ))}
          </div>
        </div>
        <div className={`${card} h-fit p-5`}>
          {!fresh ? <Empty title="Select a table" body="Tap a table on the floor plan or in the list to manage it." /> : (
            <>
              <div className="flex items-center justify-between"><h2 className="text-xl font-extrabold">{fresh.name}</h2><Pill value={fresh.status} /></div>
              <p className="mt-1 text-sm opacity-70">{fresh.seats} seats · {fresh.zone}</p>
              {openOrder ? (
                <div className="mt-4 rounded-2xl bg-amber-50 dark:bg-white/5 p-4 text-sm">
                  <p className="font-bold">{openOrder.number}</p>
                  <p className="opacity-70">{openOrder.items.map((it: any) => `${it.quantity}× ${it.nameSnapshot}`).join(", ")}</p>
                  <p className="mt-1"><b>{fmtPKR(openOrder.total)}</b> · Balance {fmtPKR(Math.max(0, openOrder.total - openOrder.paidAmount))}</p>
                  <button className={`${btnPrimary} mt-3 w-full`} onClick={() => setOrder(openOrder)}>Open Order</button>
                </div>
              ) : <p className="mt-4 text-sm opacity-60">No open order on this table.</p>}
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button className={btnGhost} onClick={() => setStatus("OCCUPIED")}>Seat Guests</button>
                <button className={btnGhost} onClick={() => setStatus("RESERVED")}>Reserve</button>
                <button className={btnGhost} onClick={() => setStatus("CLEANING")}>Needs Cleaning</button>
                <button className={btnGhost} onClick={() => setStatus("AVAILABLE")}>Mark Available</button>
              </div>
              <Link href="/admin/pos" className={`${btnPrimary} mt-3 block text-center`}>New Order in POS</Link>
              <div className="mt-4">
                <label className={label}>Merge with table (basic)</label>
                <select value={fresh.mergedWithId || ""} className={input} onChange={async e => { try { await act("mergeTables", { id: fresh.id, mergedWithId: e.target.value || null }); toast("Table merge updated"); } catch {} }}>
                  <option value="">Not merged</option>
                  {tables.filter((t: any) => t.id !== fresh.id).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
            </>
          )}
        </div>
      </div>
      {order && <OrderDetail order={order} onClose={() => setOrder(null)} />}
      {adding && (
        <Modal title="Add Table" onClose={() => setAdding(false)}>
          <div className="space-y-3">
            <div><label className={label}>Table Name *</label><input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className={input} placeholder="T13" /></div>
            <div><label className={label}>Seats</label><input type="number" min={1} value={form.seats} onChange={e => setForm({ ...form, seats: Number(e.target.value) })} className={input} /></div>
            <div><label className={label}>Zone</label><input value={form.zone} onChange={e => setForm({ ...form, zone: e.target.value })} className={input} /></div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => setAdding(false)}>Cancel</button>
            <button disabled={!form.name.trim()} className={btnPrimary} onClick={async () => { try { await act("saveTable", form); toast("Table added"); setAdding(false); } catch {} }}>Add Table</button>
          </div>
        </Modal>
      )}
    </Page>
  );
}
export default function TablesPage() { return <Wrap><Tables /></Wrap>; }
