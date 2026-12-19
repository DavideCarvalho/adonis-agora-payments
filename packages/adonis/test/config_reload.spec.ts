import { configProvider } from '@adonisjs/core';
import type { ApplicationService } from '@adonisjs/core/types';
import { afterEach, describe, expect, it } from 'vitest';
import PaymentsProvider from '../providers/payments_provider.js';
import { WebhookDispatcher } from '../src/billing/webhook_dispatcher.js';
import type { PaymentsConfig } from '../src/define_config.js';
import type { InvoiceProvider } from '../src/invoice/invoice_provider.js';
import { PaymentsManager } from '../src/payments_manager.js';
import {
  findWebhookDispatcher,
  getBillingStore,
  getPayments,
  resetBillingStore,
  resetPayments,
  setWebhookDispatcher,
} from '../src/services/main.js';
import { FakePaymentsDriver } from '../src/testing/fake_payments_driver.js';
import { InMemoryBillingStore } from '../src/testing/in_memory_billing_store.js';

afterEach(() => {
  resetPayments();
  resetBillingStore();
  setWebhookDispatcher(undefined);
});

/** An `ApplicationService` stand-in for booting the real provider. */
function fakeApp(getConfig: () => unknown): ApplicationService {
  const bindings = new Map<unknown, () => Promise<unknown> | unknown>();
  bindings.set('logger', () => ({ info: () => {}, warn: () => {} }));
  return {
    config: {
      get: (key: string, fallback?: unknown) =>
        key === 'payments' ? (getConfig() ?? fallback) : fallback,
    },
    booted: async (callback: () => Promise<void>) => {
      await callback();
    },
    inTest: true,
    inProduction: false,
    getEnvironment: () => 'web',
    makePath: (...parts: string[]) => `/nonexistent/${parts.join('/')}`,
    container: {
      hasBinding: (token: unknown) => bindings.has(token),
      singleton: (token: unknown, factory: () => unknown) => {
        let built: { value: unknown } | undefined;
        bindings.set(token, async () => {
          if (!built) built = { value: await factory() };
          return built.value;
        });
      },
      bindValue: (token: unknown, value: unknown) => bindings.set(token, () => value),
      alias: (alias: unknown, target: unknown) =>
        bindings.set(alias, () => (bindings.get(target) as () => unknown)()),
      make: async (token: unknown) => {
        if (token === 'router') {
          return {
            get: () => ({ as: () => {} }),
            post: () => ({ as: () => {} }),
            route: () => ({ as: () => {} }),
          };
        }
        const factory = bindings.get(token);
        if (!factory) throw new Error(`nothing bound for ${String(token)}`);
        return factory();
      },
    },
  } as unknown as ApplicationService;
}

function fakeInvoice(name: string): InvoiceProvider {
  return {
    provider: name,
    emit: async () => {
      throw new Error('not used');
    },
    find: async () => null,
    cancel: async () => {
      throw new Error('not used');
    },
  };
}

function driver(provider: string) {
  return async () => new FakePaymentsDriver({ provider });
}

function configFor(input: {
  name: 'alpha' | 'beta';
  store?: InMemoryBillingStore;
  handler?: () => void;
}): PaymentsConfig {
  const isAlpha = input.name === 'alpha';
  return {
    default: input.name,
    providers: isAlpha
      ? { alpha: driver('alpha') }
      : { beta: driver('beta'), gamma: driver('gamma') },
    methods: isAlpha
      ? { pix: 'alpha', credit_card: 'alpha' }
      : { pix: 'beta', credit_card: 'gamma' },
    subscriptions: isAlpha ? { mode: 'gateway' } : { mode: 'managed' },
    invoice: isAlpha
      ? { default: 'old', providers: { old: async () => fakeInvoice('old') } }
      : {
          default: 'fresh',
          providers: {
            old: async () => fakeInvoice('old'),
            fresh: async () => fakeInvoice('fresh'),
          },
        },
    billing: {
      dispatcher: 'in-process',
      store: () => input.store ?? new InMemoryBillingStore(),
      ...(input.handler !== undefined ? { handlers: { 'payment.succeeded': input.handler } } : {}),
    },
  };
}

async function boot(getConfig: () => unknown) {
  const app = fakeApp(getConfig);
  const provider = new PaymentsProvider(app);
  provider.register();
  await provider.boot();
  const manager = await app.container.make(PaymentsManager);
  return { app, provider, manager };
}

