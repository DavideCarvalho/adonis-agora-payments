/**
 * Reproducible benchmark for @adonis-agora/payments' webhook + billing-read hot paths.
 *
 * Runs against this checkout by default, or against any built checkout through BENCH_ROOT:
 *
 *   BENCH_ROOT=/path/to/adonis-payments-worktrees/perf-baseline node packages/adonis/bench/payments.mjs
 *
 * Postgres comes from PAYMENTS_BENCH_PG_URL (default: the ephemeral perf-payments-pg-202612
 * container on 127.0.0.1:55434). Every run uses its own throwaway schema, created before and
 * dropped after. Use bench/compare.mjs for interleaved wall-clock A/B under flock.
 *
 * Scenarios:
 *   webhook — WebhookProcessor over LucidBillingStore, SQL per normalized event type plus a
 *             mixed 10-event batch (deterministic SQL and wall/CPU throughput)
 *   reads   — billingOverview, billingHealth, list queries, payment timeline and arrears over
 *             seeded rows
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.env.BENCH_ROOT
  ? join(process.env.BENCH_ROOT, 'packages/adonis')
  : join(import.meta.dirname, '..');

// Resolve framework packages from the checkout under test: baseline and branch each bring their
// own @adonisjs/lucid / @adonisjs/core instances, and mixing two copies of Lucid breaks the
// BaseModel adapter lookup.
const targetRequire = createRequire(join(ROOT, 'package.json'));
const dep = (specifier) => import(pathToFileURL(targetRequire.resolve(specifier)).href);
const { Emitter } = await dep('@adonisjs/core/events');
const { AppFactory } = await dep('@adonisjs/core/factories/app');
const { LoggerFactory } = await dep('@adonisjs/core/factories/logger');
const { Database } = await dep('@adonisjs/lucid/database');
const { BaseModel } = await dep('@adonisjs/lucid/orm');
const PG_URL =
  process.env.PAYMENTS_BENCH_PG_URL ?? 'postgres://postgres:postgres@127.0.0.1:55434/postgres';
const JSON_ONLY = process.env.BENCH_JSON === '1';

const mod = (path) => import(pathToFileURL(join(ROOT, 'dist/src', path)).href);

const [
  { LucidBillingStore },
  { WebhookProcessor },
  { billingOverview },
  { billingHealth },
  { arrears },
] = await Promise.all([
  mod('billing/lucid_billing_store.js'),
  mod('billing/webhook_processor.js'),
  mod('billing/billing_overview.js'),
  mod('billing/billing_health.js'),
  mod('billing/arrears.js'),
]);

const SCHEMA = `bench_payments_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
const app = new AppFactory().create(new URL('./', import.meta.url), () => {});
await app.init();

function openDb(searchPath, pool = 4) {
  const db = new Database(
    {
      connection: 'bench',
      connections: {
        bench: {
          client: 'pg',
          connection: { connectionString: PG_URL },
          ...(searchPath ? { searchPath: [searchPath] } : {}),
          pool: { min: 0, max: pool },
        },
      },
    },
    new LoggerFactory().create(),
    new Emitter(app),
  );
  BaseModel.useAdapter(db.modelAdapter());
  return db;
}

function countStatements(db) {
  let n = 0;
  db.connection()
    .getWriteClient()
    .on('query', () => {
      n += 1;
    });
  return {
    count: () => n,
    clear: () => {
      n = 0;
    },
  };
}

const nowCpu = () => process.cpuUsage();
const elapsedCpu = (c0) => {
  const u = process.cpuUsage(c0);
  return Number(((u.user + u.system) / 1000).toFixed(2));
};
const elapsedMs = (t0) => Number((performance.now() - t0).toFixed(2));

let eventSeq = 0;
function event(type, data) {
  eventSeq += 1;
  return {
    id: `evt_${eventSeq}_${type}`,
    provider: 'asaas',
    type,
    data,
    raw: { id: `evt_${eventSeq}_${type}`, type },
  };
}

const results = {};

async function runWebhook(db) {
  const store = new LucidBillingStore();
  // Trigger schema creation + all column/table probes outside the measured regions.
  await store.ensureSchema();
  await store.findCustomerByGatewayId('warm');

  const paidAt = new Date('2026-01-15T10:00:00.000Z');
  await store.savePayment({
    gatewayId: 'pay_refund',
    provider: 'asaas',
    status: 'paid',
    amount: 10_000,
    currency: 'BRL',
    customerId: 'cus_1',
    externalReference: 'order-refund',
    paidAt,
  });
  await store.savePayment({
    gatewayId: 'pay_update',
    provider: 'asaas',
    status: 'paid',
    amount: 10_000,
    currency: 'BRL',
    customerId: 'cus_1',
    externalReference: 'order-update',
    paidAt,
  });
  await store.savePayment({
    gatewayId: 'pay_dispute',
    provider: 'asaas',
    status: 'paid',
    amount: 10_000,
    currency: 'BRL',
    customerId: 'cus_1',
    externalReference: 'order-dispute',
    paidAt,
  });
  await store.savePayment({
    gatewayId: 'pay_close',
    provider: 'asaas',
    status: 'disputed',
    amount: 10_000,
    currency: 'BRL',
    customerId: 'cus_1',
    externalReference: 'order-close',
    paidAt,
  });
  await store.savePayment({
    gatewayId: 'pay_close_id',
    provider: 'asaas',
    status: 'disputed',
    amount: 10_000,
    currency: 'BRL',
    customerId: 'cus_1',
    externalReference: 'order-close-id',
    paidAt,
  });
  await store.savePayment({
    gatewayId: 'pay_warn',
    provider: 'asaas',
    status: 'paid',
    amount: 10_000,
    currency: 'BRL',
    customerId: 'cus_1',
    externalReference: 'order-warn',
    paidAt,
  });
  await store.savePayment({
    gatewayId: 'pay_batch_dispute',
    provider: 'asaas',
    status: 'paid',
    amount: 10_000,
    currency: 'BRL',
    customerId: 'cus_1',
    externalReference: 'order-batch-dispute',
    paidAt,
  });
  await store.savePayment({
    gatewayId: 'pay_batch_close',
    provider: 'asaas',
    status: 'disputed',
    amount: 10_000,
    currency: 'BRL',
    customerId: 'cus_1',
    externalReference: 'order-batch-close',
    paidAt,
  });
  await store.saveSubscription({
    gatewayId: 'sub_cancel',
    provider: 'asaas',
    customerId: 'cus_1',
    status: 'active',
    planId: 'plan-1',
    amount: 4990,
    currency: 'BRL',
    cycle: 'MONTHLY',
  });
  await store.saveSubscription({
    gatewayId: 'sub_update',
    provider: 'asaas',
    customerId: 'cus_1',
    status: 'active',
    planId: 'plan-1',
    amount: 4990,
    currency: 'BRL',
    cycle: 'MONTHLY',
  });
  await store.saveDispute({
    gatewayId: 'dispute:asaas:pay_warn',
    paymentGatewayId: 'pay_warn',
    provider: 'asaas',
    status: 'warning',
    reason: 'fraud',
    evidenceDueBy: new Date(Date.now() + 48 * 3600_000),
  });
  await store.saveDispute({
    gatewayId: 'dispute:asaas:pay_close',
    paymentGatewayId: 'pay_close',
    provider: 'asaas',
    status: 'open',
    reason: 'fraud',
    evidenceDueBy: new Date(Date.now() + 48 * 3600_000),
  });
  await store.saveDispute({
    gatewayId: 'dp_close_id',
    paymentGatewayId: 'pay_close_id',
    provider: 'asaas',
    status: 'open',
    reason: 'fraud',
    evidenceDueBy: new Date(Date.now() + 48 * 3600_000),
  });
  await store.saveDispute({
    gatewayId: 'dp_batch_close',
    paymentGatewayId: 'pay_batch_close',
    provider: 'asaas',
    status: 'open',
    reason: 'fraud',
    evidenceDueBy: new Date(Date.now() + 48 * 3600_000),
  });
  await store.saveDispute({
    gatewayId: 'dispute:asaas:pay_batch_warn',
    paymentGatewayId: 'pay_batch_dispute',
    provider: 'asaas',
    status: 'warning',
    reason: 'fraud',
    evidenceDueBy: new Date(Date.now() + 48 * 3600_000),
  });

  const processor = new WebhookProcessor({ store });
  // Warm every lazy path (column probes already cached; ensure model instances booted).
  await processor.process(
    event('payment.succeeded', { gatewayId: 'pay_warm', amount: 100, currency: 'BRL' }),
  );
  // Warm the refunded_amount column probe too.
  await store.savePayment({
    gatewayId: 'pay_warm',
    provider: 'asaas',
    status: 'paid',
    amount: 100,
    currency: 'BRL',
    refundedAmount: 0,
  });

  const sql = countStatements(db);
  const perEvent = {};
  const measure = async (name, type, data) => {
    sql.clear();
    const ok = await processor.process(event(type, data));
    perEvent[name] = { sql: sql.count(), ok };
  };

  await measure('succeeded_new', 'payment.succeeded', {
    gatewayId: 'pay_new_success',
    amount: 12_000,
    currency: 'BRL',
    customerId: 'cus_1',
    externalReference: 'order-new',
    paidAt: paidAt.toISOString(),
  });
  await measure('failed_new', 'payment.failed', {
    gatewayId: 'pay_new_failed',
    amount: 12_000,
    currency: 'BRL',
    customerId: 'cus_1',
    reason: 'card declined',
  });
  await measure('refunded', 'payment.refunded', {
    gatewayId: 'pay_refund',
    amount: 10_000,
    currency: 'BRL',
  });
  await measure('updated', 'payment.updated', {
    gatewayId: 'pay_update',
    amount: 10_000,
    currency: 'BRL',
    status: 'paid',
    refundedAmount: 1_000,
  });
  await measure('disputed', 'payment.disputed', {
    gatewayId: 'pay_dispute',
    amount: 10_000,
    currency: 'BRL',
    disputeId: 'dp_bench',
    reason: 'fraud',
  });
  await measure('dispute_warning_no_id', 'payment.dispute_warning', {
    gatewayId: 'pay_warn',
    reason: 'fraud',
    actionableUntil: new Date(Date.now() + 24 * 3600_000).toISOString(),
  });
  await measure('dispute_closed_no_id', 'payment.dispute_closed', {
    gatewayId: 'pay_close',
    outcome: 'won',
  });
  await measure('dispute_closed_with_id', 'payment.dispute_closed', {
    gatewayId: 'pay_close_id',
    disputeId: 'dp_close_id',
    outcome: 'won',
  });
  await measure('subscription_created', 'subscription.created', {
    gatewayId: 'sub_new',
    customerId: 'cus_1',
    status: 'active',
    planId: 'plan-1',
    amount: 4990,
    currency: 'BRL',
    cycle: 'MONTHLY',
  });
  await measure('subscription_updated', 'subscription.updated', {
    gatewayId: 'sub_update',
    customerId: 'cus_1',
    status: 'active',
    planId: 'plan-1',
    amount: 6990,
    currency: 'BRL',
    cycle: 'MONTHLY',
  });
  await measure('subscription_canceled', 'subscription.canceled', {
    gatewayId: 'sub_cancel',
    customerId: 'cus_1',
    status: 'canceled',
    planId: 'plan-1',
  });

  // Mixed 10-event batch. Every event type keeps a stable SQL count across repetitions.
  const batchEvents = () => [
    event('payment.succeeded', {
      gatewayId: `pay_batch_success_${eventSeq}`,
      amount: 12_000,
      currency: 'BRL',
      customerId: 'cus_1',
      externalReference: 'order-batch',
      paidAt: paidAt.toISOString(),
    }),
    event('payment.failed', {
      gatewayId: `pay_batch_failed_${eventSeq}`,
      amount: 12_000,
      currency: 'BRL',
      customerId: 'cus_1',
      reason: 'card declined',
    }),
    event('payment.refunded', {
      gatewayId: 'pay_refund',
      amount: 10_000,
      currency: 'BRL',
    }),
    event('payment.updated', {
      gatewayId: 'pay_update',
      amount: 10_000,
      currency: 'BRL',
      status: 'paid',
      refundedAmount: 1_000,
    }),
    event('payment.disputed', {
      gatewayId: 'pay_batch_dispute',
      amount: 10_000,
      currency: 'BRL',
      disputeId: 'dp_batch',
      reason: 'fraud',
    }),
    event('payment.dispute_warning', {
      gatewayId: 'pay_batch_dispute',
      reason: 'fraud',
      actionableUntil: new Date(Date.now() + 24 * 3600_000).toISOString(),
    }),
    event('payment.dispute_closed', {
      gatewayId: 'pay_batch_close',
      disputeId: 'dp_batch_close',
      outcome: 'expired',
    }),
    event('subscription.created', {
      gatewayId: `sub_batch_new_${eventSeq}`,
      customerId: 'cus_1',
      status: 'active',
      planId: 'plan-1',
      amount: 4990,
      currency: 'BRL',
      cycle: 'MONTHLY',
    }),
    event('subscription.updated', {
      gatewayId: 'sub_update',
      customerId: 'cus_1',
      status: 'active',
      planId: 'plan-1',
      amount: 6990,
      currency: 'BRL',
      cycle: 'MONTHLY',
    }),
    event('subscription.canceled', {
      gatewayId: 'sub_cancel',
      customerId: 'cus_1',
      status: 'canceled',
      planId: 'plan-1',
    }),
  ];

  // Warm the batch rows (the disputed row creates dp_batch; the warning row exists).
  const warmBatch = batchEvents();
  for (const e of warmBatch) await processor.process(e);

  const CYCLES = 20;
  sql.clear();
  const c0 = nowCpu();
  const t0 = performance.now();
  for (let i = 0; i < CYCLES; i += 1) {
    for (const e of batchEvents()) await processor.process(e);
  }
  const batchMs = elapsedMs(t0);
  const batchCpuMs = elapsedCpu(c0);
  const batchSql = sql.count();

  results.webhook = {
    perEvent,
    batch: {
      cycles: CYCLES,
      events: CYCLES * 10,
      sql: batchSql,
      sqlPerEvent: Number((batchSql / (CYCLES * 10)).toFixed(3)),
      ms: batchMs,
      cpuMs: batchCpuMs,
    },
  };
}

async function runReads(db) {
  const store = new LucidBillingStore();
  await store.ensureSchema();
  await store.findCustomerByGatewayId('warm');

  const base = 1_700_000_000_000;
  const customers = [];
  for (let i = 0; i < 200; i += 1) {
    customers.push({
      id: `c-${i}`,
      owner_type: 'User',
      owner_id: String(i % 50),
      gateway_id: `cus_${i}`,
      provider: 'asaas',
      email: `u${i}@example.com`,
      name: `User ${i}`,
      tax_id: null,
      metadata: JSON.stringify({}),
      created_at: new Date(base + i * 1000),
      updated_at: new Date(base + i * 1000),
    });
  }
  await db.table('billing_customers').multiInsert(customers);

  const payments = [];
  for (let i = 0; i < 3000; i += 1) {
    const status = i % 5 === 0 ? 'failed' : i % 7 === 0 ? 'pending' : 'paid';
    const created = base + i * 1000;
    payments.push({
      id: `p-${i}`,
      gateway_id: `pay_${i}`,
      provider: 'asaas',
      status,
      amount: 1000 + (i % 100) * 100,
      currency: 'BRL',
      customer_id: `cus_${i % 200}`,
      subscription_id: `sub_${i % 300}`,
      external_reference: `order-${i % 500}`,
      refunded_amount: i % 11 === 0 ? 100 : null,
      payload: JSON.stringify({ id: `pay_${i}` }),
      paid_at: status === 'paid' ? new Date(created) : null,
      created_at: new Date(created),
      updated_at: new Date(created),
    });
  }
  for (let i = 0; i < payments.length; i += 1000) {
    await db.table('billing_payments').multiInsert(payments.slice(i, i + 1000));
  }

  const subs = [];
  for (let i = 0; i < 1000; i += 1) {
    const created = base + i * 2000;
    const managed = i % 2 === 0;
    const due = i % 10 === 0 ? new Date(base + 1000) : null;
    subs.push({
      id: `s-${i}`,
      gateway_id: managed ? null : `sub_${i}`,
      provider: 'asaas',
      status: i % 9 === 0 ? 'canceled' : 'active',
      plan_id: `plan_${i % 3}`,
      customer_id: `cus_${i % 200}`,
      trial_ends_at: null,
      ends_at: null,
      payload: JSON.stringify({ id: `s-${i}` }),
      created_at: new Date(created),
      updated_at: new Date(created),
      managed,
      amount: 4990,
      currency: 'BRL',
      cycle: i % 3 === 0 ? 'YEARLY' : 'MONTHLY',
      method: 'pix',
      description: null,
      external_reference: `order-${i}`,
      current_period_start: new Date(created),
      current_period_end: new Date(created + 30 * 86400_000),
      next_charge_at: due,
      cancel_at_period_end: false,
      last_renewal_error: i % 13 === 0 ? 'declined' : null,
      last_renewal_attempt_at: i % 13 === 0 ? new Date(base) : null,
      renewal_failure_count: i % 13 === 0 ? 1 : 0,
      payment_method_id: 'pm_1',
    });
  }
  for (let i = 0; i < subs.length; i += 500) {
    await db.table('billing_subscriptions').multiInsert(subs.slice(i, i + 500));
  }

  const disputes = [];
  for (let i = 0; i < 300; i += 1) {
    const created = base + i * 5000;
    disputes.push({
      id: `d-${i}`,
      gateway_id: `dp_${i}`,
      payment_gateway_id: `pay_${i % 3000}`,
      provider: 'asaas',
      status: i % 3 === 0 ? 'open' : i % 3 === 1 ? 'warning' : 'won',
      reason: 'fraud',
      amount: 5000,
      currency: 'BRL',
      evidence_due_by: new Date(base + 48 * 3600_000 + i * 1000),
      outcome: i % 3 === 2 ? 'won' : null,
      opened_at: new Date(created),
      closed_at: i % 3 === 2 ? new Date(created + 1000) : null,
      payload: JSON.stringify({ id: `dp_${i}` }),
      created_at: new Date(created),
      updated_at: new Date(created),
    });
  }
  await db.table('billing_disputes').multiInsert(disputes);

  const webhooks = [];
  for (let i = 0; i < 2000; i += 1) {
    const created = base + i * 500;
    webhooks.push({
      id: `w-${i}`,
      gateway_event_id: `evt_seed_${i}`,
      provider: 'asaas',
      type: 'payment.succeeded',
      status: i % 10 === 0 ? 'failed' : 'processed',
      payload: JSON.stringify({ id: `evt_seed_${i}`, payment: { id: `pay_${i % 3000}` } }),
      normalized: JSON.stringify({ gatewayId: `pay_${i % 3000}` }),
      payment_gateway_id: `pay_${i % 3000}`,
      error: i % 10 === 0 ? 'handler bug' : null,
      created_at: new Date(created),
      updated_at: new Date(created),
    });
  }
  for (let i = 0; i < webhooks.length; i += 1000) {
    await db.table('billing_webhook_events').multiInsert(webhooks.slice(i, i + 1000));
  }

  const usage = [];
  for (let i = 0; i < 2000; i += 1) {
    usage.push({
      id: `u-${i}`,
      subscription_id: `sub_${i % 300}`,
      customer_id: `cus_${i % 200}`,
      scope_type: null,
      scope_id: null,
      meter: `meter_${i % 4}`,
      quantity: 1 + (i % 10),
      metadata: JSON.stringify({}),
      recorded_at: new Date(base + i * 1000),
      updated_at: new Date(base + i * 1000),
    });
  }
  for (let i = 0; i < usage.length; i += 1000) {
    await db.table('billing_usage_events').multiInsert(usage.slice(i, i + 1000));
  }

  const audit = [];
  for (let i = 0; i < 300; i += 1) {
    audit.push({
      id: `a-${i}`,
      action: i % 2 === 0 ? 'webhook.rejected' : 'payment.refunded',
      actor: null,
      provider: 'asaas',
      subject_type: 'payment',
      subject_id: `pay_${i}`,
      amount: null,
      currency: null,
      message: null,
      metadata: JSON.stringify({}),
      created_at: new Date(base + i * 1000),
      updated_at: new Date(base + i * 1000),
    });
  }
  await db.table('billing_audit_events').multiInsert(audit);
  await db.rawQuery('ANALYZE billing_customers');
  await db.rawQuery('ANALYZE billing_payments');
  await db.rawQuery('ANALYZE billing_subscriptions');
  await db.rawQuery('ANALYZE billing_disputes');
  await db.rawQuery('ANALYZE billing_webhook_events');
  await db.rawQuery('ANALYZE billing_usage_events');
  await db.rawQuery('ANALYZE billing_audit_events');

  const from = new Date(base - 30 * 86400_000);
  const to = new Date(base + 1000 * 86400_000);
  const now = new Date(base + 3600_000);
  const sql = countStatements(db);

  const ops = [
    ['overview', 20, () => billingOverview(store, { from, to })],
    ['health', 20, () => billingHealth(store, { now })],
    ['listPayments', 100, () => store.listPayments({ status: 'paid', size: 25 })],
    ['listSubscriptions', 100, () => store.listSubscriptions({ status: 'active', size: 25 })],
    ['listDisputes', 100, () => store.listDisputes({ status: 'open', size: 25 })],
    ['disputesDue', 100, () => store.listDisputesDueWithin({ withinHours: 72, now, size: 20 })],
    ['paymentTimeline', 100, () => store.listWebhookEventsForPayment('pay_0', { size: 20 })],
    ['arrears', 100, () => arrears({ externalReference: 'order-0', store })],
    ['findPaymentByExternalReference', 100, () => store.findPaymentByExternalReference('order-0')],
  ];

  // Warm all reads before counting.
  for (const [, , fn] of ops) await fn();

  const readResults = {};
  for (const [name, iterations, fn] of ops) {
    sql.clear();
    const c0 = nowCpu();
    const t0 = performance.now();
    for (let i = 0; i < iterations; i += 1) await fn();
    readResults[name] = {
      sql: sql.count(),
      iterations,
      ms: elapsedMs(t0),
      cpuMs: elapsedCpu(c0),
    };
  }
  results.reads = readResults;
}

const admin = openDb(undefined, 1);
let db;
try {
  await admin.rawQuery(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
  await admin.rawQuery(`CREATE SCHEMA "${SCHEMA}"`);
  db = openDb(SCHEMA, 4);

  const scenarios = process.argv.slice(2);
  const run = scenarios.length > 0 ? scenarios : ['webhook', 'reads'];
  const runners = { webhook: runWebhook, reads: runReads };
  for (const name of run) {
    const runner = runners[name];
    if (!runner) throw new Error(`Unknown scenario: ${name}`);
    await runner(db);
  }
  console.log(JSON.stringify(results));
} finally {
  try {
    if (db) await db.manager.closeAll();
    await admin.rawQuery(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await admin.manager.closeAll();
  } catch (error) {
    if (!JSON_ONLY) console.error('cleanup:', error);
  }
}
