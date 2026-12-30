export const fmtPKR = (n: number) => "Rs. " + Math.round(n).toLocaleString("en-PK");
export const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");
