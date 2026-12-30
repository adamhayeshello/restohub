"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useApp } from "@/lib/client";
import { Page, card, input, label, btnPrimary, btnGhost } from "@/components/ui";
import { useEffect, useState } from "react";
import QRCode from "qrcode";

function Settings() {
  const { data, act, toast, dark, setDark } = useApp();
  const [f, setF] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState("");
  const [importBusy, setImportBusy] = useState(false);
  const isSuper = !!data?.user?.isSuperAdmin;
  const audit = data?.activity || [];
  const exportBackup = async () => {
    const r = await fetch("/api/backup", { cache: "no-store" });
    if (!r.ok) { toast("Backup export failed", false); return; }
    const blob = await r.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "restohub-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    a.click();
    URL.revokeObjectURL(a.href);
    toast("Backup downloaded — keep this file private, it contains login data");
  };
  const importBackup = async (file: File) => {
    let parsed: any;
    try { parsed = JSON.parse(await file.text()); } catch { toast("That file is not valid JSON", false); return; }
    if (parsed?.app !== "RestoHub" || !parsed.tables) { toast("This file is not a RestoHub backup", false); return; }
    const orders = Array.isArray(parsed.tables.order) ? parsed.tables.order.length : 0;
    if (!window.confirm(`Restore backup from ${parsed.exportedAt || "unknown date"} (${orders} orders)?\n\nThis REPLACES all current data (menu, orders, customers, staff, settings). This cannot be undone. Download a fresh backup first if unsure.`)) return;
    setImportBusy(true);
    try {
      const r = await fetch("/api/backup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...parsed, confirm: true }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Restore failed");
      toast("Backup restored — reloading data");
      window.location.reload();
    } catch (e) { toast(e instanceof Error ? e.message : "Restore failed", false); }
    finally { setImportBusy(false); }
  };
  useEffect(() => { if (data?.setting && !f) setF({ ...data.setting }); }, [data, f]);
  useEffect(() => { QRCode.toDataURL(window.location.origin + "/", { width: 180 }).then(setQr).catch(() => {}); }, [data]);
  if (!f) return <Page title="Settings"><div className="h-64 animate-pulse rounded-2xl bg-amber-900/10" /></Page>;
  const set = (k: string, v: any) => setF((s: any) => ({ ...s, [k]: v }));
  return (
    <Page title="Settings" sub="Restaurant profile, tax, receipt and order numbering · changes apply to new orders">
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className={`${card} p-6`}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className={label}>Restaurant Name</label><input value={f.restaurantName} onChange={e => set("restaurantName", e.target.value)} className={input} /></div>
            <div><label className={label}>Currency</label><select value={f.currency} onChange={e => set("currency", e.target.value)} className={input}>
              <option>PKR</option><option>USD</option><option>GBP</option><option>AED</option></select></div>
            <label className="flex items-center gap-3 rounded-2xl bg-amber-50 dark:bg-white/5 p-4 text-sm font-semibold">
              <input type="checkbox" checked={f.taxEnabled} onChange={e => set("taxEnabled", e.target.checked)} className="h-5 w-5 accent-amber-600" />
              Enable Tax {f.taxEnabled ? `(${f.taxRate}%)` : "(off)"}</label>
            <div><label className={label}>Tax Rate %</label><input type="number" min={0} max={100} value={f.taxRate} disabled={!f.taxEnabled} onChange={e => set("taxRate", Number(e.target.value))} className={input} /></div>
            <div><label className={label}>Service Charge %</label><input type="number" min={0} max={100} value={f.serviceChargeRate} onChange={e => set("serviceChargeRate", Number(e.target.value))} className={input} /></div>
            <div><label className={label}>Order Number Prefix</label><input value={f.orderPrefix} maxLength={6} onChange={e => set("orderPrefix", e.target.value.toUpperCase())} className={input} /></div>
            <div className="sm:col-span-2"><label className={label}>Receipt Footer</label><input value={f.receiptFooter} onChange={e => set("receiptFooter", e.target.value)} className={input} /></div>
            <div><label className={label}>When recipe stock is not enough</label>
              <select value={f.stockPolicy || "WARN"} onChange={e => set("stockPolicy", e.target.value)} className={input}>
                <option value="WARN">Warn only — order still placed, staff notified</option>
                <option value="BLOCK">Block the order until stock is added</option>
              </select></div>
            <label className="flex items-center gap-3 rounded-2xl bg-amber-50 dark:bg-white/5 p-4 text-sm font-semibold">
              <input type="checkbox" checked={dark} onChange={e => setDark(e.target.checked)} className="h-5 w-5 accent-amber-600" /> Dark Mode</label>
          </div>
          <button disabled={busy} className={`${btnPrimary} mt-5`} onClick={async () => {
            setBusy(true);
            try { await act("saveSettings", { restaurantName: f.restaurantName, currency: f.currency, taxEnabled: f.taxEnabled, taxRate: f.taxRate, serviceChargeRate: f.serviceChargeRate, receiptFooter: f.receiptFooter, orderPrefix: f.orderPrefix, stockPolicy: f.stockPolicy || "WARN" }); toast("Settings saved"); }
            catch {} finally { setBusy(false); }
          }}>{busy ? "Saving…" : "Save Settings"}</button>
          <p className="mt-4 text-xs opacity-60">Order numbers look like {f.orderPrefix}-1001 · Tax default is OFF; turn it on here when needed.</p>
        </div>
        <div className={`${card} h-fit p-6 text-center`}>
          <h2 className="font-bold">Table / Menu QR</h2>
          <p className="mb-3 text-xs opacity-60">Scan to open the live customer order page.</p>
          {qr ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={qr} alt="Menu QR code" className="mx-auto rounded-2xl border border-amber-900/10" width={180} height={180} /> : <div className="mx-auto h-[180px] w-[180px] animate-pulse rounded-2xl bg-amber-900/10" />}
          <p className="mt-3 text-sm font-semibold">{f.restaurantName}</p>
          <a href="/" target="_blank" className="mt-1 inline-block text-sm font-semibold text-amber-700 dark:text-amber-300">Open order page →</a>
        </div>
      </div>
      {isSuper && (
        <div className={`${card} mt-4 p-6`}>
          <h2 className="font-bold">Backup &amp; Restore</h2>
          <p className="mt-1 text-sm opacity-70">Download a full JSON backup of all data (menu, orders, customers, staff, settings), or restore from a previous backup file. A daily snapshot is also saved automatically on the server (last 7 kept). Keep backup files private — they contain login data.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button className={btnPrimary} onClick={exportBackup}>Download Backup (JSON)</button>
            <label className={`${btnGhost} cursor-pointer`}>
              {importBusy ? "Restoring…" : "Restore from Backup…"}
              <input type="file" accept="application/json,.json" className="hidden" disabled={importBusy}
                onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) importBackup(file); }} />
            </label>
          </div>
        </div>
      )}
      <div className={`${card} mt-4 p-6`}>
        <h2 className="font-bold">Audit Log</h2>
        <p className="mt-1 text-sm opacity-70">Last {audit.length} recorded actions — price changes, discounts, refunds, role changes, settings and backups, with who did them.</p>
        {audit.length === 0 ? <p className="mt-3 text-sm opacity-60">No activity recorded yet.</p> : (
          <div className="mt-3 max-h-96 overflow-y-auto">
            {audit.map((a: any) => (
              <div key={a.id} className="flex flex-wrap items-baseline gap-x-3 border-b border-amber-900/5 dark:border-white/5 py-2 text-sm last:border-0">
                <span className="rounded-full bg-amber-100 dark:bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-200">{a.action}</span>
                <span className="min-w-0 flex-1">{a.detail}</span>
                <span className="text-xs opacity-50">{a.actorName || "System"} · {new Date(a.createdAt).toLocaleString("en-GB")}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Page>
  );
}
export default function SettingsPage() { return <Settings />; }
