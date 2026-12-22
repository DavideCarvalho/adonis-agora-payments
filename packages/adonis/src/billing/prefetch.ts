/**
 * Internal hand-off between a caller that already loaded a row and the store save that is about
 * to write it.
 *
 * The built-in webhook handlers read the payment / subscription / open dispute they are about to
 * update (to decide whether to write at all, and to carry forward fields the event did not
 * mention), then call `savePayment` / `saveSubscription` / `saveDispute`, which would otherwise
 * look the same row up a second time by gateway id. Attaching the row under a non-enumerable
 * symbol lets {@link LucidBillingStore} reuse that instance and skip the duplicate SELECT.
 *
 * Not part of the public API: the symbols are module-private, the property is non-enumerable so
 * a store that spreads its input never sees it, and a store that does not know about the hand-off
 * (in-memory, a custom implementation) ignores it and keeps its own lookup. The Lucid store only
 * trusts the row when it is an instance of the exact model class it persists through.
 */
export const PREFETCHED_PAYMENT = Symbol('payments.prefetchedPayment');
export const PREFETCHED_SUBSCRIPTION = Symbol('payments.prefetchedSubscription');
export const PREFETCHED_DISPUTE = Symbol('payments.prefetchedDispute');

/** Attach `row` to `input` under `key` without making it enumerable. Returns `input`. */
export function attachPrefetched<T extends object>(input: T, key: symbol, row: unknown): T {
  Object.defineProperty(input, key, { value: row, enumerable: false, configurable: true });
  return input;
}

/** The row attached under `key`, or `undefined` when there is none. */
export function prefetchedRow<T>(input: unknown, key: symbol): T | undefined {
  if (input === null || typeof input !== 'object') return undefined;
  return (input as Record<symbol, T | undefined>)[key];
}
