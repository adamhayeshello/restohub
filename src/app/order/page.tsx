"use client";
import { useCallback, useEffect, useMemo, useState } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { currencySymbol } from "@/lib/currency";
let activeCurrency = "PKR";
const rs = (n: number) => currencySymbol(activeCurrency) + Math.round(n).toLocaleString();
// Safe JSON: empty/non-JSON responses never surface raw parse errors
async function safeJson(r: Response): Promise<any> { const t = await r.text().catch(() => ""); if (!t) return {}; try { return JSON.parse(t); } catch { return {}; } }

const STR = {
  en: {
    orderOnline: "ORDER ONLINE", tagline: "Fresh from our kitchen — dine in, takeaway or delivery.",
    search: "Search dishes…", all: "All", add: "Add +", yourOrder: "Your order",
    cartEmpty: "Your cart is empty — add something delicious.", subtotal: "Subtotal", tax: "Tax",
    service: "Service charge", deliveryCharge: "Delivery charge", free: "FREE", total: "Total",
    freeAbove: "free above", dineIn: "Dine in", takeaway: "Takeaway", delivery: "Delivery",
    name: "Your name", phone: "Phone number", selectTable: "Select your table",
    address: "Delivery address", note: "Note (optional) — less spicy, extra cheese…",
    placeOrder: "Place order", placing: "Placing order…",
    recent: "Recent orders", open: "Open", close: "Close", active: "active",
    yourOrderTag: "Your order", noActive: "No active orders right now.",
    reserve: "Reserve a Table", payment: "Payment method", promo: "Promo code (optional)",
    apply: "Apply", points: "Loyalty points", redeem: "Redeem points",
    menuSetup: "Menu is being set up", noItems: "No items match your search.",
    payNote: "Manual verification — pay to the account shown, staff confirm your payment. No card details are stored.",
    txn: "Transaction ID (after paying)", discount: "Discount",
    loading: "Loading menu…", darkMode: "Dark mode", lightMode: "Light mode",
    noDishes: "No dishes are available yet — please check back soon.",
    noCategory: "No items in this category right now.",
    min: "min", each: "each", table: "Table", seats: "seats", busy: "BUSY — add order", busyShort: "BUSY",
    noTables: "No tables set up yet — choose takeaway or delivery.",
    removeOne: "Remove one", addOne: "Add one", removeItem: "Remove", remove: "Remove",
    liveNote: "This page updates live as the kitchen works on your order.",
    anotherOrder: "Place another order", paymentLabel: "Payment",
    promoInvalid: "Promo code not valid.",
    loyaltyCode: "Loyalty code", checkPoints: "Check points", checking: "Checking…",
    loyaltyHint: "Enter your phone number and loyalty code to see and redeem points.",
    loyaltyNeedBoth: "Enter phone number and loyalty code first.",
    loyaltyInvalid: "Loyalty code not valid for this phone number.",
    pointsBalance: "points available",
    orderFailed: "Order could not be placed — please try again.",
    editOrder: "Edit order", edit: "Edit",
    editItemsHint: "Change items, table or note — total and kitchen update live.",
    editLockedHint: "Kitchen has started preparing — only table and note can be changed.",
    addAnother: "Add another item…", newSubtotal: "New subtotal",
    alreadyPaid: "Already paid", alreadyPaidNote: "balance or overpaid amount will show after saving.",
    noteLabel: "Note", notePlaceholder: "Less spicy, extra cheese…",
    cancel: "Cancel", saveChanges: "Save changes", saving: "Saving…",
    saveFailed: "Could not save changes.", atLeastOne: "Order must have at least one item.",
    reserveHint: "Send a request — staff confirm your table in Reservations. The slot is held for 90 minutes.",
    guests: "Guests", date: "Date", time: "Time", sending: "Sending…",
    reserveFailed: "Reservation failed — please try again.",
    reserveOk: (table: string, date: string, time: string) => `Request received — Table ${table}, ${date} at ${time}. Staff will confirm shortly.`,
    pinnedNote: "Every punched order pins here and stays until it is complete.",
    readyIn: "Ready in", completesIn: "Completes in", by: "by",
    prep: "prep", queue: "queue", paidAuto: "Paid ✓ auto-completes", paymentPending: "Payment pending",
    completing: "Completing…", awaitingPayment: "Time complete — awaiting payment. Please pay at the counter.",
    expiresIn: "Expires in", overpaid: "Overpaid", refundNote: "refund/adjust at counter",
    balanceDue: "Balance due", closeRecent: "Close recent orders",
    verifyPending: "Payment verification: pending staff confirmation",
    verifyVerified: "Payment verified ✓", verifyRejected: "Payment verification rejected — please contact staff",
    staffLogin: "Staff login", poweredBy: "Powered by RestoHub",
    status: { CONFIRMED: "Order received — kitchen queue", PREPARING: "Being prepared in the kitchen", READY: "Ready! Please collect / it is on its way to your table", SERVED: "Served", COMPLETED: "Completed — thank you!", CANCELLED: "Cancelled", PENDING: "Pending" } as Record<string, string>,
    tableStatus: { AVAILABLE: "available", OCCUPIED: "occupied", CLEANING: "cleaning", RESERVED: "reserved" } as Record<string, string>,
    payStatus: { UNPAID: "UNPAID", PAID: "PAID", PARTIAL: "PARTIALLY PAID" } as Record<string, string>,
  },
  ur: {
    orderOnline: "آن لائن آرڈر", tagline: "تازہ کھانا — یہاں کھائیں، لے جائیں یا ڈیلیوری منگوائیں۔",
    search: "کھانا تلاش کریں…", all: "تمام", add: "شامل کریں +", yourOrder: "آپ کا آرڈر",
    cartEmpty: "آپ کی ٹوکری خالی ہے — کچھ مزیدار شامل کریں۔", subtotal: "ذیلی کل", tax: "ٹیکس",
    service: "سروس چارج", deliveryCharge: "ڈیلیوری چارج", free: "مفت", total: "کل رقم",
    freeAbove: "مفت اس سے اوپر", dineIn: "یہاں کھائیں", takeaway: "لے جائیں", delivery: "ڈیلیوری",
    name: "آپ کا نام", phone: "فون نمبر", selectTable: "اپنی میز منتخب کریں",
    address: "ڈیلیوری کا پتہ", note: "نوٹ (اختیاری) — کم مرچ، زیادہ چیز…",
    placeOrder: "آرڈر کریں", placing: "آرڈر ہو رہا ہے…",
    recent: "حالیہ آرڈرز", open: "کھولیں", close: "بند کریں", active: "فعال",
    yourOrderTag: "آپ کا آرڈر", noActive: "ابھی کوئی فعال آرڈر نہیں۔",
    reserve: "میز بک کریں", payment: "ادائیگی کا طریقہ", promo: "پرومو کوڈ (اختیاری)",
    apply: "لگائیں", points: "لائلٹی پوائنٹس", redeem: "پوائنٹس استعمال کریں",
    menuSetup: "مینو تیار ہو رہا ہے", noItems: "تلاش سے کوئی چیز نہیں ملی۔",
    payNote: "دستی تصدیق — دکھائے گئے اکاؤنٹ میں ادائیگی کریں، عملہ تصدیق کرے گا۔ کارڈ کی تفصیل محفوظ نہیں ہوتی۔",
    txn: "ٹرانزیکشن آئی ڈی (ادائیگی کے بعد)", discount: "رعایت",
    loading: "مینو لوڈ ہو رہا ہے…", darkMode: "ڈارک موڈ", lightMode: "لائٹ موڈ",
    noDishes: "ابھی کوئی کھانا دستیاب نہیں — براہ کرم بعد میں دیکھیں۔",
    noCategory: "اس قسم میں ابھی کوئی چیز نہیں۔",
    min: "منٹ", each: "فی عدد", table: "میز", seats: "نشستیں", busy: "مصروف — آرڈر شامل کریں", busyShort: "مصروف",
    noTables: "ابھی کوئی میز نہیں — لے جانے یا ڈیلیوری کا انتخاب کریں۔",
    removeOne: "ایک کم کریں", addOne: "ایک بڑھائیں", removeItem: "ہٹائیں", remove: "ہٹائیں",
    liveNote: "یہ صفحہ کچن کے کام کے ساتھ خود بخود اپڈیٹ ہوتا ہے۔",
    anotherOrder: "ایک اور آرڈر کریں", paymentLabel: "ادائیگی",
    promoInvalid: "پرومو کوڈ درست نہیں۔",
    loyaltyCode: "لائلٹی کوڈ", checkPoints: "پوائنٹس دیکھیں", checking: "جانچ ہو رہی ہے…",
    loyaltyHint: "پوائنٹس دیکھنے اور استعمال کرنے کے لیے فون نمبر اور لائلٹی کوڈ لکھیں۔",
    loyaltyNeedBoth: "پہلے فون نمبر اور لائلٹی کوڈ لکھیں۔",
    loyaltyInvalid: "اس فون نمبر کے لیے لائلٹی کوڈ درست نہیں۔",
    pointsBalance: "پوائنٹس دستیاب ہیں",
    orderFailed: "آرڈر نہیں ہو سکا — براہ کرم دوبارہ کوشش کریں۔",
    editOrder: "آرڈر تبدیل کریں", edit: "تبدیل کریں",
    editItemsHint: "اشیاء، میز یا نوٹ بدلیں — کل رقم اور کچن فوراً اپڈیٹ ہوگا۔",
    editLockedHint: "کچن نے تیاری شروع کر دی ہے — صرف میز اور نوٹ بدلا جا سکتا ہے۔",
    addAnother: "ایک اور چیز شامل کریں…", newSubtotal: "نئی ذیلی کل",
    alreadyPaid: "پہلے ادا شدہ", alreadyPaidNote: "باقی یا زیادہ ادا شدہ رقم محفوظ کرنے کے بعد نظر آئے گی۔",
    noteLabel: "نوٹ", notePlaceholder: "کم مرچ، زیادہ چیز…",
    cancel: "منسوخ کریں", saveChanges: "تبدیلیاں محفوظ کریں", saving: "محفوظ ہو رہا ہے…",
    saveFailed: "تبدیلیاں محفوظ نہیں ہو سکیں۔", atLeastOne: "آرڈر میں کم از کم ایک چیز ہونی چاہیے۔",
    reserveHint: "درخواست بھیجیں — عملہ ریزرویشن میں آپ کی میز کی تصدیق کرے گا۔ جگہ 90 منٹ کے لیے رکھی جاتی ہے۔",
    guests: "مہمان", date: "تاریخ", time: "وقت", sending: "بھیجا جا رہا ہے…",
    reserveFailed: "ریزرویشن نہیں ہو سکی — براہ کرم دوبارہ کوشش کریں۔",
    reserveOk: (table: string, date: string, time: string) => `درخواست موصول ہو گئی — میز ${table}، ${date} کو ${time} بجے۔ عملہ جلد تصدیق کرے گا۔`,
    pinnedNote: "ہر آرڈر یہاں لگا رہتا ہے جب تک مکمل نہ ہو جائے۔",
    readyIn: "تیار ہونے میں", completesIn: "مکمل ہونے میں", by: "بجے تک",
    prep: "تیاری", queue: "قطار", paidAuto: "ادا شدہ ✓ خود مکمل ہوگا", paymentPending: "ادائیگی باقی ہے",
    completing: "مکمل ہو رہا ہے…", awaitingPayment: "وقت مکمل — ادائیگی کا انتظار ہے۔ براہ کرم کاؤنٹر پر ادائیگی کریں۔",
    expiresIn: "ختم ہونے میں", overpaid: "زیادہ ادا شدہ", refundNote: "کاؤنٹر پر واپسی/ایڈجسٹمنٹ",
    balanceDue: "باقی رقم", closeRecent: "حالیہ آرڈرز بند کریں",
    verifyPending: "ادائیگی کی تصدیق: عملے کی تصدیق باقی ہے",
    verifyVerified: "ادائیگی کی تصدیق ہو گئی ✓", verifyRejected: "ادائیگی کی تصدیق مسترد — براہ کرم عملے سے رابطہ کریں",
    staffLogin: "عملے کا لاگ ان", poweredBy: "RestoHub کے ذریعے",
    status: { CONFIRMED: "آرڈر موصول — کچن کی قطار میں", PREPARING: "کچن میں تیار ہو رہا ہے", READY: "تیار ہے! براہ کرم لے لیں / آپ کی میز پر آ رہا ہے", SERVED: "پیش کر دیا گیا", COMPLETED: "مکمل — شکریہ!", CANCELLED: "منسوخ", PENDING: "زیر التواء" } as Record<string, string>,
    tableStatus: { AVAILABLE: "دستیاب", OCCUPIED: "مصروف", CLEANING: "صفائی ہو رہی ہے", RESERVED: "بک شدہ" } as Record<string, string>,
    payStatus: { UNPAID: "ادا نہیں ہوا", PAID: "ادا شدہ", PARTIAL: "جزوی ادا شدہ" } as Record<string, string>,
  },
};