describe('live config reload — configProvider', () => {
  it('boots with config/payments.ts exported as a configProvider', async () => {
    let resolutions = 0;
    const source = configProvider.create(async () => {
      resolutions += 1;
      return configFor({ name: 'alpha' });
    });
    const { manager } = await boot(() => source);
    expect(resolutions).toBeGreaterThanOrEqual(1);
    expect(manager.driver('pix').provider).toBe('alpha');
    expect(manager.invoice().provider).toBe('old');
  });

  it('reload() re-resolves the source, keeps the singleton and applies new values', async () => {
    let current = configFor({ name: 'alpha' });
    let resolutions = 0;
    const source = configProvider.create(async () => {
      resolutions += 1;
      return current;
    });
    const { manager } = await boot(() => source);
    const sameManager = getPayments();
    const beforePix = manager.driver('pix');

    current = configFor({ name: 'beta' });
    const before = resolutions;
    const applied = await manager.reload();

    expect(resolutions).toBe(before + 1);
    expect(applied).toBe(current);
    expect(manager.config).toBe(current);
    expect(getPayments()).toBe(sameManager);
    expect(applied).toBe(sameManager.config);
    expect(manager.driver('pix').provider).toBe('beta');
    expect(manager.driver('pix')).not.toBe(beforePix);
    expect(manager.driver('credit_card').provider).toBe('gamma');
    expect(manager.driver().provider).toBe('beta');
    expect([...manager.drivers.keys()]).toEqual(['beta', 'gamma']);
    expect(manager.invoice().provider).toBe('fresh');
    expect(manager.invoice('fresh').provider).toBe('fresh');
  });

  it('reload(nextConfig) applies a config directly without replacing the stored source', async () => {
    let current = configFor({ name: 'alpha' });
    const source = configProvider.create(async () => current);
    const { provider, manager } = await boot(() => source);

    const beta = configFor({ name: 'beta' });
    await provider.reload(beta);
    expect(manager.driver('pix').provider).toBe('beta');

    current = configFor({ name: 'alpha' });
    await manager.reload();
    expect(manager.driver('pix').provider).toBe('alpha');
  });

  it('invalid config rejects and keeps the previous config working', async () => {
    const store = new InMemoryBillingStore();
    let seen = 0;
    let current = configFor({
      name: 'alpha',
      store,
      handler: () => {
        seen += 1;
      },
    });
    const source = configProvider.create(async () => current);
    const { app, manager } = await boot(() => source);
    const previousConfig = manager.config;
    const previousDriver = manager.drivers.get('alpha');
    const previousPix = manager.driver('pix');

    // A provider factory that throws during the new build.
    current = {
      ...configFor({ name: 'beta' }),
      providers: {
        broken: async () => {
          throw new Error('gateway credentials rejected');
        },
      },
      methods: { pix: 'broken' },
    };
    await expect(manager.reload()).rejects.toThrow(/gateway credentials rejected/);

    expect(manager.config).toBe(previousConfig);
    expect(manager.drivers.get('alpha')).toBe(previousDriver);
    expect(manager.driver('pix')).toBe(previousPix);
    expect(manager.driver('pix').provider).toBe('alpha');
    expect(getBillingStore()).toBe(store);

    // An invalid topology fails validation before the swap too.
    current = { ...previousConfig!, topology: 'nope' as never };
    await expect(manager.reload()).rejects.toThrow(/unknown topology/);
    expect(manager.driver('pix').provider).toBe('alpha');
    expect(manager.config).toBe(previousConfig);

    // The previous billing layer still processes events with its handler.
    const dispatcher = findWebhookDispatcher();
    expect(dispatcher).toBeInstanceOf(WebhookDispatcher);
    await dispatcher!.dispatchAll({
      id: 'evt_still_old',
      provider: 'alpha',
      type: 'payment.succeeded',
      data: { gatewayId: 'pay_old', amount: 100, currency: 'brl' },
      raw: {},
    });
    expect(seen).toBe(1);
    expect(await store.findWebhookEventByGatewayEventId('evt_still_old')).not.toBeNull();
    expect(await app.container.make('payments.billingStore')).toBe(store);
  });
});

