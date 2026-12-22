# 1.x performance results — @adonis-agora/payments

Branch `perf/1x-2026-12` against `origin/master` (`2bbeee0`). No public export, signature, config,
default, event, error, schema or wire-format change: webhook handlers hand the row they already
loaded to the Lucid store so saves do not SELECT the same payment/subscription/dispute twice.

## Setup

- Postgres 17.12 (ephemeral `postgres:17-alpine` container on `127.0.0.1:55434`). Redis 7 was used by
  the test suite only. Node 24.22.2.
- Baseline is `origin/master` built with `pnpm build` in a separate worktree
  (`adonis-payments-worktrees/perf-baseline`). The same script runs against both checkouts through
  `BENCH_ROOT` and resolves `@adonisjs/lucid` / `@adonisjs/core` from the checkout under test so
  each side uses its own module instances.
- The box is shared (8 cores, other agents/containers). Both sides are pinned with `taskset -c 0-3`,
  run **interleaved** (5 rounds, order alternates) under `flock /tmp/perfaudit-bench.lock`, and
  reported as **median [min–max]**. Statement counts are deterministic and are the primary evidence;
  wall/CPU on this box are noisy.
- SQL statements are counted on Knex's `query` event on the benchmark connection.

## Workload

| Scenario | What it runs |
| --- | --- |
| `webhook` per-event | `WebhookProcessor.process` over `LucidBillingStore` for 11 normalized event types: new `payment.succeeded`, new `payment.failed`, `payment.refunded` of an existing row, `payment.updated` of an existing row, `payment.disputed`, dispute warning without id, dispute closed without id, dispute closed with id, `subscription.created`, `subscription.updated`, `subscription.canceled` |
| `webhook` batch | 20 cycles × 10 mixed events = 200 events through one processor |
| `reads` | Seeded 200 customers / 3,000 payments / 1,000 subscriptions / 300 disputes / 2,000 webhook events / 2,000 usage events: `billingOverview` (20), `billingHealth` (20), `listPayments`, `listSubscriptions`, `listDisputes`, `listDisputesDueWithin`, `listWebhookEventsForPayment`, `arrears`, `findPaymentByExternalReference` (100 calls each) |

## Results (5 interleaved rounds, median [min–max])