export default function OrderPage() {
  const [data, setData] = useState<any>(null);
  const [cat, setCat] = useState("All");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [name, setName] = useState(""); const [phone, setPhone] = useState("");
  const [channel, setChannel] = useState("DINE_IN"); const [tableId, setTableId] = useState("");
  const [address, setAddress] = useState(""); const [note, setNote] = useState("");
  const [placing, setPlacing] = useState(false); const [orderKey, setOrderKey] = useState(""); const [error, setError] = useState("");
  const [placed, setPlaced] = useState<any>(null);
  const [recent, setRecent] = useState<any[]>([]); // ALL active orders pinned
  const [myIds, setMyIds] = useState<string[]>([]);
  const [editTokens, setEditTokens] = useState<Record<string, string>>({});
  const [recentOpen, setRecentOpen] = useState(false); // default OFF on all sizes; user opens when needed
  const [editing, setEditing] = useState<any>(null); // pinned order being edited
  const [editItems, setEditItems] = useState<Record<string, number>>({});
  const [editTableId, setEditTableId] = useState("");
  const [editNote, setEditNote] = useState("");
  const [addItemId, setAddItemId] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState("");
  const [, setTick] = useState(0);
  const [lang, setLang] = useState<"en" | "ur">("en");
  const t = STR[lang];
  const [search, setSearch] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [paymentReference, setPaymentReference] = useState("");
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState<any>(null); // {code, discount} | {error}
  const [pointsBalance, setPointsBalance] = useState<number | null>(null);
  const [loyaltyCode, setLoyaltyCode] = useState("");
  const [loyaltyError, setLoyaltyError] = useState("");
  const [pointsBusy, setPointsBusy] = useState(false);
  const [dark, setDark] = useState(false);
  const [redeem, setRedeem] = useState(false);
  const [reserveOpen, setReserveOpen] = useState(false);
  const [reserve, setReserve] = useState({ name: "", phone: "", tableId: "", date: "", time: "19:00", guests: 2, note: "" });
  const [reserveMsg, setReserveMsg] = useState("");
  const [reserveBusy, setReserveBusy] = useState(false);
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 30000); return () => clearInterval(t); }, []);
  // Persist language + dark mode across visits
  useEffect(() => {
    try {
      const l = localStorage.getItem("rh-lang"); if (l === "ur" || l === "en") setLang(l);
      setDark(localStorage.getItem("rh-order-dark") === "1");
    } catch { /* storage unavailable */ }
  }, []);
  const toggleLang = () => { const next = lang === "en" ? "ur" : "en"; setLang(next); try { localStorage.setItem("rh-lang", next); } catch { /* ignore */ } };
  const toggleDark = () => { const next = !dark; setDark(next); try { localStorage.setItem("rh-order-dark", next ? "1" : "0"); } catch { /* ignore */ } };

  const load = useCallback(async () => {
    try {
    const r = await fetch("/api/public", { cache: "no-store" });
    if (r.ok) { const j = await safeJson(r); if (j && j.menuItems) { activeCurrency = j.currency || "PKR"; setData(j); } }
    } catch { /* keep current menu; next poll retries */ }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Pinned Recent orders: EVERY active order (any device/POS) stays pinned until complete.
  // Only this device's own order IDs are stored (never name/phone) to tag "Your order".
  const fetchRecent = useCallback(async () => {
    // Public pinned list is MINIMAL (number/table/status/total/times, no items).
    // Full detail (items, edit, payment verification) only for this device's
    // own orders, fetched with their edit tokens: ?mine=id:token,...
    let ids: string[] = [];
    try { ids = JSON.parse(localStorage.getItem("rh-recent-orders") || "[]"); } catch { ids = []; }
    let tokens: Record<string, string> = {};
    try {
      tokens = { ...JSON.parse(localStorage.getItem("rh-edit-tokens") || "{}"),
                 ...JSON.parse(localStorage.getItem("rh_edit_tokens") || "{}") };
    } catch { tokens = {}; }
    const r = await fetch("/api/public?active=1", { cache: "no-store" });
    if (!r.ok) return;
    const j = await safeJson(r);
    const active: any[] = j.activeOrders || [];
    const activeIdSet = new Set(active.map((o: any) => o.id));
    const mine = ids.filter(id => activeIdSet.has(id));
    if (mine.length !== ids.length) { try { localStorage.setItem("rh-recent-orders", JSON.stringify(mine)); } catch { /* ignore */ } }
    const kept = Object.fromEntries(Object.entries(tokens).filter(([id]) => activeIdSet.has(id)));
    try { localStorage.setItem("rh_edit_tokens", JSON.stringify(kept)); } catch { /* ignore */ }
    setEditTokens(kept);
    setMyIds([...new Set([...mine, ...Object.keys(kept)])]);
    let merged = active;
    const pairs = Object.entries(kept);
    if (pairs.length) {
      try {
        const mineParam = pairs.map(([id, tok]) => `${id}:${tok}`).join(",");
        const mr = await fetch(`/api/public?mine=${encodeURIComponent(mineParam)}`, { cache: "no-store" });
        if (mr.ok) {
          const mj = await safeJson(mr);
          const own: any[] = mj.myOrders || mj.mine || mj.ownOrders || mj.orders || [];
          const ownById = new Map(own.map((o: any) => [o.id, o]));
          merged = active.map((o: any) => ownById.has(o.id) ? { ...o, ...ownById.get(o.id), _own: true } : o);
        }
      } catch { /* minimal list still shows; next poll retries */ }
    }
    setRecent(merged);
  }, []);
  useEffect(() => { fetchRecent(); const t = setInterval(fetchRecent, 6000); return () => clearInterval(t); }, [fetchRecent]);

  // Live order tracking after placing
  useEffect(() => {
    if (!placed?.orderId) return;
    const t = setInterval(async () => {
      const r = await fetch("/api/public?orderId=" + placed.orderId, { cache: "no-store" });
      if (r.ok) { const j = await safeJson(r); if (j.order) setPlaced((p: any) => ({ ...p, ...j.order })); }
    }, 6000);
    return () => clearInterval(t);
  }, [placed?.orderId]);

  const items = useMemo(() => (data?.menuItems || []).filter((m: any) =>
    (cat === "All" || data.categories.find((c: any) => c.id === m.categoryId)?.name === cat) &&
    (!search.trim() || m.name.toLowerCase().includes(search.trim().toLowerCase()) ||
      (m.description || "").toLowerCase().includes(search.trim().toLowerCase()))), [data, cat, search]);
  const cartLines = Object.entries(cart).filter(([, q]) => q > 0)
    .map(([id, q]) => ({ item: data?.menuItems.find((m: any) => m.id === id), q })).filter(l => l.item);
  const subtotal = cartLines.reduce((s, l) => s + l.item.price * l.q, 0);
  const promoDiscountAmt = promo?.discount ? Math.min(subtotal, promo.discount) : 0;
  const pointValue = data?.loyalty?.pointValue ?? 1;
  const redeemPoints = redeem && pointsBalance ? pointsBalance : 0;
  const loyaltyDiscountAmt = Math.min(Math.max(0, subtotal - promoDiscountAmt), redeemPoints * pointValue);
  const discountAmt = Math.min(subtotal, promoDiscountAmt + loyaltyDiscountAmt);
  const taxAmount = Math.round((subtotal - discountAmt) * (data?.taxRate || 0)) / 100;
  const serviceCharge = Math.round((subtotal - discountAmt) * (data?.serviceChargeRate || 0)) / 100;
  const deliveryChargeAmt = channel === "DELIVERY"
    ? ((data?.deliveryFreeAbove > 0 && subtotal - discountAmt >= data.deliveryFreeAbove) ? 0 : (data?.deliveryCharge ?? 150))
    : 0;
  const total = subtotal - discountAmt + taxAmount + serviceCharge + deliveryChargeAmt;
  const paymentMethods: any[] = data?.paymentMethods?.length ? data.paymentMethods : [{ key: "CASH", label: "Cash", details: "" }];
  const selectedMethod = paymentMethods.find((m: any) => m.key === paymentMethod) || paymentMethods[0];
  const setQty = (id: string, q: number) => setCart(c => ({ ...c, [id]: Math.max(0, q) }));

  // Clear every customer field so a new order never shows the previous customer
  const resetForm = useCallback(() => {
    setCart({}); setName(""); setPhone(""); setTableId("");
    setAddress(""); setNote(""); setChannel("DINE_IN"); setError("");
    setPaymentMethod("CASH"); setPaymentReference(""); setPromoInput(""); setPromo(null);
    setPointsBalance(null); setRedeem(false); setLoyaltyCode(""); setLoyaltyError("");
  }, []);

  async function place() {
    setError(""); setPlacing(true);
    try {
      const key = orderKey || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
      if (!orderKey) setOrderKey(key);
      const r = await fetch("/api/public", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientKey: key, name, phone, channel, tableId: tableId || null, address, note,
          paymentMethod: selectedMethod?.key || "CASH", paymentReference: paymentReference.trim() || undefined,
          promoCode: promo?.code || undefined, redeemPoints: redeem ? redeemPoints : 0,
          loyaltyCode: redeem && loyaltyCode.trim() ? loyaltyCode.trim() : undefined,
          items: cartLines.map(l => ({ menuItemId: l.item.id, quantity: l.q })) }) });
      const j = await safeJson(r);
      if (!r.ok || !j.orderId) throw new Error(j.error || t.orderFailed);
      setPlaced({ orderId: j.orderId, number: j.number, total: j.total, status: "CONFIRMED" });
      try {
        const ids = JSON.parse(localStorage.getItem("rh-recent-orders") || "[]");
        localStorage.setItem("rh-recent-orders", JSON.stringify([j.orderId, ...ids.filter((x: string) => x !== j.orderId)]));
        if (j.editToken) {
          const tokens = { ...JSON.parse(localStorage.getItem("rh-edit-tokens") || "{}"),
                           ...JSON.parse(localStorage.getItem("rh_edit_tokens") || "{}") };
          tokens[j.orderId] = j.editToken;
          localStorage.setItem("rh_edit_tokens", JSON.stringify(tokens));
          setEditTokens(tokens);
        }
      } catch { /* storage unavailable */ }
      setOrderKey(""); fetchRecent();
      resetForm();
      load(); // refresh live table statuses for the next order
    } catch (e) { setError(e instanceof Error ? e.message : t.orderFailed); }
    finally { setPlacing(false); }
  }

  function openEdit(o: any) {
    const map: Record<string, number> = {};
    for (const i of o.items || []) if (i.menuItemId) map[i.menuItemId] = (map[i.menuItemId] || 0) + i.quantity;
    setEditItems(map); setEditTableId(o.tableId || ""); setEditNote(o.note || "");
    setAddItemId(""); setEditError(""); setEditing(o);
  }
  async function saveEdit() {
    if (!editing) return;
    setSavingEdit(true); setEditError("");
    try {
      const body: any = { action: "editOrder", orderId: editing.id, editToken: editTokens[editing.id], note: editNote };
      if (editing.channel === "DINE_IN") body.tableId = editTableId || null;
      if (editing.itemsEditable) {
        const lines = Object.entries(editItems).filter(([, q]) => q > 0).map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
        if (lines.length === 0) throw new Error(t.atLeastOne);
        body.items = lines;
      }
      const r = await fetch("/api/public", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await safeJson(r);
      if (!r.ok) throw new Error(j.error || t.saveFailed);
      setEditing(null);
      await fetchRecent(); load();
    } catch (e) { setEditError(e instanceof Error ? e.message : t.saveFailed); }
    finally { setSavingEdit(false); }
  }
  const editLines = Object.entries(editItems).filter(([, q]) => q > 0)
    .map(([id, q]) => ({ item: data?.menuItems.find((m: any) => m.id === id), q })).filter(l => l.item);
  const editSubtotal = editLines.reduce((sum, l) => sum + l.item.price * l.q, 0);

  if (!data) return <main dir={lang === "ur" ? "rtl" : "ltr"} className={`min-h-screen grid place-items-center bg-[#faf6ef] text-[#3b2a1e] ${dark ? "rh-dark" : ""}`}>{t.loading}</main>;

  async function applyPromo() {
    const code = promoInput.trim().toUpperCase();
    if (!code) { setPromo(null); return; }
    const r = await fetch(`/api/public?promo=${encodeURIComponent(code)}&subtotal=${subtotal}`, { cache: "no-store" });
    const j = await safeJson(r);
    if (!r.ok) setPromo({ error: j.error || t.promoInvalid });
    else setPromo({ code: j.code, discount: j.discount });
  }
  async function checkPoints() {
    // Points are private: phone number AND loyalty code are both required.
    if (!phone.trim() || !loyaltyCode.trim()) { setLoyaltyError(t.loyaltyNeedBoth); return; }
    setPointsBusy(true); setLoyaltyError("");
    try {
      const r = await fetch(`/api/public?pointsPhone=${encodeURIComponent(phone.trim())}&code=${encodeURIComponent(loyaltyCode.trim())}`, { cache: "no-store" });
      const j = await safeJson(r);
      if (!r.ok || typeof j.points !== "number") { setPointsBalance(null); setRedeem(false); setLoyaltyError(j.error || t.loyaltyInvalid); return; }
      setPointsBalance(j.points);
    } catch { setPointsBalance(null); setLoyaltyError(t.loyaltyInvalid); }
    finally { setPointsBusy(false); }
  }
  async function submitReservation() {
    setReserveBusy(true); setReserveMsg("");
    try {
      const r = await fetch("/api/public", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reserve", ...reserve, guests: Number(reserve.guests) }) });
      const j = await safeJson(r);
      if (!r.ok) throw new Error(j.error || t.reserveFailed);
      setReserveMsg("✓ " + t.reserveOk(j.tableName, j.date, j.time));
      setReserve({ name: "", phone: "", tableId: "", date: "", time: "19:00", guests: 2, note: "" });
      load();
    } catch (e) { setReserveMsg(e instanceof Error ? e.message : t.reserveFailed); }
    finally { setReserveBusy(false); }
  }

  const statusLabel = t.status;
  const verifyLabel = (o: any): string | null => {
    const v = o?.paymentVerificationStatus || o?.paymentVerification || o?.verificationStatus;
    if (!v) return null;
    return v === "VERIFIED" ? t.verifyVerified : v === "REJECTED" ? t.verifyRejected : t.verifyPending;
  };

  return (
    <main dir={lang === "ur" ? "rtl" : "ltr"} className={`min-h-screen bg-[#faf6ef] text-[#3b2a1e] ${dark ? "rh-dark" : ""}`}>
      <header className="bg-[#2b1d12] text-[#f5ead9]">
        <div className="max-w-6xl mx-auto px-4 py-10 text-center">
          <p className="tracking-[0.35em] text-xs text-[#c9a86a]">{t.orderOnline}</p>
          <h1 className="font-serif text-4xl md:text-5xl mt-2">{data.restaurantName}</h1>
          <p className="mt-2 text-sm opacity-80">{t.tagline}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button onClick={toggleLang}
              className="rounded-full border border-[#c9a86a] px-4 py-2 text-sm font-semibold hover:bg-white/10 transition">
              {lang === "en" ? "اردو" : "English"}
            </button>
            <button onClick={toggleDark} aria-label={dark ? t.lightMode : t.darkMode}
              className="rounded-full border border-[#c9a86a] px-4 py-2 text-sm font-semibold hover:bg-white/10 transition">
              {dark ? "☀️ " + t.lightMode : "🌙 " + t.darkMode}
            </button>
            <button onClick={() => { setReserveOpen(true); setReserveMsg(""); }}
              className="rounded-full bg-[#c9a86a] text-[#2b1d12] px-4 py-2 text-sm font-semibold hover:bg-[#d8bc82] transition">
              {t.reserve}
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-[1600px] mx-auto px-4 pt-4 flex justify-end">
        <button onClick={() => setRecentOpen(v => !v)} aria-expanded={recentOpen}
          className="rounded-full bg-[#2b1d12] text-[#f5ead9] px-4 py-2 text-sm font-semibold shadow hover:bg-[#3b2a1e] transition">
          📌 {t.recent} ({recent.length}) {recentOpen ? "▸ " + t.close : "◂ " + t.open}
        </button>
      </div>
      <div className={`max-w-[1600px] mx-auto px-4 py-6 grid md:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start ${recentOpen ? "xl:grid-cols-[minmax(0,1fr)_340px_320px]" : "xl:grid-cols-[minmax(0,1fr)_360px]"}`}>
        <section className="min-w-0">
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t.search} aria-label={t.search}
            className="mb-3 w-full rounded-full border border-[#e3d5bd] bg-white px-5 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-2 -mx-1 px-1">
            {["All", ...data.categories.map((c: any) => c.name)].map((c: string) => (
              <button key={c} onClick={() => setCat(c)}
                className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium border ${cat === c ? "bg-[#2b1d12] text-[#f5ead9] border-[#2b1d12]" : "bg-white border-[#e3d5bd]"}`}>{c === "All" ? t.all : c}</button>
            ))}
          </div>
          <div className="grid sm:grid-cols-2 min-[1500px]:grid-cols-3 gap-4 mt-4">
            {items.map((m: any) => (
              <article key={m.id} className="bg-white rounded-2xl border border-[#e9dcc3] shadow-sm overflow-hidden">
                {m.imageUrl && /* eslint-disable-next-line @next/next/no-img-element */ <img src={m.imageUrl} alt={m.name} className="aspect-[4/3] w-full object-cover" loading="lazy" />}
                <div className="p-4">
                <div className="flex justify-between gap-3">
                  <h2 className="font-serif text-lg leading-snug">{m.name}</h2>
                  <span className="font-semibold text-[#8a5a1e] whitespace-nowrap">{rs(m.price)}</span>
                </div>
                {m.description && <p className="text-sm text-[#6b5844] mt-1">{m.description}</p>}
                {m.dietaryTags && <p className="text-xs text-[#8a7a5f] mt-1">{m.dietaryTags} · ~{m.prepMinutes} {t.min}</p>}
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-xs text-[#8a7a5f]">{data.categories.find((c: any) => c.id === m.categoryId)?.name}</span>
                  {(cart[m.id] || 0) === 0 ? (
                    <button onClick={() => setQty(m.id, 1)} className="rounded-full bg-[#8a5a1e] text-white px-4 py-2 text-sm font-medium">{t.add}</button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button aria-label={t.removeOne} onClick={() => setQty(m.id, cart[m.id] - 1)} className="w-9 h-9 rounded-full border border-[#e3d5bd] bg-white text-lg">−</button>
                      <span className="w-6 text-center font-semibold">{cart[m.id]}</span>
                      <button aria-label={t.addOne} onClick={() => setQty(m.id, cart[m.id] + 1)} className="w-9 h-9 rounded-full bg-[#8a5a1e] text-white text-lg">+</button>
                    </div>
                  )}
                </div>
                </div>
              </article>
            ))}
          </div>
          {items.length === 0 && <div className="text-center py-14"><p className="font-serif text-2xl">{t.menuSetup}</p><p className="mt-2 text-sm text-[#8a7a5f]">{(data.menuItems || []).length === 0 ? t.noDishes : search ? t.noItems : t.noCategory}</p></div>}
        </section>

        <aside className="min-w-0 bg-white rounded-2xl border border-[#e9dcc3] p-5 shadow-sm md:sticky md:top-4">
          {placed ? (
            <div>
              <p className="text-xs tracking-widest text-[#8a5a1e]">{t.yourOrderTag}</p>
              <h2 className="font-serif text-3xl mt-1">{placed.number}</h2>
              <p className="mt-3 rounded-xl bg-[#faf6ef] border border-[#e9dcc3] px-4 py-3 text-sm font-medium">{statusLabel[placed.status] || placed.status}</p>
              <p className="mt-3 text-sm">{t.total}: <b>{rs(placed.total)}</b> · {t.paymentLabel}: <b>{t.payStatus[placed.paymentStatus] || placed.paymentStatus || t.payStatus.UNPAID}</b></p>
              {verifyLabel(placed) && <p className="mt-2 text-sm font-semibold text-[#8a5a1e]">{verifyLabel(placed)}</p>}
              {placed.items && <ul className="mt-3 text-sm space-y-1">{placed.items.map((i: any, k: number) => <li key={k} className="flex justify-between gap-2"><span className="min-w-0">{i.quantity} × {i.name}</span><span className="shrink-0 whitespace-nowrap">{rs(i.price * i.quantity)}</span></li>)}</ul>}
              <p className="mt-3 text-xs text-[#8a7a5f]">{t.liveNote}</p>
              <button onClick={() => { setPlaced(null); resetForm(); load(); }} className="mt-4 w-full rounded-full border border-[#2b1d12] py-3 font-medium">{t.anotherOrder}</button>
            </div>
          ) : (
            <div>
              <h2 className="font-serif text-2xl">{t.yourOrder}</h2>
              {cartLines.length === 0
                ? <p className="text-sm text-[#8a7a5f] mt-2">{t.cartEmpty}</p>
                : <ul className="mt-3 space-y-2 text-sm">{cartLines.map(l => (
                    <li key={l.item.id} className="flex justify-between gap-2"><span className="min-w-0">{l.q} × {l.item.name}</span><span className="font-medium shrink-0 whitespace-nowrap">{rs(l.item.price * l.q)}</span></li>))}
                  </ul>}
              <div className="border-t border-dashed border-[#e3d5bd] mt-4 pt-3 space-y-1 text-sm">
                <div className="flex justify-between"><span>{t.subtotal}</span><span>{rs(subtotal)}</span></div>
                {discountAmt > 0 && <div className="flex justify-between text-emerald-700"><span>{t.discount}{promo?.code ? ` (${promo.code})` : ""}{loyaltyDiscountAmt > 0 ? ` · ${t.points}` : ""}</span><span>−{rs(discountAmt)}</span></div>}
                {taxAmount > 0 && <div className="flex justify-between"><span>{t.tax} ({data.taxRate}%)</span><span>{rs(taxAmount)}</span></div>}
                {serviceCharge > 0 && <div className="flex justify-between"><span>{t.service} ({data.serviceChargeRate}%)</span><span>{rs(serviceCharge)}</span></div>}
                {channel === "DELIVERY" && <div className="flex justify-between"><span>{t.deliveryCharge}{deliveryChargeAmt === 0 && subtotal > 0 ? ` (${t.free})` : data.deliveryFreeAbove > 0 ? ` · ${t.freeAbove} ${rs(data.deliveryFreeAbove)}` : ""}</span><span>{deliveryChargeAmt === 0 ? t.free : rs(deliveryChargeAmt)}</span></div>}
                <div className="flex justify-between font-semibold text-base pt-1"><span>{t.total}</span><span>{rs(total)}</span></div>
              </div>

              <div className="grid grid-cols-3 gap-2 mt-5">
                {[["DINE_IN", t.dineIn], ["TAKEAWAY", t.takeaway], ["DELIVERY", t.delivery]].map(([v, label]) => (
                  <button key={v} onClick={() => setChannel(v)}
                    className={`rounded-xl py-2.5 text-sm font-medium border ${channel === v ? "bg-[#2b1d12] text-[#f5ead9] border-[#2b1d12]" : "bg-white border-[#e3d5bd]"}`}>{label}</button>
                ))}
              </div>
              <div className="space-y-3 mt-4">
                <input autoComplete="off" value={name} onChange={e => setName(e.target.value)} placeholder={t.name} className="w-full rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
                <input autoComplete="off" value={phone} onChange={e => setPhone(e.target.value)} placeholder={t.phone} inputMode="tel" className="w-full rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
                {channel === "DINE_IN" && (data.tables.length === 0 ? <p className="text-sm text-[#8a7a5f]">{t.noTables}</p> : (
                  <select value={tableId} onChange={e => setTableId(e.target.value)} className="w-full rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm bg-white">
                    <option value="">{t.selectTable}</option>
                    {data.tables.map((tb: any) => <option key={tb.id} value={tb.id} disabled={tb.status === "CLEANING" || tb.status === "RESERVED"}>{t.table} {tb.name} · {tb.zone} · {tb.seats} {t.seats} · {tb.status === "OCCUPIED" ? t.busy : (t.tableStatus[tb.status] || tb.status.toLowerCase())}</option>)}
                  </select>))}
                {channel === "DELIVERY" && (
                  <input autoComplete="off" value={address} onChange={e => setAddress(e.target.value)} placeholder={t.address} className="w-full rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />)}
                <input autoComplete="off" value={note} onChange={e => setNote(e.target.value)} placeholder={t.note} className="w-full rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
              </div>
              <div className="mt-4 space-y-3">
                <div>
                  <div className="flex gap-2">
                    <input autoComplete="off" value={promoInput} onChange={e => { setPromoInput(e.target.value.toUpperCase()); setPromo(null); }}
                      placeholder={t.promo} className="min-w-0 flex-1 rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
                    <button onClick={applyPromo} disabled={!promoInput.trim() || cartLines.length === 0}
                      className="shrink-0 rounded-xl bg-[#2b1d12] text-[#f5ead9] px-4 text-sm font-semibold disabled:opacity-40">{t.apply}</button>
                  </div>
                  {promo?.error && <p className="mt-1 text-xs font-semibold text-red-700">{promo.error}</p>}
                  {promo?.code && <p className="mt-1 text-xs font-semibold text-emerald-700">{promo.code}: −{rs(promoDiscountAmt)}</p>}
                </div>
                <div>
                  <div className="flex gap-2">
                    <input autoComplete="off" value={loyaltyCode}
                      onChange={e => { setLoyaltyCode(e.target.value); setPointsBalance(null); setRedeem(false); setLoyaltyError(""); }}
                      placeholder={t.loyaltyCode} aria-label={t.loyaltyCode}
                      className="min-w-0 flex-1 rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
                    <button onClick={checkPoints} disabled={pointsBusy || !phone.trim() || !loyaltyCode.trim()}
                      className="shrink-0 rounded-xl bg-[#2b1d12] text-[#f5ead9] px-4 text-sm font-semibold disabled:opacity-40">
                      {pointsBusy ? t.checking : t.checkPoints}
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-[#8a7a5f]">{t.loyaltyHint}</p>
                  {loyaltyError && <p className="mt-1 text-xs font-semibold text-red-700">{loyaltyError}</p>}
                  {pointsBalance !== null && <p className="mt-1 text-xs font-semibold text-emerald-700">{pointsBalance} {t.pointsBalance}</p>}
                </div>
                {pointsBalance !== null && pointsBalance > 0 && (
                  <label className="flex items-center gap-2 rounded-xl bg-[#faf6ef] border border-[#e9dcc3] px-4 py-3 text-sm font-medium">
                    <input type="checkbox" checked={redeem} onChange={e => setRedeem(e.target.checked)} className="h-4 w-4 accent-[#8a5a1e]" />
                    {t.redeem}: {pointsBalance} {t.points} (−{rs(Math.min(Math.max(0, subtotal - promoDiscountAmt), pointsBalance * pointValue))})
                  </label>
                )}
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#8a7a5f] mb-2">{t.payment}</p>
                  <div className="flex flex-wrap gap-2">
                    {paymentMethods.map((m: any) => (
                      <button key={m.key} onClick={() => setPaymentMethod(m.key)}
                        className={`rounded-full px-3.5 py-2 text-sm font-medium border ${selectedMethod?.key === m.key ? "bg-[#2b1d12] text-[#f5ead9] border-[#2b1d12]" : "bg-white border-[#e3d5bd]"}`}>{m.label}</button>
                    ))}
                  </div>
                  {selectedMethod?.details && (
                    <p className="mt-2 rounded-xl bg-[#faf6ef] border border-[#e9dcc3] px-4 py-3 text-sm font-medium whitespace-pre-wrap">{selectedMethod.details}</p>
                  )}
                  {selectedMethod && !["CASH", "CARD"].includes(selectedMethod.key) && (
                    <input autoComplete="off" value={paymentReference} onChange={e => setPaymentReference(e.target.value)}
                      placeholder={t.txn} className="mt-2 w-full rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
                  )}
                  <p className="mt-2 text-xs text-[#8a7a5f]">{t.payNote}</p>
                </div>
              </div>
              {error && <p className="mt-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}
              <button disabled={placing || cartLines.length === 0} onClick={place}
                className="mt-5 w-full rounded-full bg-[#8a5a1e] disabled:opacity-40 text-white py-3.5 font-semibold">
                {placing ? t.placing : `${t.placeOrder} · ${rs(total)}`}
              </button>

            </div>
          )}
        </aside>

        {recentOpen && (<>
          <div className="fixed inset-0 z-40 bg-black/40 xl:hidden" onClick={() => setRecentOpen(false)} />
          <aside className="fixed inset-y-0 right-0 z-50 w-[min(380px,92vw)] overflow-y-auto bg-white border-l border-[#e9dcc3] p-5 shadow-2xl xl:static xl:z-auto xl:w-auto xl:overflow-visible xl:rounded-2xl xl:border xl:shadow-sm xl:sticky xl:top-4 animate-[fadeSlide_.3s_ease]">
            <div>
              <div className="flex items-center justify-between mb-3"><h2 className="font-serif text-2xl">📌 {t.recent}</h2>
                <span className="flex items-center gap-2"><span className="rounded-full bg-[#2b1d12] text-[#f5ead9] px-3 py-1 text-xs font-semibold">{recent.length} {t.active}</span>
                <button onClick={() => setRecentOpen(false)} aria-label={t.closeRecent} className="rounded-full border border-[#e3d5bd] w-8 h-8 text-lg leading-none hover:bg-[#faf6ef]">×</button></span></div>
              {recent.length === 0 && <p className="text-sm text-[#8a7a5f] bg-[#faf6ef] border border-[#e9dcc3] rounded-2xl p-4">{t.noActive}</p>}
              <div className="space-y-3 max-h-[calc(100vh-180px)] xl:max-h-[calc(100vh-190px)] overflow-y-auto pr-1">
                {recent.map((o: any) => {
                  const own = o._own || myIds.includes(o.id) || placed?.orderId === o.id;
                  const tableName = o.tableName || o.table || null;
                  if (!own) {
                    // Other customers' orders: minimal pinned info only —
                    // no items, no payment, no edit.
                    return (
                      <article key={o.id} className="bg-[#2b1d12] text-[#f5ead9] rounded-2xl p-4 shadow-sm opacity-90">
                        <div className="flex flex-wrap justify-between gap-2">
                          <b>{o.number}</b>
                          <span className="rounded-full bg-[#c9a86a] text-[#2b1d12] px-3 py-1 text-xs font-semibold">{statusLabel[o.status] || o.status}</span>
                        </div>
                        <p className="mt-2 text-sm flex flex-wrap justify-between gap-2">
                          <span>{tableName ? `${t.table} ${tableName}` : o.channel === "DELIVERY" ? t.delivery : o.channel === "TAKEAWAY" ? t.takeaway : t.dineIn}{o.createdAt ? " · " + new Date(o.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""}</span>
                          <b>{t.total} {rs(o.total)}</b>
                        </p>
                        {(o.estimatedReadyAt || o.estimatedCompleteAt) && (
                          <p className="mt-1 text-xs text-[#c9a86a]">
                            {o.estimatedReadyAt ? `${t.readyIn} ~${Math.max(0, Math.ceil((new Date(o.estimatedReadyAt).getTime() - Date.now()) / 60000))} ${t.min}` : ""}
                            {o.estimatedReadyAt && o.estimatedCompleteAt ? " · " : ""}
                            {o.estimatedCompleteAt ? `${t.completesIn} ~${Math.max(0, Math.ceil((new Date(o.estimatedCompleteAt).getTime() - Date.now()) / 60000))} ${t.min}` : ""}
                          </p>
                        )}
                      </article>
                    );
                  }
                  return (
                  <article key={o.id} className="bg-[#2b1d12] text-[#f5ead9] rounded-2xl p-4 shadow-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <b>{o.number}</b><span className="rounded-full bg-emerald-600 text-white px-2.5 py-1 text-xs font-semibold">{t.yourOrderTag}</span>
                      <span className="rounded-full bg-[#c9a86a] text-[#2b1d12] px-3 py-1 text-xs font-semibold">{statusLabel[o.status] || o.status}</span>
                    </div>
                    <ul className="mt-2 text-sm space-y-1 opacity-90">
                      {(o.items || []).map((i: any, k: number) => <li key={k} className="flex justify-between gap-2"><span className="min-w-0">{i.quantity} × {i.name}</span><span className="shrink-0 whitespace-nowrap">{rs(i.price * i.quantity)}</span></li>)}
                    </ul>
                    {verifyLabel(o) && <p className="mt-2 text-sm font-semibold text-[#c9a86a]">{verifyLabel(o)}</p>}
                    {o.estimatedCompleteAt && (() => {
                      const mins = Math.ceil((new Date(o.estimatedCompleteAt).getTime() - Date.now()) / 60000);
                      const readyMins = o.estimatedReadyAt ? Math.ceil((new Date(o.estimatedReadyAt).getTime() - Date.now()) / 60000) : null;
                      return <p className="mt-2 text-sm font-medium text-[#c9a86a]">{mins > 0
                        ? `${readyMins !== null && readyMins > 0 ? `${t.readyIn} ~${readyMins} ${t.min}${o.queueDelayMinutes > 0 && o.prepMinutes ? ` (${o.prepMinutes} ${t.min} ${t.prep} + ${o.queueDelayMinutes} ${t.min} ${t.queue})` : ""} · ` : ""}${t.completesIn} ~${mins} ${t.min} (${t.by} ${new Date(o.estimatedCompleteAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })})${o.paymentStatus === "PAID" ? " · " + t.paidAuto : " · " + t.paymentPending}`
                        : o.paymentStatus === "PAID" ? t.completing : t.awaitingPayment}</p>;
                    })()}
                    <p className="mt-2 text-sm flex flex-wrap justify-between gap-2">
                      <span>{o.channel === "DINE_IN" ? `${t.dineIn}${tableName ? " · " + t.table + " " + tableName : ""}` : o.channel === "DELIVERY" ? t.delivery : t.takeaway}{o.createdAt ? " · " + new Date(o.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""}</span>
                      <b>{t.total} {rs(o.total)}</b>
                    </p>
                    {o.pinExpiresAt && <p className="mt-1 text-xs opacity-70">📌 {t.expiresIn} {Math.max(0, Math.ceil((new Date(o.pinExpiresAt).getTime() - Date.now()) / 60000))} {t.min}</p>}
                    {o.overpaidAmount > 0 && <p className="mt-1 text-xs font-semibold text-emerald-300">{t.overpaid} {rs(o.overpaidAmount)} — {t.refundNote}</p>}
                    {o.balanceDue > 0 && o.paidAmount > 0 && <p className="mt-1 text-xs font-semibold text-[#c9a86a]">{t.balanceDue} {rs(o.balanceDue)}</p>}
                    {o.editable && editTokens[o.id] && <button onClick={() => openEdit(o)} className="mt-3 w-full rounded-full bg-[#f5ead9] text-[#2b1d12] py-2 text-sm font-semibold hover:bg-white transition">✏️ {t.editOrder}</button>}
                  </article>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-[#8a7a5f]">{t.pinnedNote}</p>
            </div>
        </aside></>)}
      </div>
      {editing && (
        <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={() => setEditing(null)}>
          <div onClick={e => e.stopPropagation()} className="max-h-[92vh] w-full sm:max-w-lg overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#fffaf2] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-2xl">{t.edit} {editing.number}</h2>
              <button onClick={() => setEditing(null)} aria-label={t.close} className="rounded-full border border-[#e3d5bd] w-8 h-8 text-lg leading-none">×</button>
            </div>
            <p className="mt-1 text-sm text-[#8a7a5f]">{editing.itemsEditable ? t.editItemsHint : t.editLockedHint}</p>
            {editing.itemsEditable && (
              <div className="mt-4 space-y-2">
                {editLines.map(l => (
                  <div key={l.item.id} className="flex items-center justify-between gap-2 rounded-2xl border border-[#e9dcc3] bg-white px-3 py-2.5">
                    <span className="text-sm font-medium">{l.item.name}<span className="block text-xs text-[#8a7a5f]">{rs(l.item.price)} {t.each}</span></span>
                    <span className="flex items-center gap-2">
                      <button aria-label={t.removeOne} onClick={() => setEditItems(m => ({ ...m, [l.item.id]: Math.max(0, (m[l.item.id] || 0) - 1) }))} className="w-8 h-8 rounded-full border border-[#e3d5bd]">−</button>
                      <b className="w-6 text-center">{l.q}</b>
                      <button aria-label={t.addOne} onClick={() => setEditItems(m => ({ ...m, [l.item.id]: (m[l.item.id] || 0) + 1 }))} className="w-8 h-8 rounded-full bg-[#8a5a1e] text-white">+</button>
                      <button aria-label={t.removeItem} onClick={() => setEditItems(m => ({ ...m, [l.item.id]: 0 }))} className="text-red-600 text-sm font-semibold px-1">{t.remove}</button>
                    </span>
                  </div>
                ))}
                <div className="flex gap-2">
                  <select value={addItemId} onChange={e => setAddItemId(e.target.value)} className="flex-1 rounded-xl border border-[#e3d5bd] px-3 py-2.5 text-sm bg-white">
                    <option value="">{t.addAnother}</option>
                    {(data.menuItems || []).map((m: any) => <option key={m.id} value={m.id}>{m.name} — {rs(m.price)}</option>)}
                  </select>
                  <button disabled={!addItemId} onClick={() => { setEditItems(m => ({ ...m, [addItemId]: (m[addItemId] || 0) + 1 })); setAddItemId(""); }}
                    className="rounded-xl bg-[#2b1d12] text-[#f5ead9] px-4 text-sm font-semibold disabled:opacity-40">{t.add}</button>
                </div>
                <p className="text-sm flex justify-between border-t border-dashed border-[#e3d5bd] pt-2"><span>{t.newSubtotal}</span><b>{rs(editSubtotal)}</b></p>
                {editing.paidAmount > 0 && <p className="text-xs text-[#8a7a5f]">{t.alreadyPaid} {rs(editing.paidAmount)} — {t.alreadyPaidNote}</p>}
              </div>
            )}
            {editing.channel === "DINE_IN" && (
              <div className="mt-4">
                <label className="block text-xs font-semibold uppercase tracking-wide text-[#8a7a5f] mb-1">{t.table}</label>
                <select value={editTableId} onChange={e => setEditTableId(e.target.value)} className="w-full rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm bg-white">
                  <option value="">{t.selectTable}</option>
                  {data.tables.map((tb: any) => <option key={tb.id} value={tb.id} disabled={(tb.status === "CLEANING" || tb.status === "RESERVED") && tb.id !== editing.tableId}>{t.table} {tb.name} · {tb.zone} · {tb.seats} {t.seats} · {tb.status === "OCCUPIED" ? t.busyShort : (t.tableStatus[tb.status] || tb.status.toLowerCase())}</option>)}
                </select>
              </div>
            )}
            {editing.channel !== "DELIVERY" && (
              <div className="mt-3">
                <label className="block text-xs font-semibold uppercase tracking-wide text-[#8a7a5f] mb-1">{t.noteLabel}</label>
                <input value={editNote} onChange={e => setEditNote(e.target.value)} placeholder={t.notePlaceholder} className="w-full rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
              </div>
            )}
            {editError && <p className="mt-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{editError}</p>}
            <div className="mt-5 flex gap-2">
              <button onClick={() => setEditing(null)} className="flex-1 rounded-full border border-[#2b1d12] py-3 font-medium">{t.cancel}</button>
              <button disabled={savingEdit} onClick={saveEdit} className="flex-1 rounded-full bg-[#8a5a1e] disabled:opacity-40 text-white py-3 font-semibold">{savingEdit ? t.saving : t.saveChanges}</button>
            </div>
          </div>
        </div>
      )}
      {reserveOpen && (
        <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={() => setReserveOpen(false)}>
          <div onClick={e => e.stopPropagation()} className="max-h-[92vh] w-full sm:max-w-lg overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#fffaf2] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-2xl">{t.reserve}</h2>
              <button onClick={() => setReserveOpen(false)} aria-label={t.close} className="rounded-full border border-[#e3d5bd] w-8 h-8 text-lg leading-none">×</button>
            </div>
            <p className="mt-1 text-sm text-[#8a7a5f]">{t.reserveHint}</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <input value={reserve.name} onChange={e => setReserve({ ...reserve, name: e.target.value })} placeholder={t.name}
                className="rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
              <input value={reserve.phone} onChange={e => setReserve({ ...reserve, phone: e.target.value })} placeholder={t.phone} inputMode="tel"
                className="rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
              <select value={reserve.tableId} onChange={e => setReserve({ ...reserve, tableId: e.target.value })}
                className="rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm bg-white">
                <option value="">{t.selectTable}</option>
                {data.tables.map((tb: any) => <option key={tb.id} value={tb.id}>{t.table} {tb.name} · {tb.zone} · {tb.seats} {t.seats}</option>)}
              </select>
              <input type="number" min={1} max={100} value={reserve.guests} onChange={e => setReserve({ ...reserve, guests: Number(e.target.value) })}
                placeholder={t.guests} aria-label={t.guests} className="rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
              <input type="date" value={reserve.date} min={new Date().toLocaleDateString("en-CA")}
                onChange={e => setReserve({ ...reserve, date: e.target.value })} aria-label={t.date}
                className="rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
              <input type="time" value={reserve.time} onChange={e => setReserve({ ...reserve, time: e.target.value })} aria-label={t.time}
                className="rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
              <input value={reserve.note} onChange={e => setReserve({ ...reserve, note: e.target.value })} placeholder={t.note}
                className="sm:col-span-2 rounded-xl border border-[#e3d5bd] px-4 py-3 text-sm outline-none focus:border-[#8a5a1e]" />
            </div>
            {reserveMsg && <p className={`mt-3 text-sm rounded-xl px-4 py-3 border ${reserveMsg.startsWith("✓") ? "text-emerald-800 bg-emerald-50 border-emerald-200" : "text-red-700 bg-red-50 border-red-200"}`}>{reserveMsg}</p>}
            <button disabled={reserveBusy || !reserve.name.trim() || !reserve.phone.trim() || !reserve.tableId || !reserve.date}
              onClick={submitReservation}
              className="mt-5 w-full rounded-full bg-[#8a5a1e] disabled:opacity-40 text-white py-3.5 font-semibold">
              {reserveBusy ? t.sending : t.reserve}
            </button>
          </div>
        </div>
      )}
      <footer className="text-center text-xs text-[#8a7a5f] pb-8">{t.poweredBy} · <a className="underline" href="/admin/login">{t.staffLogin}</a></footer>
    </main>
  );
}
