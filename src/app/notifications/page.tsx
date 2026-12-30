"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import Wrap from "@/components/wrap";
import { useApp } from "@/lib/client";
import { Page, card, Empty, btnGhost } from "@/components/ui";
import AnimatedList, { AnimatedItem } from "@/components/reactbits/AnimatedList";
import { Bell, ReceiptText, Boxes, CreditCard, Armchair } from "lucide-react";
const icons: Record<string, any> = { ORDER: ReceiptText, STOCK: Boxes, PAYMENT: CreditCard, TABLE: Armchair };
function Notifications() {
  const { data, act, toast } = useApp();
  const list = data?.notifications || [];
  const unread = list.filter((n: any) => !n.isRead).length;
  return (
    <Page title="Notifications" sub={`${unread} unread · new orders, ready orders, payments, low stock`}
      actions={unread > 0 ? <button className={btnGhost} onClick={async () => { try { await act("markNotificationsRead"); toast("All notifications marked read"); } catch {} }}>Mark all read</button> : undefined}>
      {list.length === 0 ? <Empty title="No notifications" body="Events like new orders and low stock will appear here." /> : (
        <AnimatedList>{list.map((n: any, i: number) => { const Icon = icons[n.type] || Bell; return (
          <AnimatedItem key={n.id} index={i}>
            <div className={`${card} flex gap-3 p-4 ${!n.isRead ? "ring-1 ring-amber-400" : "opacity-75"}`}>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300"><Icon size={18} /></span>
              <div className="min-w-0 flex-1"><p className="font-bold text-sm">{n.title}</p><p className="text-sm opacity-70">{n.body}</p>
                <p className="mt-0.5 text-xs opacity-50">{new Date(n.createdAt).toLocaleString("en-GB")}</p></div>
              {!n.isRead && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />}
            </div>
          </AnimatedItem>); })}</AnimatedList>
      )}
    </Page>
  );
}
export default function NotificationsPage() { return <Wrap><Notifications /></Wrap>; }
