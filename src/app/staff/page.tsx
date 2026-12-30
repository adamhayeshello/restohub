"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import Wrap from "@/components/wrap";
import { useApp } from "@/lib/client";
import { Page, card, Empty, Modal, Confirm, input, label, btnPrimary, btnGhost, Pill } from "@/components/ui";
import { useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";

function Staff() {
  const { data, act, toast } = useApp();
  const [editing, setEditing] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<any>(null);
  const [f, setF] = useState({ name: "", role: "WAITER", phone: "", status: "ACTIVE" });
  const open = (s: any) => { setF(s ? { name: s.name, role: s.role, phone: s.phone || "", status: s.status } : { name: "", role: "WAITER", phone: "", status: "ACTIVE" }); s ? setEditing(s) : setAdding(true); };
  return (
    <Page title="Staff" sub="Team list and roles · login accounts are role-based (Owner, Manager, Cashier, Kitchen)"
      actions={<button className={btnPrimary} onClick={() => open(null)}><span className="inline-flex items-center gap-2"><Plus size={16} /> Add Staff</span></button>}>
      {(data?.staff || []).length === 0 ? <Empty title="No staff yet" body="Add your team members." /> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {(data?.staff || []).map((s: any) => (
            <div key={s.id} className={`${card} p-4 ${s.status !== "ACTIVE" ? "opacity-60" : ""}`}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-amber-600 font-bold text-white">{s.name.split(" ").map((w: string) => w[0]).slice(0, 2).join("")}</span>
                  <div><p className="font-bold">{s.name}</p><p className="text-xs uppercase tracking-wide opacity-60">{s.role}</p></div>
                </div><Pill value={s.status} />
              </div>
              <p className="mt-2 text-sm opacity-70">{s.phone || "No phone"}</p>
              <div className="mt-2 flex justify-end gap-1">
                <button className="rounded-lg p-2 hover:bg-amber-50 dark:hover:bg-white/10" onClick={() => open(s)} aria-label="Edit"><Pencil size={15} /></button>
                <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => setDeleting(s)} aria-label="Deactivate"><Trash2 size={15} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      {(adding || editing) && (
        <Modal title={editing ? "Edit Staff" : "Add Staff"} onClose={() => { setAdding(false); setEditing(null); }}>
          <div className="space-y-3">
            <div><label className={label}>Name *</label><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} className={input} /></div>
            <div><label className={label}>Role</label><select value={f.role} onChange={e => setF({ ...f, role: e.target.value })} className={input}>
              {["OWNER", "MANAGER", "CASHIER", "KITCHEN", "WAITER"].map(r => <option key={r}>{r}</option>)}</select></div>
            <div><label className={label}>Phone</label><input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} className={input} /></div>
            <div><label className={label}>Status</label><select value={f.status} onChange={e => setF({ ...f, status: e.target.value })} className={input}>
              <option>ACTIVE</option><option>INACTIVE</option></select></div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => { setAdding(false); setEditing(null); }}>Cancel</button>
            <button disabled={!f.name.trim()} className={btnPrimary} onClick={async () => { try { await act("saveStaff", { id: editing?.id, ...f }); toast("Staff saved"); setAdding(false); setEditing(null); } catch {} }}>Save</button>
          </div>
        </Modal>
      )}
      {deleting && <Confirm title={"Deactivate " + deleting.name + "?"} body="This staff member will be marked inactive." confirmLabel="Deactivate"
        onCancel={() => setDeleting(null)} onConfirm={async () => { await act("deleteStaff", { id: deleting.id }); toast("Staff deactivated"); setDeleting(null); }} />}
    </Page>
  );
}
export default function StaffPage() { return <Wrap><Staff /></Wrap>; }
