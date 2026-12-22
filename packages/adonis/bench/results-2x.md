# 2.x performance results — @adonis-agora/payments

Branch `perf/next-major` (based on `perf/1x-2026-12`, `e74f296`) against `perf/1x-2026-12`.
It carries the 1.x prefetch handoff (single SELECT per existing webhook entity) plus the breaking
2.x change: reads on `LucidBillingStore` are served from a read-through cache **by default**.

## Breaking change and migration

- `LucidBillingStore` constructor and `lucidBillingStore()` options gain
  `cache?: boolean | BillingReadCacheOptions` (`{ ttlMs?: number; maxEntries?: number }`), exported
  `BillingReadCacheOptions`. Default `true`: 5000 ms TTL, 500 LRU entries.
- All 33 list / count / aggregate / point-read methods are cached per store instance by method +
  type-tagged, key-sorted arguments (Dates by timestamp). Identical concurrent in-flight reads
  coalesce onto one promise; rejections are not cached.
- Every write through the same store (`saveCustomer`, `saveSubscription`,
  `createManagedSubscription`, `updateManagedSubscription`, `savePayment`, `saveDispute`,
  `recordAuditEvent`, `recordWebhookEvent`, webhook status updates, `recordUsage`) clears the cache;
  schema cache resets clear it too. New `clearCache()` drops it manually; `cache: false` restores
  1.x behavior.
- **Staleness:** writes from another process, worker or raw query are not seen until the TTL
  expires. **Shared objects:** cached values (including returned lists/model instances) are shared
  between calls — treat reads as read-only; mutating one can corrupt later reads. 1.x returned fresh
  objects and always read the database.
  **Migration:** pass `cache: false` (or a short `ttlMs`) for multi-writer / strong-consistency
  readers, call `clearCache()` after out-of-band writes, and stop mutating returned read results.
- Deferred (not implemented): insert-first/raw upsert to remove the remaining write SELECTs, and
  batched webhook processing — both risk transaction/ordering changes for smaller gains.

## Setup

- Postgres 17.12 (ephemeral `postgres:17-alpine` container on `127.0.0.1:55434`). Node 24.22.2.
- Both checkouts built with `pnpm build` in separate worktrees; the same `bench/payments.mjs` runs
  against either via `BENCH_ROOT` and resolves `@adonisjs/lucid` / `@adonisjs/core` from the
  checkout under test.
- Shared box (8 cores); both sides pinned with `taskset -c 0-3`, interleaved 5 rounds (order
  alternates) under `flock /tmp/perfaudit-bench.lock`, median [min–max]. SQL statement counts are
  deterministic and primary; wall/CPU are noisy.

## Workload

Same as `results-1x.md`: 11 normalized webhook event types per event, a 200-event mixed batch, and
9 read scenarios over seeded tables (200 customers / 3,000 payments / 1,000 subscriptions /
300 disputes / 2,000 webhook events / 2,000 usage events). The read scenarios warm each query once
before counting, so the 2.x numbers measure the cached hit path (an uncached first call costs 1 SQL).

## Results (5 interleaved rounds, median [min–max])