describe('live config reload — plain config compatibility', () => {
  it('boots from a plain object and reloads from an explicit config and from the plain source', async () => {
    let current = configFor({ name: 'alpha' });
    const { manager } = await boot(() => current);
    expect(manager.driver('pix').provider).toBe('alpha');

    const beta = configFor({ name: 'beta' });
    await manager.reload(beta);
    expect(manager.driver('pix').provider).toBe('beta');
    expect(manager.driver().provider).toBe('beta');
    expect(manager.invoice('fresh').provider).toBe('fresh');

    // Without an argument the stored plain source is resolved again.
    current = configFor({ name: 'alpha' });
    await manager.reload();
    expect(manager.driver('pix').provider).toBe('alpha');
  });

  it('reloads a hand-built manager directly from a plain config', async () => {
    const alpha = new FakePaymentsDriver({ provider: 'alpha' });
    const manager = new PaymentsManager({ drivers: new Map([['alpha', alpha]]) });
    expect(manager.driver().provider).toBe('alpha');

    await manager.reload({
      default: 'beta',
      providers: { beta: driver('beta') },
      methods: { pix: 'beta' },
    });
    expect(manager.driver().provider).toBe('beta');
    expect(manager.driver('pix').provider).toBe('beta');
    expect(manager.config?.default).toBe('beta');

    await expect(manager.reload()).rejects.toThrow(/config provider/);
    await expect(
      manager.reload({
        providers: {
          broken: async () => {
            throw new Error('bad provider');
          },
        },
      }),
    ).rejects.toThrow(/bad provider/);
    expect(manager.driver().provider).toBe('beta');
  });
});

describe('live config reload — billing layer', () => {
  it('rebuilds the billing store/handlers and reloads the dispatcher in place', async () => {
    const storeA = new InMemoryBillingStore();
    const storeB = new InMemoryBillingStore();
    let handlerACalls = 0;
    let handlerBCalls = 0;
    let current = configFor({
      name: 'alpha',
      store: storeA,
      handler: () => {
        handlerACalls += 1;
      },
    });
    const source = configProvider.create(async () => current);
    const { app, manager } = await boot(() => source);
    const dispatcher = await app.container.make(WebhookDispatcher);
    expect(dispatcher).toBeInstanceOf(WebhookDispatcher);
    expect(findWebhookDispatcher()).toBe(dispatcher);

    current = configFor({
      name: 'beta',
      store: storeB,
      handler: () => {
        handlerBCalls += 1;
      },
    });
    await manager.reload();

    expect(findWebhookDispatcher()).toBe(dispatcher);
    expect(await app.container.make(WebhookDispatcher)).toBe(dispatcher);
    expect(getBillingStore()).toBe(storeB);
    expect(await app.container.make('payments.billingStore')).toBe(storeB);

    const result = await dispatcher.dispatchAll({
      id: 'evt_after_reload',
      provider: 'beta',
      type: 'payment.succeeded',
      data: { gatewayId: 'pay_after', amount: 500, currency: 'brl' },
      raw: {},
    });
    expect(result.failures).toEqual([]);
    expect(handlerACalls).toBe(0);
    expect(handlerBCalls).toBe(1);
    expect(await storeB.findWebhookEventByGatewayEventId('evt_after_reload')).not.toBeNull();
    expect(await storeA.findWebhookEventByGatewayEventId('evt_after_reload')).toBeNull();

    // An invalid billing config rejects and keeps the current store/dispatcher.
    const broken = configFor({ name: 'beta', store: storeB });
    current = {
      ...broken,
      billing: { ...broken.billing, dispatcher: 'queue' as never },
    };
    await expect(manager.reload()).rejects.toThrow(/not implemented/);
    expect(getBillingStore()).toBe(storeB);
    expect(findWebhookDispatcher()).toBe(dispatcher);
    expect(manager.driver('pix').provider).toBe('beta');
  });

  it('refuses structural changes that need new routes with the previous config kept', async () => {
    let current = configFor({ name: 'alpha' });
    const source = configProvider.create(async () => current);
    const { manager } = await boot(() => source);

    current = {
      ...current,
      billing: { ...current.billing, role: 'worker' as const },
    };
    await expect(manager.reload()).rejects.toThrow(/cannot change billing\.role/);
    expect(manager.driver('pix').provider).toBe('alpha');
    expect(manager.config?.billing?.role).toBeUndefined();
  });
});
