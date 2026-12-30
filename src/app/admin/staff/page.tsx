"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import Wrap from "@/components/wrap";
import { useApp } from "@/lib/client";
import { Page, card, Empty, Modal, Confirm, input, label, btnPrimary, btnGhost, Pill } from "@/components/ui";
import { MODULES, SENSITIVE_ACTIONS, ALL_PERMISSIONS } from "@/lib/permissions";
import { useState } from "react";
import { Plus, Pencil, Trash2, ShieldCheck, Lock } from "lucide-react";

function RolesSection() {
  const { data, act, toast } = useApp();
  const [editing, setEditing] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<any>(null);
  const [f, setF] = useState<any>({ name: "", description: "", modules: [] as string[], actions: [] as string[] });
  const isSuper = !!data?.user?.isSuperAdmin;
  const roles = data?.roles || [];
  const users = data?.users || [];
  const open = (r: any) => {
    setF(r ? { name: r.name, description: r.description || "", modules: [...(r.permissions?.modules || [])], actions: [...(r.permissions?.actions || [])] }
           : { name: "", description: "", modules: ["dashboard", "notifications"], actions: [] });
    r ? setEditing(r) : setAdding(true);
  };
  const toggle = (kind: "modules" | "actions", key: string) =>
    setF((s: any) => ({ ...s, [kind]: s[kind].includes(key) ? s[kind].filter((x: string) => x !== key) : [...s[kind], key] }));
  const save = async () => {
    try {
      await act("saveRole", { id: editing?.id, name: f.name, description: f.description, permissions: { modules: f.modules, actions: f.actions } });
      toast("Role saved"); setAdding(false); setEditing(null);
    } catch {}
  };
  return (
    <section className="mt-8">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2"><ShieldCheck size={19} className="text-amber-700" /> Roles &amp; Permissions</h2>
          <p className="text-sm text-stone-500 dark:text-amber-200/60">Control exactly which screens and sensitive actions each role can use. {isSuper ? "" : "Only Super Admin can change roles."}</p>
        </div>
        {isSuper && <button className={btnPrimary} onClick={() => open(null)}><span className="inline-flex items-center gap-2"><Plus size={16} /> New Role</span></button>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {roles.map((r: any) => {
          const perms = r.key === "SUPER_ADMIN" ? ALL_PERMISSIONS : (r.permissions || { modules: [], actions: [] });
          const assigned = users.filter((u: any) => u.roleId === r.id).length;
          return (
            <div key={r.id} className={`${card} p-4`}>
              <div className="flex items-start justify-between gap-2">
                <p className="font-bold flex items-center gap-1.5">{r.name}{r.key === "SUPER_ADMIN" && <Lock size={14} className="text-amber-700" />}</p>
                {r.isSystem && <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[11px] font-bold">System</span>}
              </div>
              <p className="mt-1 text-xs opacity-70 min-h-8">{r.description || "Custom role"}</p>
              <p className="mt-2 text-xs"><b>{perms.modules.length}</b> screens · <b>{perms.actions.length}</b> sensitive actions</p>
              <p className="text-xs opacity-70">{assigned} login account{assigned === 1 ? "" : "s"} assigned</p>
              <div className="mt-2 flex flex-wrap gap-1">
                {MODULES.filter(m => perms.modules.includes(m.key)).slice(0, 6).map(m => (
                  <span key={m.key} className="rounded-full bg-stone-100 dark:bg-white/10 px-2 py-0.5 text-[11px]">{m.label}</span>))}
                {perms.modules.length > 6 && <span className="rounded-full bg-stone-100 dark:bg-white/10 px-2 py-0.5 text-[11px]">+{perms.modules.length - 6} more</span>}
              </div>
              {isSuper && r.key !== "SUPER_ADMIN" && (
                <div className="mt-3 flex justify-end gap-1">
                  <button className="rounded-lg p-2 hover:bg-amber-50 dark:hover:bg-white/10" onClick={() => open(r)} aria-label="Edit role"><Pencil size={15} /></button>
                  {!r.isSystem && <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => setDeleting(r)} aria-label="Delete role"><Trash2 size={15} /></button>}
                </div>
              )}
              {r.key === "SUPER_ADMIN" && <p className="mt-3 text-xs font-semibold text-amber-700 dark:text-amber-300">Full access — cannot be restricted or deleted.</p>}
            </div>
          );
        })}
      </div>
      {(adding || editing) && (
        <Modal wide title={editing ? "Edit Role — " + editing.name : "New Role"} onClose={() => { setAdding(false); setEditing(null); }}>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className={label}>Role name *</label><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="e.g. Waiter, Accountant" className={input} /></div>
              <div><label className={label}>Description</label><input value={f.description} onChange={e => setF({ ...f, description: e.target.value })} placeholder="What this role does" className={input} /></div>
            </div>
            <div>
              <p className={label}>Screens this role can open</p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {MODULES.map(m => (
                  <label key={m.key} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition ${f.modules.includes(m.key) ? "border-amber-600 bg-amber-50 dark:bg-amber-900/20" : "border-amber-900/10 dark:border-white/10"}`}>
                    <input type="checkbox" checked={f.modules.includes(m.key)} onChange={() => toggle("modules", m.key)} className="h-4 w-4 accent-amber-700" />
                    {m.label}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <p className={label}>Sensitive actions</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {SENSITIVE_ACTIONS.map(a => (
                  <label key={a.key} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition ${f.actions.includes(a.key) ? "border-red-400 bg-red-50 dark:bg-red-900/20" : "border-amber-900/10 dark:border-white/10"}`}>
                    <input type="checkbox" checked={f.actions.includes(a.key)} onChange={() => toggle("actions", a.key)} className="h-4 w-4 accent-red-600" />
                    {a.label}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs opacity-60">Roles management itself is always Super Admin only. Changes apply to signed-in users immediately.</p>
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => { setAdding(false); setEditing(null); }}>Cancel</button>
            <button disabled={!f.name.trim()} className={btnPrimary} onClick={save}>Save Role</button>
          </div>
        </Modal>
      )}
      {deleting && <Confirm title={"Delete role " + deleting.name + "?"} body="Staff with this role will lose their assigned role. Login accounts must be reassigned first."
        confirmLabel="Delete" onCancel={() => setDeleting(null)}
        onConfirm={async () => { try { await act("deleteRole", { id: deleting.id }); toast("Role deleted"); } catch {} setDeleting(null); }} />}
    </section>
  );
}

function Staff() {
  const { data, act, toast } = useApp();
  const [editing, setEditing] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<any>(null);
  const roles = data?.roles || [];
  const users = data?.users || [];
  const [f, setF] = useState<any>({ name: "", roleId: "", phone: "", status: "ACTIVE", email: "", password: "" });
  const open = (s: any) => {
    const acct = s?.userId ? users.find((u: any) => u.id === s.userId) : null;
    setF(s ? { name: s.name, roleId: s.roleId || "", phone: s.phone || "", status: s.status, email: acct?.email || s.email || "", password: "" }
           : { name: "", roleId: roles.find((r: any) => r.key === "CASHIER")?.id || "", phone: "", status: "ACTIVE", email: "", password: "" });
    s ? setEditing(s) : setAdding(true);
  };
  const roleName = (s: any) => roles.find((r: any) => r.id === s.roleId)?.name || s.role || "Staff";
  return (
    <Page title="Staff" sub="Team, login accounts and role-based access"
      actions={<button className={btnPrimary} onClick={() => open(null)}><span className="inline-flex items-center gap-2"><Plus size={16} /> Add Staff</span></button>}>
      {(data?.staff || []).length === 0 ? <Empty title="No staff yet" body="Add your team members and assign each one a role." /> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {(data?.staff || []).map((s: any) => (
            <div key={s.id} className={`${card} p-4 ${s.status !== "ACTIVE" ? "opacity-60" : ""}`}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-amber-600 font-bold text-white">{s.name.split(" ").map((w: string) => w[0]).slice(0, 2).join("")}</span>
                  <div><p className="font-bold">{s.name}</p><p className="text-xs uppercase tracking-wide opacity-60">{roleName(s)}</p></div>
                </div><Pill value={s.status} />
              </div>
              <p className="mt-2 text-sm opacity-70">{s.phone || "No phone"}{s.email ? " · " + s.email : s.userId ? " · login linked" : ""}</p>
              <div className="mt-2 flex justify-end gap-1">
                <button className="rounded-lg p-2 hover:bg-amber-50 dark:hover:bg-white/10" onClick={() => open(s)} aria-label="Edit"><Pencil size={15} /></button>
                <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => setDeleting(s)} aria-label="Deactivate"><Trash2 size={15} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      <RolesSection />
      {(adding || editing) && (
        <Modal title={editing ? "Edit Staff" : "Add Staff"} onClose={() => { setAdding(false); setEditing(null); }}>
          <div className="space-y-3">
            <div><label className={label}>Name *</label><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} className={input} /></div>
            <div><label className={label}>Role</label><select value={f.roleId} onChange={e => setF({ ...f, roleId: e.target.value })} className={input}>
              <option value="">No role</option>
              {roles.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
            <div><label className={label}>Phone</label><input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} className={input} /></div>
            <div><label className={label}>Status</label><select value={f.status} onChange={e => setF({ ...f, status: e.target.value })} className={input}>
              <option>ACTIVE</option><option>INACTIVE</option></select></div>
            <div className="rounded-2xl border border-amber-900/10 dark:border-white/10 p-3 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wide opacity-60">Login account (optional)</p>
              <div><label className={label}>Login email</label><input value={f.email} onChange={e => setF({ ...f, email: e.target.value })} placeholder="name@restohub.local" autoComplete="off" className={input} /></div>
              <div><label className={label}>{editing ? "New password (leave blank to keep)" : "Login password"}</label>
                <input type="password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} autoComplete="new-password" className={input} /></div>
              <p className="text-xs opacity-60">With an email + password this staff member can sign in at /admin with the role above.</p>
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => { setAdding(false); setEditing(null); }}>Cancel</button>
            <button disabled={!f.name.trim()} className={btnPrimary} onClick={async () => { try { await act("saveStaff", { id: editing?.id, name: f.name, roleId: f.roleId || null, phone: f.phone, status: f.status, email: f.email || undefined, password: f.password || undefined }); toast("Staff saved"); setAdding(false); setEditing(null); } catch {} }}>Save</button>
          </div>
        </Modal>
      )}
      {deleting && <Confirm title={"Deactivate " + deleting.name + "?"} body="This staff member will be marked inactive and their login disabled." confirmLabel="Deactivate"
        onCancel={() => setDeleting(null)} onConfirm={async () => { await act("deleteStaff", { id: deleting.id }); toast("Staff deactivated"); setDeleting(null); }} />}
    </Page>
  );
}
export default function StaffPage() { return <Wrap><Staff /></Wrap>; }