| Metric | 1.x baseline | 2.x branch | Delta |
| --- | ---: | ---: | ---: |
| webhook succeeded_new: SQL / event | 4 [4–4] | 4 [4–4] | +0.0% |
| webhook failed_new: SQL / event | 4 [4–4] | 4 [4–4] | +0.0% |
| webhook refunded: SQL / event | 4 [4–4] | 4 [4–4] | +0.0% |
| webhook updated: SQL / event | 4 [4–4] | 4 [4–4] | +0.0% |
| webhook disputed: SQL / event | 6 [6–6] | 6 [6–6] | +0.0% |
| webhook dispute_warning_no_id: SQL / event | 4 [4–4] | 4 [4–4] | +0.0% |
| webhook dispute_closed_no_id: SQL / event | 6 [6–6] | 6 [6–6] | +0.0% |
| webhook dispute_closed_with_id: SQL / event | 6 [6–6] | 6 [6–6] | +0.0% |
| webhook subscription_created: SQL / event | 4 [4–4] | 4 [4–4] | +0.0% |
| webhook subscription_updated: SQL / event | 4 [4–4] | 4 [4–4] | +0.0% |
| webhook subscription_canceled: SQL / event | 4 [4–4] | 4 [4–4] | +0.0% |
| webhook mixed batch: SQL / event | 4.30 [4.30–4.30] | 4.30 [4.30–4.30] | +0.0% |
| webhook 200-event batch: wall (ms) | 2412.9 [2188.3–2798.8] | 2174.5 [1693.0–2381.5] | -9.9% |
| webhook 200-event batch: CPU (ms) | 599.8 [546.5–635.0] | 575.3 [491.6–601.3] | -4.1% |
| reads overview: SQL / 20 calls | 100 [100–100] | 0 [0–0] | -100.0% |
| reads overview: 20 calls wall (ms) | 81.15 [45.98–103.1] | 0.38 [0.34–0.49] | -99.5% |
| reads overview: 20 calls CPU (ms) | 23.05 [17.63–30.32] | 0.70 [0.40–1.17] | -97.0% |
| reads health: SQL / 20 calls | 220 [220–220] | 0 [0–0] | -100.0% |
| reads health: 20 calls wall (ms) | 130.5 [85.98–191.6] | 0.84 [0.58–1.18] | -99.4% |
| reads health: 20 calls CPU (ms) | 81.37 [74.27–93.30] | 1.13 [0.62–1.65] | -98.6% |
| reads listPayments: SQL / 100 calls | 100 [100–100] | 0 [0–0] | -100.0% |
| reads listPayments: 100 calls wall (ms) | 164.0 [126.8–263.2] | 0.19 [0.16–0.24] | -99.9% |
| reads listPayments: 100 calls CPU (ms) | 123.6 [116.9–133.8] | 0.27 [0.22–0.56] | -99.8% |
| reads listSubscriptions: SQL / 100 calls | 100 [100–100] | 0 [0–0] | -100.0% |
| reads listSubscriptions: 100 calls wall (ms) | 181.5 [158.8–279.4] | 0.16 [0.15–0.23] | -99.9% |
| reads listSubscriptions: 100 calls CPU (ms) | 120.4 [109.0–137.8] | 0.24 [0.16–0.75] | -99.8% |
| reads listDisputes: SQL / 100 calls | 100 [100–100] | 0 [0–0] | -100.0% |
| reads listDisputes: 100 calls wall (ms) | 137.8 [127.8–179.5] | 0.14 [0.14–0.20] | -99.9% |
| reads listDisputes: 100 calls CPU (ms) | 89.50 [83.34–94.53] | 0.22 [0.19–0.25] | -99.8% |
| reads disputesDue: SQL / 100 calls | 100 [100–100] | 0 [0–0] | -100.0% |
| reads disputesDue: 100 calls wall (ms) | 124.0 [98.45–136.7] | 0.15 [0.14–1.13] | -99.9% |
| reads disputesDue: 100 calls CPU (ms) | 92.25 [82.72–96.81] | 0.15 [0.14–0.33] | -99.8% |
| reads paymentTimeline: SQL / 100 calls | 200 [200–200] | 0 [0–0] | -100.0% |
| reads paymentTimeline: 100 calls wall (ms) | 73.02 [58.73–82.27] | 0.14 [0.12–0.21] | -99.8% |
| reads paymentTimeline: 100 calls CPU (ms) | 40.28 [35.27–43.98] | 0.14 [0.12–0.22] | -99.7% |
| reads arrears: SQL / 100 calls | 100 [100–100] | 0 [0–0] | -100.0% |
| reads arrears: 100 calls wall (ms) | 66.95 [46.56–86.34] | 0.40 [0.27–0.52] | -99.4% |
| reads arrears: 100 calls CPU (ms) | 41.84 [29.10–43.59] | 0.55 [0.32–0.64] | -98.7% |
| reads findPaymentByExternalReference: SQL / 100 calls | 100 [100–100] | 0 [0–0] | -100.0% |
| reads findPaymentByExternalReference: 100 calls wall (ms) | 50.44 [34.47–62.03] | 0.13 [0.12–0.21] | -99.7% |
| reads findPaymentByExternalReference: 100 calls CPU (ms) | 24.49 [19.09–28.06] | 0.21 [0.13–0.33] | -99.1% |

## Per-optimization notes

- **Read-through cache on all 33 `LucidBillingStore` read methods (breaking, on by default).**
  Repeated identical reads (dashboard overview/health polling, list pages, point lookups) are
  served from memory: every measured read scenario drops to 0 SQL after its warm-up call
  (`-100%`), with wall `-99.4%` to `-99.9%` and CPU `-97.0%` to `-99.8%`. This is a cache-hit
  benchmark; the first call per key still pays the original SQL.
- **Webhook paths:** SQL counts match 1.x exactly (`4.30` per mixed-batch event, per-event counts
  unchanged) because writes clear the cache and webhook processing reads fresh rows. Batch wall
  `-9.9%` / CPU `-4.1%` overlap across rounds and are treated as shared-box noise.
- **1.x prefetch handoff remains** in this branch (e.g. refunded/updated `5→4`, canceled `5→4`,
  dispute closed without id `8→6` versus `origin/master`; see `results-1x.md`).

## Reproduce

```sh
# both perf-1x-2026-12 and perf-next-major built with pnpm build
cd /home/dudousxd/personal/oss/adonis/adonis-payments-worktrees/perf-next-major
flock /tmp/perfaudit-bench.lock -c 'BENCH_BASE=/home/dudousxd/personal/oss/adonis/adonis-payments-worktrees/perf-1x-2026-12 \
  node packages/adonis/bench/compare.mjs 5'
# single side / scenario subset:
BENCH_ROOT=/path/to/checkout node packages/adonis/bench/payments.mjs reads
```
