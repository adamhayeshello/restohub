"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import Wrap from "@/components/wrap";
import { useApp } from "@/lib/client";
import { Page, card, input, label, btnPrimary } from "@/components/ui";
import { useEffect, useState } from "react";
import QRCode from "qrcode";

function Settings() {
  const { data, act, toast, dark, setDark } = useApp();
  const [f, setF] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState("");
  useEffect(() => { if (data?.setting && !f) setF({ ...data.setting }); }, [data, f]);
  useEffect(() => { QRCode.toDataURL(window.location.origin + "/order", { width: 180 }).then(setQr).catch(() => {}); }, [data]);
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
            <label className="flex items-center gap-3 rounded-2xl bg-amber-50 dark:bg-white/5 p-4 text-sm font-semibold">
              <input type="checkbox" checked={dark} onChange={e => setDark(e.target.checked)} className="h-5 w-5 accent-amber-600" /> Dark Mode</label>
          </div>
          <button disabled={busy} className={`${btnPrimary} mt-5`} onClick={async () => {
            setBusy(true);
            try { await act("saveSettings", { restaurantName: f.restaurantName, currency: f.currency, taxEnabled: f.taxEnabled, taxRate: f.taxRate, serviceChargeRate: f.serviceChargeRate, receiptFooter: f.receiptFooter, orderPrefix: f.orderPrefix }); toast("Settings saved"); }
            catch {} finally { setBusy(false); }
          }}>{busy ? "Saving…" : "Save Settings"}</button>
          <p className="mt-4 text-xs opacity-60">Order numbers look like {f.orderPrefix}-YYYYMMDD-0001 · Tax default is OFF; turn it on here when needed.</p>
        </div>
        <div className={`${card} h-fit p-6 text-center`}>
          <h2 className="font-bold">Table / Menu QR</h2>
          <p className="mb-3 text-xs opacity-60">Scan to open the live customer order page.</p>
          {qr ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={qr} alt="Menu QR code" className="mx-auto rounded-2xl border border-amber-900/10" width={180} height={180} /> : <div className="mx-auto h-[180px] w-[180px] animate-pulse rounded-2xl bg-amber-900/10" />}
          <p className="mt-3 text-sm font-semibold">{f.restaurantName}</p>
          <a href="/order" target="_blank" className="mt-1 inline-block text-sm font-semibold text-amber-700 dark:text-amber-300">Open order page →</a>
        </div>
      </div>
    </Page>
  );
}
export default function SettingsPage() { return <Wrap><Settings /></Wrap>; }
