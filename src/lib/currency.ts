// Currency display: the Settings currency drives every money label.
// Client provider sets the active currency from bootstrap; server code
// passes the setting currency explicitly.
const SYMBOLS: Record<string, string> = {
  PKR: "Rs. ", USD: "$", GBP: "£", AED: "AED ", EUR: "€", INR: "₹", SAR: "SAR ",
};
export const currencySymbol = (currency?: string | null) =>
  SYMBOLS[(currency || "PKR").toUpperCase()] || (currency || "PKR") + " ";
export const fmtMoney = (n: number, currency?: string | null) =>
  currencySymbol(currency) + Math.round(n || 0).toLocaleString("en-PK");

let activeCurrency = "PKR";
export function setActiveCurrency(c?: string | null) { if (c) activeCurrency = c; }
export const activeSymbol = () => currencySymbol(activeCurrency);
export const fmtActive = (n: number) => fmtMoney(n, activeCurrency);
