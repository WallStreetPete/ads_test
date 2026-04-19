/* Async-local cost meter. Pipeline calls add to it; runJob() reads the total
   when the wrapped function returns and writes it to the jobs row. */

import { AsyncLocalStorage } from "node:async_hooks";

type Bucket = { cents: number; lines: Array<{ label: string; cents: number }> };

const als = new AsyncLocalStorage<Bucket>();

export function withCostBucket<T>(fn: () => Promise<T>): Promise<{ result: T; cents: number; lines: Bucket["lines"] }> {
  const bucket: Bucket = { cents: 0, lines: [] };
  return als.run(bucket, async () => {
    const result = await fn();
    return { result, cents: bucket.cents, lines: bucket.lines };
  });
}

export function addCost(label: string, cents: number) {
  const b = als.getStore();
  if (!b) return;
  b.cents += Math.max(0, Math.round(cents));
  b.lines.push({ label, cents });
}

export function currentCostCents(): number {
  return als.getStore()?.cents ?? 0;
}
