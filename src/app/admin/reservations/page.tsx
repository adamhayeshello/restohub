"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useApp, inBranch } from "@/lib/client";
import { Page, card, Pill, Pills, Empty, Modal, Confirm, input, label, btnPrimary, btnGhost } from "@/components/ui";
import { useState } from "react";
import { Plus, Pencil, Trash2, Search } from "lucide-react";

const todayStr = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD local

function ReservationForm({ item, onClose }: { item: any; onClose: () => void }) {
  const { data, act, toast, branchId } = useApp();
  const mainId = (data?.branches || []).find((b: any) => b.isMain)?.id;
  const tables = (data?.tables || []).filter((t: any) => inBranch(t, branchId, mainId));
  const [f, setF] = useState({
    tableId: item?.tableId || tables[0]?.id || "", date: item?.date || todayStr(),
    time: item?.time || "19:00", durationMinutes: item?.durationMinutes || 90,
    guests: item?.guests || 2, name: item?.name || "", phone: item?.phone || "",
    note: item?.note || "", status: item?.status || "BOOKED",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setF(s => ({ ...s, [k]: v }));
  return (
    <Modal title={item ? "Edit Reservation" : "Book a Table"} onClose={onClose} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className={label}>Table *</label>
          <select value={f.tableId} onChange={e => set("tableId", e.target.value)} className={input}>
            <option value="">Select table…</option>
            {tables.map((t: any) => <option key={t.id} value={t.id}>{t.name} · {t.zone} · {t.seats} seats</option>)}
          </select></div>
        <div><label className={label}>Guests *</label>
          <input type="number" min={1} max={100} value={f.guests} onChange={e => set("guests", Number(e.target.value))} className={input} /></div>
        <div><label className={label}>Date *</label>
          <input type="date" value={f.date} onChange={e => set("date", e.target.value)} className={input} /></div>
        <div><label className={label}>Time *</label>
          <input type="time" value={f.time} onChange={e => set("time", e.target.value)} className={input} /></div>
        <div><label className={label}>Duration (minutes)</label>
          <select value={f.durationMinutes} onChange={e => set("durationMinutes", Number(e.target.value))} className={input}>
            {[60, 90, 120, 180].map(d => <option key={d} value={d}>{d} min</option>)}
          </select></div>
        <div><label className={label}>Status</label>
          <select value={f.status} onChange={e => set("status", e.target.value)} className={input}>
            {["PENDING", "BOOKED", "SEATED", "COMPLETED", "CANCELLED", "NO_SHOW"].map(s =>
              <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
          </select></div>
        <div><label className={label}>Guest name *</label>
          <input value={f.name} onChange={e => set("name", e.target.value)} className={input} placeholder="e.g. Ahmed Khan" /></div>
        <div><label className={label}>Phone *</label>
          <input value={f.phone} onChange={e => set("phone", e.target.value)} className={input} placeholder="03xx xxxxxxx" inputMode="tel" /></div>
        <div className="sm:col-span-2"><label className={label}>Note</label>
          <input value={f.note} onChange={e => set("note", e.target.value)} className={input} placeholder="Window seat, birthday, wheelchair access…" /></div>
      </div>
      <p className="mt-3 text-xs opacity-60">Overlapping bookings for the same table are blocked automatically.</p>
      <div className="mt-5 flex justify-end gap-2">
        <button className={btnGhost} onClick={onClose}>Cancel</button>
        <button disabled={busy || !f.tableId || !f.name.trim() || !f.phone.trim()} className={btnPrimary} onClick={async () => {
          setBusy(true);
          try { await act("saveReservation", { id: item?.id, ...f }); toast("Reservation saved"); onClose(); }
          catch { /* toast shown */ } finally { setBusy(false); }
        }}>{busy ? "Saving…" : "Save Reservation"}</button>
      </div>
    </Modal>
  );
}

function Reservations() {
  const { data, act, toast, branchId } = useApp();
  const [filter, setFilter] = useState("Today");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<any>(null);
  const mainId = (data?.branches || []).find((b: any) => b.isMain)?.id;
  const today = todayStr();
  const tableName = (id: string) => (data?.tables || []).find((t: any) => t.id === id)?.name || "—";
  const rows = (data?.reservations || [])
    .filter((r: any) => inBranch(r, branchId, mainId))
    .filter((r: any) => filter === "All" ? true
      : filter === "Today" ? r.date === today
      : filter === "Upcoming" ? r.date >= today && ["PENDING", "BOOKED", "SEATED"].includes(r.status)
      : r.status === filter.toUpperCase().replace(" ", "_"))
    .filter((r: any) => !q || r.name.toLowerCase().includes(q.toLowerCase()) || (r.phone || "").includes(q))
    .sort((a: any, b: any) => (a.date + a.time).localeCompare(b.date + b.time));
  const pendingCount = (data?.reservations || []).filter((r: any) => r.status === "PENDING").length;
  const setStatus = async (r: any, status: string) => {
    try { await act("setReservationStatus", { id: r.id, status }); toast(`${r.name} → ${status.replace(/_/g, " ")}`); } catch { /* toast */ }
  };
  return (
    <Page title="Reservations" sub="Table bookings · online requests arrive as Pending for confirmation"
      actions={<button className={btnPrimary} onClick={() => setAdding(true)}><span className="inline-flex items-center gap-2"><Plus size={16} /> Book Table</span></button>}>
      {pendingCount > 0 && (
        <div className="mb-3 rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-900/20 px-4 py-3 text-sm font-semibold text-amber-800 dark:text-amber-200">
          {pendingCount} online reservation request{pendingCount === 1 ? "" : "s"} waiting — confirm (Booked) or cancel below.
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Pills options={["Today", "Upcoming", "Pending", "Booked", "Seated", "All"]} value={filter} onChange={setFilter} />
        <div className="relative min-w-[180px] flex-1 max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name or phone…" className={`${input} pl-9`} />
        </div>
      </div>
      {rows.length === 0 ? <Empty title="No reservations" body="Book a table with the button above — customers can also reserve from the order page." /> : (
        <div className="space-y-3">
          {rows.map((r: any) => (
            <div key={r.id} className={`${card} flex flex-wrap items-center gap-3 p-4`}>
              <div className="min-w-0 flex-1">
                <p className="font-bold">Table {tableName(r.tableId)} · {r.name}
                  <span className="ml-2 text-xs font-medium opacity-60">{r.source === "ONLINE" ? "Online request" : "Booked by staff"}</span></p>
                <p className="text-sm opacity-70">{r.date} at {r.time} · {r.guests} guests · {r.phone}{r.note ? " · " + r.note : ""}</p>
              </div>
              <Pill value={r.status} />
              <div className="flex flex-wrap gap-1.5">
                {r.status === "PENDING" && <button className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white" onClick={() => setStatus(r, "BOOKED")}>Confirm</button>}
                {r.status === "BOOKED" && <button className="rounded-xl bg-teal-600 px-3 py-2 text-xs font-bold text-white" onClick={() => setStatus(r, "SEATED")}>Seat Guests</button>}
                {r.status === "SEATED" && <button className="rounded-xl bg-stone-600 px-3 py-2 text-xs font-bold text-white" onClick={() => setStatus(r, "COMPLETED")}>Complete</button>}
                {["PENDING", "BOOKED"].includes(r.status) && <>
                  <button className={`${btnGhost} px-3 py-2 text-xs`} onClick={() => setStatus(r, "NO_SHOW")}>No-show</button>
                  <button className="rounded-xl border border-red-200 px-3 py-2 text-xs font-bold text-red-700" onClick={() => setStatus(r, "CANCELLED")}>Cancel</button>
                </>}
                <button className="rounded-lg p-2 hover:bg-amber-50 dark:hover:bg-white/10" onClick={() => setEditing(r)} aria-label="Edit"><Pencil size={16} /></button>
                <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => setDeleting(r)} aria-label="Delete"><Trash2 size={16} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      {(adding || editing) && <ReservationForm item={editing} onClose={() => { setAdding(false); setEditing(null); }} />}
      {deleting && <Confirm title="Delete reservation?" body={`${deleting.name} · ${deleting.date} ${deleting.time} will be removed.`} confirmLabel="Delete"
        onCancel={() => setDeleting(null)} onConfirm={async () => { await act("deleteReservation", { id: deleting.id }); toast("Reservation deleted"); setDeleting(null); }} />}
    </Page>
  );
}
export default function ReservationsPage() { return <Reservations />; }
