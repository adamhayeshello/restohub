// Shared role/permission definitions (client + server safe).
export const MODULES = [
  { key: "dashboard", label: "Dashboard" },
  { key: "pos", label: "Point of Sale" },
  { key: "orders", label: "Orders" },
  { key: "kitchen", label: "Kitchen Display" },
  { key: "menu", label: "Menu" },
  { key: "tables", label: "Tables & Floor (in Dashboard)" },
  { key: "customers", label: "Customers" },
  { key: "inventory", label: "Inventory" },
  { key: "staff", label: "Staff" },
  { key: "payments", label: "Payments" },
  { key: "cash", label: "Cash Register & Shifts" },
  { key: "expenses", label: "Expenses" },
  { key: "purchases", label: "Purchases & Suppliers" },
  { key: "reservations", label: "Reservations" },
  { key: "delivery", label: "Delivery" },
  { key: "offers", label: "Loyalty & Offers" },
  { key: "reports", label: "Reports" },
  { key: "notifications", label: "Notifications" },
  { key: "settings", label: "Settings" },
] as const;
export const MODULE_KEYS = MODULES.map(m => m.key) as unknown as string[];
export const SENSITIVE_ACTIONS = [
  { key: "refund", label: "Record refunds" },
  { key: "discount", label: "Give discounts" },
  { key: "cancelOrder", label: "Cancel orders" },
  { key: "menuEdit", label: "Edit menu & prices" },
] as const;
export const ACTION_KEYS = SENSITIVE_ACTIONS.map(a => a.key) as unknown as string[];

export type Permissions = { modules: string[]; actions: string[] };
export const ALL_PERMISSIONS: Permissions = { modules: [...MODULE_KEYS], actions: [...ACTION_KEYS] };

// Seeded system roles, matching the access the 4 logins had before.
export const SYSTEM_ROLES: { key: string; name: string; description: string; permissions: Permissions }[] = [
  { key: "SUPER_ADMIN", name: "Super Admin", description: "Full access to everything, including roles management. Cannot be restricted.",
    permissions: ALL_PERMISSIONS },
  { key: "ADMIN", name: "Admin / Manager", description: "Runs the restaurant day to day. Cannot manage roles.",
    permissions: { modules: [...MODULE_KEYS], actions: [...ACTION_KEYS] } },
  { key: "CASHIER", name: "Cashier", description: "POS, orders, tables, customers, payments, cash register, expenses (approval needed), reservations, delivery and offers.",
    permissions: { modules: ["dashboard", "pos", "orders", "tables", "customers", "payments", "cash", "expenses", "reservations", "delivery", "offers", "notifications"], actions: ["discount"] } },
  { key: "KITCHEN", name: "Kitchen", description: "Kitchen display, order progress and delivery status.",
    permissions: { modules: ["kitchen", "orders", "delivery", "notifications"], actions: [] } },
];
// Legacy user.role values -> system role key (migration mapping).
export const LEGACY_ROLE_MAP: Record<string, string> = {
  OWNER: "SUPER_ADMIN", SUPER_ADMIN: "SUPER_ADMIN",
  MANAGER: "ADMIN", ADMIN: "ADMIN",
  CASHIER: "CASHIER", KITCHEN: "KITCHEN",
};
export function sanitizePermissions(p: any): Permissions {
  return {
    modules: Array.isArray(p?.modules) ? p.modules.filter((m: string) => MODULE_KEYS.includes(m)) : [],
    actions: Array.isArray(p?.actions) ? p.actions.filter((a: string) => ACTION_KEYS.includes(a)) : [],
  };
}
