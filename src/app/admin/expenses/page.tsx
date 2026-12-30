"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp } from "@/lib/client";
import { Page, card, Pill, Pills, Empty, Modal, Confirm, input, label, btnPrimary, btnGhost } from "@/components/ui";
import { fmtPKR } from "@/lib/utils";
import { useState } from "react";
import { Plus, Pencil, Trash2, Check, X } from "lucide-react";

const CATEGORIES = ["Rent", "Utilities", "Salaries", "Supplies", "Transport", "Maintenance", "Marketing", "Other"];
const today = () => new Date().toISOString().slice(0, 10);

function Expenses() {
  const { data, act, toast } = useApp();
  const expenses: any[] = data?.expenses || [];
  const user = data?.user;
  const isApprover = !!user?.isSuperAdmin || user?.roleKey === "ADMIN";
  const [status, setStatus] = useState("All");
  const [cat, setCat] = useState("All");
  const [editing, setEditing] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<any>(null);
  const [f, setF] = useState<any>({ category: "Supplies", description: "", amount: 0, date: today(), method: "CASH", note: "" });
  const [busy, setBusy] = useState(false);

  const month = today().slice(0, 7);
  const approvedMonth = expenses.filter(e => e.status === "APPROVED" && String(e.date).startsWith(month))
    .reduce((s, e) => s + e.amount, 0);
  const pending = expenses.filter(e => e.status === "PENDING");
  const filtered = expenses.filter(e =>
    (status === "All" || e.status === status.toUpperCase()) && (cat === "All" || e.category === cat));
  const canEdit = (e: any) => isApprover || (e.createdById === user?.id && e.status === "PENDING");

  const open = (e: any) => {
    setF(e ? { category: e.category, description: e.description, amount: e.amount, date: e.date, method: e.method, note: e.note || "" }
           : { category: "Supplies", description: "", amount: 0, date: today(), method: "CASH", note: "" });
    e ? setEditing(e) : setAdding(true);
  };
  const save = async () => {
    setBusy(true);
    try {
      const r = await act("saveExpense", { id: editing?.id, ...f, note: f.note || undefined });
      toast(editing ? "Expense updated" : r.status === "PENDING" ? "Expense submitted for approval" : "Expense added");
      setAdding(false); setEditing(null);
    } catch {} finally { setBusy(false); }
  };
  const review = async (e: any, st: string) => {
    try { await act("setExpenseStatus", { id: e.id, status: st }); toast("Expense " + st.toLowerCase()); } catch {}
  };

  return (
    <Page title="Expenses" sub={isApprover ? "Record and approve restaurant expenses — approved expenses count in Reports net profit" : "Submit expenses for Admin approval — approved expenses count in Reports"}
      actions={<button className={btnPrimary} onClick={() => open(null)}><span className="inline-flex items-center gap-2"><Plus size={16} /> Add Expense</span></button>}>
      <div className="grid gap-4 sm:grid-cols-3">
        {[["Approved This Month", fmtPKR(approvedMonth)], ["Pending Approval", `${pending.length} · ${fmtPKR(pending.reduce((s, e) => s + e.amount, 0))}`],
          ["Total Expenses Recorded", String(expenses.length)]].map(([k, v]) => (
          <div key={k} className={`${card} p-5`}><p className="text-xs font-bold uppercase tracking-wide opacity-60">{k}</p>
            <p className="mt-2 text-2xl font-extrabold">{v}</p></div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <Pills options={["All", "Pending", "Approved", "Rejected"]} value={status} onChange={setStatus} />
        <Pills options={["All", ...CATEGORIES]} value={cat} onChange={setCat} />
      </div>
      {filtered.length === 0 ? <div className="mt-4"><Empty title="No expenses" body="Add an expense with the Add Expense button. Cash expenses during an open shift are tracked in the Cash Register." /></div> : (
        <div className={`${card} mt-3 overflow-x-auto`}>
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-amber-900/10 dark:border-white/10 text-left text-xs uppercase tracking-wide opacity-60">
              <th className="px-4 py-3">Date</th><th className="px-4 py-3">Category</th><th className="px-4 py-3">Description</th>
              <th className="px-4 py-3">Method</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Actions</th></tr></thead>
            <tbody>{filtered.map((e: any) => (
              <tr key={e.id} className="border-b border-amber-900/5 dark:border-white/5">
                <td className="px-4 py-3 whitespace-nowrap">{e.date}</td>
                <td className="px-4 py-3 font-semibold">{e.category}</td>
                <td className="px-4 py-3">{e.description}
                  <span className="block text-xs opacity-60">by {e.createdByName}{e.approvedByName ? ` · approved by ${e.approvedByName}` : ""}{e.note ? ` · ${e.note}` : ""}</span></td>
                <td className="px-4 py-3">{e.method}</td>
                <td className="px-4 py-3 font-bold">{fmtPKR(e.amount)}</td>
                <td className="px-4 py-3"><Pill value={e.status} /></td>
                <td className="px-4 py-3"><div className="flex justify-end gap-1">
                  {isApprover && e.status === "PENDING" && <>
                    <button className="rounded-lg bg-emerald-600 text-white px-2.5 py-1.5 text-xs font-bold inline-flex items-center gap-1" onClick={() => review(e, "APPROVED")}><Check size={13} /> Approve</button>
                    <button className="rounded-lg bg-red-600 text-white px-2.5 py-1.5 text-xs font-bold inline-flex items-center gap-1" onClick={() => review(e, "REJECTED")}><X size={13} /> Reject</button>
                  </>}
                  {canEdit(e) && <button className="rounded-lg p-2 hover:bg-amber-50 dark:hover:bg-white/10" onClick={() => open(e)} aria-label="Edit"><Pencil size={15} /></button>}
                  {canEdit(e) && <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => setDeleting(e)} aria-label="Delete"><Trash2 size={15} /></button>}
                </div></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {(adding || editing) && (
        <Modal title={editing ? "Edit Expense" : "Add Expense"} onClose={() => { setAdding(false); setEditing(null); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className={label}>Category</label>
              <select value={f.category} onChange={e => setF({ ...f, category: e.target.value })} className={input}>
                {CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></div>
            <div><label className={label}>Date</label>
              <input type="date" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} className={input} /></div>
            <div className="sm:col-span-2"><label className={label}>Description *</label>
              <input value={f.description} onChange={e => setF({ ...f, description: e.target.value })} placeholder="e.g. Monthly shop rent" className={input} /></div>
            <div><label className={label}>Amount</label>
              <input type="number" min={0} value={f.amount} onChange={e => setF({ ...f, amount: Number(e.target.value) })} className={input} /></div>
            <div><label className={label}>Payment Method</label>
              <select value={f.method} onChange={e => setF({ ...f, method: e.target.value })} className={input}>
                {["CASH", "CARD", "BANK", "OTHER"].map(m => <option key={m}>{m}</option>)}</select></div>
            <div className="sm:col-span-2"><label className={label}>Note (optional)</label>
              <input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} className={input} /></div>
          </div>
          {!isApprover && !editing && <p className="mt-3 text-xs opacity-70">This expense will be sent to Admin / Super Admin for approval before it counts in reports.</p>}
          {f.method === "CASH" && <p className="mt-1 text-xs opacity-70">Paid in cash: if a shift is open, this is deducted from the expected drawer cash once approved.</p>}
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => { setAdding(false); setEditing(null); }}>Cancel</button>
            <button disabled={busy || !f.description.trim() || f.amount <= 0 || !f.date} className={btnPrimary} onClick={save}>
              {busy ? "Saving…" : editing ? "Save" : isApprover ? "Add Expense" : "Submit for Approval"}</button>
          </div>
        </Modal>
      )}
      {deleting && <Confirm title="Delete this expense?" body={`${deleting.category} — ${deleting.description} (${fmtPKR(deleting.amount)}). This cannot be undone.`}
        confirmLabel="Delete" onCancel={() => setDeleting(null)}
        onConfirm={async () => { await act("deleteExpense", { id: deleting.id }); toast("Expense deleted"); setDeleting(null); }} />}
    </Page>
  );
}
export default function ExpensesPage() { return <Expenses />; }
