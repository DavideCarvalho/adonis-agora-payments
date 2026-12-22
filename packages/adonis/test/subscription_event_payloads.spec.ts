import { afterEach, beforeEach, expect, it } from 'vitest';
import { WebhookProcessor } from '../src/billing/webhook_processor.js';
import { publishSubscriptionDiagnostics } from '../src/diagnostics.js';
import { FakePaymentsDriver } from '../src/testing/fake_payments_driver.js';
import { InMemoryBillingStore } from '../src/testing/in_memory_billing_store.js';
import type { Subscription, WebhookEvent } from '../src/types.js';

const EMIT = Symbol.for('@agora/diagnostics:emit');
const slot = globalThis as Record<symbol, unknown>;
let events: Array<[string, unknown]>;
beforeEach(() => {
  events = [];
  slot[EMIT] = (_lib: string, event: string, payload: unknown) => {
    if (event.startsWith('subscription.')) events.push([event, payload]);
  };
});
afterEach(() => {
  delete slot[EMIT];
});

const who = { gatewayId: 'sub_1', provider: 'stripe', customerId: 'cus_1' };

it('a webhook says whose subscription it is, and its plan when the gateway sent it', async () => {
  const processor = new WebhookProcessor({
    store: new InMemoryBillingStore(),
    driver: new FakePaymentsDriver(),
  });
  const { provider, ...ids } = who;
  const send = (type: WebhookEvent['type'], data: object) =>
    processor.process({
      id: `evt_${events.length}`,
      provider,
      type,
      data: { ...ids, ...data },
      raw: {},
    });
  await send('subscription.created', { status: 'active', planId: 'pro' });
  await send('subscription.updated', { status: 'past_due' });
  await send('subscription.canceled', { status: 'canceled' });
  expect(events).toEqual([
    ['subscription.created', { ...who, status: 'active', planId: 'pro' }],
    ['subscription.updated', { ...who, status: 'past_due' }],
    ['subscription.canceled', who],
  ]);
});

it('so does a cancellation through the API', () => {
  publishSubscriptionDiagnostics(
    { ...who, planId: 'pro', status: 'canceled' } as Subscription,
    'subscription.canceled',
  );
  expect(events).toEqual([['subscription.canceled', who]]);
});
