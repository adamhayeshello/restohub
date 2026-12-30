"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useApp, inBranch } from "@/lib/client";
import { Page, card, Pill, Pills, Empty } from "@/components/ui";
import { OrderDetail, DeliveryControls } from "@/components/orderbits";
import { fmtPKR } from "@/lib/utils";
import { paymentLabel } from "@/lib/features";
import { useState } from "react";
import { Bike, MapPin, Phone } from "lucide-react";

function Delivery() {
  const { data, branchId } = useApp();
  const [filter, setFilter] = useState("Active");
  const [selected, setSelected] = useState<any>(null);
  const mainId = (data?.branches || []).find((b: any) => b.isMain)?.id;
  const orders = (data?.orders || [])
    .filter((o: any) => o.channel === "DELIVERY" && inBranch(o, branchId, mainId))
    .filter((o: any) => filter === "All" ? true
      : filter === "Active" ? o.status !== "CANCELLED" && (o.deliveryStatus || "PENDING") !== "DELIVERED"
      : (o.deliveryStatus || "PENDING") === filter.toUpperCase().replace(/ /g, "_"));
  const active = (data?.orders || []).filter((o: any) => o.channel === "DELIVERY" && o.status !== "CANCELLED" && (o.deliveryStatus || "PENDING") !== "DELIVERED").length;
  return (
    <Page title="Delivery" sub={`Rider assignment and delivery flow · ${active} active · charge ${fmtPKR(data?.setting?.deliveryCharge ?? 150)}${data?.setting?.deliveryFreeAbove ? `, free above ${fmtPKR(data.setting.deliveryFreeAbove)}` : ""} (Settings)`}>
      <div className="mb-3">
        <Pills options={["Active", "Pending", "Assigned", "Out for delivery", "Delivered", "All"]} value={filter} onChange={setFilter} />
      </div>
      {orders.length === 0 ? <Empty title="No delivery orders" body="Delivery orders from the order page and POS appear here for rider assignment." /> : (
        <div className="space-y-3">
          {orders.map((o: any) => (
            <div key={o.id} className={`${card} p-4`}>
              <div className="flex flex-wrap items-center gap-3">
                <button onClick={() => setSelected(o)} className="min-w-0 flex-1 text-left">
                  <p className="font-bold">{o.number} <span className="ml-1 text-xs font-medium opacity-60">{new Date(o.createdAt).toLocaleString("en-GB")}</span></p>
                  <p className="truncate text-sm opacity-70">{o.items.map((it: any) => `${it.quantity}× ${it.nameSnapshot}`).join(", ")}</p>
                </button>
                <Pill value={o.status} /><Pill value={o.deliveryStatus || "PENDING"} /><Pill value={o.paymentStatus} />
                <div className="text-right"><b>{fmtPKR(o.total)}</b>
                  <p className="text-xs opacity-60">incl. delivery {fmtPKR(o.deliveryCharge || 0)} · {paymentLabel(o.paymentMethod)}</p></div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <span className="inline-flex items-center gap-1.5"><MapPin size={15} className="opacity-60" />{o.deliveryAddress || "No address recorded"}</span>
                {o.customer && <span className="inline-flex items-center gap-1.5"><Phone size={15} className="opacity-60" />{o.customer.name}{o.customer.phone ? " · " + o.customer.phone : ""}</span>}
                {o.riderName && <span className="inline-flex items-center gap-1.5 font-semibold"><Bike size={15} />{o.riderName}</span>}
              </div>
              <div className="mt-3"><DeliveryControls order={o} /></div>
            </div>
          ))}
        </div>
      )}
      {selected && <OrderDetail order={selected} onClose={() => setSelected(null)} />}
    </Page>
  );
}
export default function DeliveryPage() { return <Delivery />; }
