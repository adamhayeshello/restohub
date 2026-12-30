/* eslint-disable @typescript-eslint/no-explicit-any */
// Store-backed rate limiting (survives serverless instance churn).
// Rows live in the rateLimit table: { key, hits: number[] (timestamps) }.
import { db, withBatch } from "./db";

export async function rateLimitCount(key: string, windowMs: number): Promise<number> {
  const row = await db.rateLimit.findUnique({ where: { key } }).catch(() => null);
  if (!row) return 0;
  const cutoff = Date.now() - windowMs;
  return (row.hits || []).filter((t: number) => t >= cutoff).length;
}
// Record one hit. Call inside withBatch when already in a transaction,
// otherwise it opens its own.
export async function rateLimitHit(key: string, windowMs: number): Promise<number> {
  const run = async () => {
    const now = Date.now();
    const cutoff = now - windowMs;
    const row = await db.rateLimit.findUnique({ where: { key } });
    const hits = [...((row?.hits || []).filter((t: number) => t >= cutoff)), now];
    if (row) await db.rateLimit.update({ where: { id: row.id }, data: { hits } });
    else await db.rateLimit.create({ data: { key, hits } });
    return hits.length;
  };
  return run();
}
export async function rateLimitHitTx(key: string, windowMs: number): Promise<number> {
  return withBatch(() => rateLimitHit(key, windowMs));
}
export async function rateLimitClear(key: string): Promise<void> {
  await withBatch(async () => {
    // No row = nothing to clear: skip the delete so the batch stays
    // clean and no whole-store Blob write is persisted.
    const row = await db.rateLimit.findUnique({ where: { key } }).catch(() => null);
    if (row) await db.rateLimit.deleteMany({ where: { key } });
  }).catch(() => null);
}
export function clientIp(req: { headers: { get(name: string): string | null } }): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "unknown";
}
