/** A fresh Idempotency-Key for one save (trd.md §5.2). Kept until that save succeeds. */
export const newRequestKey = (): string => crypto.randomUUID();
