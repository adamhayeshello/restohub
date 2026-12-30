import { fmtActive, activeSymbol } from "./currency";
// Name kept for existing imports; formats in the Settings currency.
export const fmtPKR = (n: number) => fmtActive(n);
export const moneySymbol = () => activeSymbol();
export const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");