| Metric | Baseline | Branch | Delta |
| --- | ---: | ---: | ---: |
| webhook succeeded_new: SQL / event | 4 [4–4] | 4 [4–4] | +0.0% |
| webhook failed_new: SQL / event | 4 [4–4] | 4 [4–4] | +0.0% |
| webhook refunded: SQL / event | 5 [5–5] | 4 [4–4] | -20.0% |
| webhook updated: SQL / event | 5 [5–5] | 4 [4–4] | -20.0% |
| webhook disputed: SQL / event | 7 [7–7] | 6 [6–6] | -14.3% |
| webhook dispute_warning_no_id: SQL / event | 5 [5–5] | 4 [4–4] | -20.0% |
| webhook dispute_closed_no_id: SQL / event | 8 [8–8] | 6 [6–6] | -25.0% |
| webhook dispute_closed_with_id: SQL / event | 7 [7–7] | 6 [6–6] | -14.3% |
| webhook subscription_created: SQL / event | 4 [4–4] | 4 [4–4] | +0.0% |
| webhook subscription_updated: SQL / event | 4 [4–4] | 4 [4–4] | +0.0% |
| webhook subscription_canceled: SQL / event | 5 [5–5] | 4 [4–4] | -20.0% |
| webhook mixed batch: SQL / event | 4.80 [4.80–4.80] | 4.30 [4.30–4.30] | -10.4% |
| webhook 200-event batch: wall (ms) | 2413.4 [1761.2–3065.7] | 2337.6 [2146.9–3068.3] | -3.1% |
| webhook 200-event batch: CPU (ms) | 578.2 [509.5–715.2] | 582.4 [520.2–605.7] | +0.7% |
| reads overview: SQL / 20 calls | 100 [100–100] | 100 [100–100] | +0.0% |
| reads overview: 20 calls wall (ms) | 80.03 [44.84–117.7] | 64.39 [55.01–133.7] | -19.5% |
| reads overview: 20 calls CPU (ms) | 23.42 [18.82–29.79] | 20.27 [19.28–29.11] | -13.5% |
| reads health: SQL / 20 calls | 220 [220–220] | 220 [220–220] | +0.0% |
| reads health: 20 calls wall (ms) | 123.0 [85.40–211.7] | 104.8 [93.37–400.7] | -14.8% |
| reads health: 20 calls CPU (ms) | 77.26 [72.25–88.68] | 76.75 [72.71–107.3] | -0.7% |
| reads listPayments: SQL / 100 calls | 100 [100–100] | 100 [100–100] | +0.0% |
| reads listPayments: 100 calls wall (ms) | 212.6 [110.1–298.7] | 240.0 [133.9–644.5] | +12.9% |
| reads listPayments: 100 calls CPU (ms) | 139.4 [103.1–162.5] | 150.7 [127.1–151.8] | +8.1% |
| reads listSubscriptions: SQL / 100 calls | 100 [100–100] | 100 [100–100] | +0.0% |
| reads listSubscriptions: 100 calls wall (ms) | 220.4 [159.3–439.1] | 240.3 [193.1–483.3] | +9.0% |
| reads listSubscriptions: 100 calls CPU (ms) | 132.9 [122.8–165.7] | 120.9 [119.8–170.8] | -9.0% |
| reads listDisputes: SQL / 100 calls | 100 [100–100] | 100 [100–100] | +0.0% |
| reads listDisputes: 100 calls wall (ms) | 168.5 [126.7–222.3] | 246.0 [184.8–391.7] | +46.0% |
| reads listDisputes: 100 calls CPU (ms) | 93.62 [81.71–109.4] | 104.4 [93.31–138.3] | +11.5% |
| reads disputesDue: SQL / 100 calls | 100 [100–100] | 100 [100–100] | +0.0% |
| reads disputesDue: 100 calls wall (ms) | 166.3 [118.1–262.9] | 178.7 [115.5–764.9] | +7.4% |
| reads disputesDue: 100 calls CPU (ms) | 111.7 [97.65–143.4] | 96.69 [91.34–136.4] | -13.4% |
| reads paymentTimeline: SQL / 100 calls | 200 [200–200] | 200 [200–200] | +0.0% |
| reads paymentTimeline: 100 calls wall (ms) | 107.3 [73.51–120.3] | 126.0 [67.12–285.7] | +17.5% |
| reads paymentTimeline: 100 calls CPU (ms) | 41.31 [35.77–50.57] | 47.45 [35.25–61.60] | +14.9% |
| reads arrears: SQL / 100 calls | 100 [100–100] | 100 [100–100] | +0.0% |
| reads arrears: 100 calls wall (ms) | 87.01 [68.12–105.5] | 154.1 [62.47–202.2] | +77.1% |
| reads arrears: 100 calls CPU (ms) | 48.10 [41.59–54.66] | 46.24 [39.62–57.87] | -3.9% |
| reads findPaymentByExternalReference: SQL / 100 calls | 100 [100–100] | 100 [100–100] | +0.0% |
| reads findPaymentByExternalReference: 100 calls wall (ms) | 51.79 [36.57–59.99] | 47.29 [33.48–88.06] | -8.7% |
| reads findPaymentByExternalReference: 100 calls CPU (ms) | 22.62 [18.54–24.69] | 20.25 [16.86–24.78] | -10.5% |

## Per-optimization notes

- **Single SELECT per existing webhook entity** (`src/billing/prefetch.ts`,
  `webhook_processor.ts`, `lucid_billing_store.ts`). The refunded / updated / disputed / closed /
  canceled handlers and the dispute-id lookup already read the existing row to decide whether to
  write and to carry forward fields; `savePayment` / `saveSubscription` / `saveDispute` then looked
  the same row up again by gateway id. Handlers now attach the loaded row under a module-private,
  non-enumerable symbol; `LucidBillingStore` reuses it only when it is an instance of its own model
  class, otherwise falls back to the original lookup. Custom and in-memory stores ignore the symbol
  and keep their own behavior. Writes, hooks, timestamps, absent-vs-null handling, returned rows and
  concurrency semantics are unchanged.
- Deterministic SQL per event: refunded `5→4`, updated `5→4`, disputed `7→6`, dispute warning
  without id `5→4`, dispute closed without id `8→6`, dispute closed with id `7→6`, subscription
  canceled `5→4`; new-row events stay at 4. Mixed batch: `4.80→4.30` SQL/event (`-10.4%`), 200
  events `960→860` statements.
- `reads` paths are untouched: SQL counts are identical; wall/CPU medians move in both directions
  across runs and are shared-box noise.
- Batch wall/CPU stayed within noise on this loaded box; the deterministic statement reduction is
  the primary result.

## Reproduce

```sh
# baseline worktree at origin/master, both built with pnpm build
cd /home/dudousxd/personal/oss/adonis/adonis-payments-worktrees/perf-1x-2026-12
flock /tmp/perfaudit-bench.lock -c 'BENCH_BASE=/home/dudousxd/personal/oss/adonis/adonis-payments-worktrees/perf-baseline \
  node packages/adonis/bench/compare.mjs 5'
# single side / smoke:
BENCH_ROOT=/path/to/checkout node packages/adonis/bench/payments.mjs
```
