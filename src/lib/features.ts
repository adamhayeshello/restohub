// Batch 3 shared constants + pure calculations (client + server safe).
export const PAYMENT_METHODS = [
  { key: "CASH", label: "Cash" },
  { key: "CARD", label: "Card" },
  { key: "BANK", label: "Bank Transfer" },
  { key: "EASYPAISA", label: "Easypaisa" },
  { key: "JAZZCASH", label: "JazzCash" },
] as const;
export const PAYMENT_METHOD_KEYS = PAYMENT_METHODS.map(m => m.key) as unknown as string[];
export const paymentLabel = (key?: string | null) =>
  PAYMENT_METHODS.find(m => m.key === key)?.label || (key === "OTHER" ? "Other" : key || "—");

export type PaymentMethodConfig = Record<string, { enabled: boolean; details: string }>;
export function normalizePaymentMethods(raw: any): PaymentMethodConfig {
  const out: PaymentMethodConfig = {};
  for (const m of PAYMENT_METHODS) {
    const r = raw?.[m.key];
    out[m.key] = { enabled: r ? r.enabled !== false : true, details: typeof r?.details === "string" ? r.details : "" };
  }
  return out;
}
export function enabledPaymentMethods(raw: any) {
  const cfg = normalizePaymentMethods(raw);
  return PAYMENT_METHODS.filter(m => cfg[m.key].enabled)
    .map(m => ({ key: m.key, label: m.label, details: cfg[m.key].details }));
}

// Delivery charge: flat fee, free at/above the threshold (0 = never free).
export function deliveryChargeFor(setting: any, subtotalAfterDiscount: number): number {
  const flat = Math.max(0, Number(setting?.deliveryCharge ?? 150) || 0);
  const freeAbove = Math.max(0, Number(setting?.deliveryFreeAbove ?? 2000) || 0);
  if (flat === 0) return 0;
  if (freeAbove > 0 && subtotalAfterDiscount >= freeAbove) return 0;
  return Math.round(flat * 100) / 100;
}
export const loyaltyConfig = (setting: any) => ({
  pointsPer100: Math.max(0, Number(setting?.loyaltyPointsPer100 ?? 1) || 0),
  pointValue: Math.max(0, Number(setting?.loyaltyPointValue ?? 1) || 0),
});

// Promo discount for a subtotal; returns error string when not usable.
export function promoDiscount(promo: any, subtotal: number, today = new Date().toISOString().slice(0, 10)):
  { amount: number } | { error: string } {
  if (!promo || promo.isActive === false) return { error: "This promo code is not active." };
  if (promo.expiryDate && today > promo.expiryDate) return { error: "This promo code has expired." };
  if (promo.minOrder > 0 && subtotal < promo.minOrder)
    return { error: `This code needs a minimum order of ${Math.round(promo.minOrder).toLocaleString()}.` };
  if (promo.usageLimit > 0 && (promo.usedCount || 0) >= promo.usageLimit)
    return { error: "This promo code has reached its usage limit." };
  const raw = promo.type === "PERCENT" ? subtotal * Math.min(100, promo.value) / 100 : promo.value;
  return { amount: Math.round(Math.min(subtotal, Math.max(0, raw)) * 100) / 100 };
}

export const RESERVATION_STATUSES = ["PENDING", "BOOKED", "SEATED", "COMPLETED", "CANCELLED", "NO_SHOW"] as const;
export const DELIVERY_FLOW = ["PENDING", "ASSIGNED", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export const deliveryLabel = (s?: string | null) =>
  ({ PENDING: "Pending", ASSIGNED: "Rider assigned", OUT_FOR_DELIVERY: "Out for delivery", DELIVERED: "Delivered" } as Record<string, string>)[s || ""] || "—";
