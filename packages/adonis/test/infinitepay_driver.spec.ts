import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebhookProcessor } from '../src/billing/webhook_processor.js';
import { InfinitePayDriver } from '../src/drivers/infinitepay.js';
import { InMemoryBillingStore } from '../src/testing/in_memory_billing_store.js';

function makeDriver(config: Record<string, unknown> = {}) {
  return new InfinitePayDriver({ config: () => ({}) }, { handle: 'minha_loja', ...config });
}

function stubFetch(body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => body });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function lastCall(fetchMock: ReturnType<typeof vi.fn>) {
  const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
  return {
    url: String(url),
    init,
    body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
    headers: init.headers as Record<string, string>,
  };
}

const webhookBody = {
  invoice_slug: 'abc123',
  amount: 1000,
  paid_amount: 1010,
  installments: 1,
  capture_method: 'pix',
  transaction_nsu: 'tx-uuid',
  order_nsu: 'order_local_1',
  receipt_url: 'https://comprovante.example/123',
};

/** What `payment_check` answers for the payment {@link webhookBody} names. */
const CONFIRMED = {
  success: true,
  paid: true,
  amount: 1000,
  paid_amount: 1010,
  installments: 1,
  capture_method: 'pix',
};

describe('InfinitePayDriver', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('refuses to boot without a handle, naming both places to set it', () => {
    vi.stubEnv('INFINITEPAY_HANDLE', '');
    try {
      expect(() => new InfinitePayDriver({ config: () => ({}) })).toThrow(
        /requires handle.*INFINITEPAY_HANDLE.*payments\.infinitepay/s,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('creates a checkout link with the handle and no auth header', async () => {
    const fetchMock = stubFetch({ url: 'https://checkout.infinitepay.com.br/minha_loja?lenc=x' });
    try {
      const session = await makeDriver({
        webhookUrl: 'https://app.example.com/payments/webhook/infinitepay',
      }).createCheckout({
        amount: 1500,
        successUrl: 'https://app.example.com/thanks',
        cancelUrl: 'https://app.example.com/cancel',
        description: 'Curso',
        idempotencyKey: 'order_local_1',
      });

      const { url, headers, body } = lastCall(fetchMock);
      expect(url).toBe('https://api.checkout.infinitepay.io/links');
      // The endpoint is public: the handle is the identity, and no credential is sent.
      expect(headers.Authorization).toBeUndefined();
      expect(headers['X-Api-Key']).toBeUndefined();
      expect(body).toMatchObject({
        handle: 'minha_loja',
        order_nsu: 'order_local_1',
        redirect_url: 'https://app.example.com/thanks',
        webhook_url: 'https://app.example.com/payments/webhook/infinitepay',
      });
      // Prices are integer centavos, exactly like Money — no decimal conversion.
      expect(body.items).toEqual([{ quantity: 1, price: 1500, description: 'Curso' }]);
      // The API has no cancel destination; nothing may be invented for cancelUrl.
      expect(JSON.stringify(body)).not.toContain('app.example.com/cancel');

      // The response carries only a url, so order_nsu is the id we can actually track.
      expect(session.gatewayId).toBe('order_local_1');
      expect(session.url).toBe('https://checkout.infinitepay.com.br/minha_loja?lenc=x');
      expect(session.amount).toEqual({ amount: 1500, currency: 'brl' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('round-trips externalReference through order_nsu: in on the link, out of the webhook', async () => {
    const fetchMock = stubFetch({ url: 'https://checkout.infinitepay.com.br/minha_loja?lenc=x' });
    let session: Awaited<ReturnType<InfinitePayDriver['createCheckout']>>;
    let sent: Record<string, unknown>;
    try {
      session = await makeDriver().createCheckout({
        amount: 1500,
        successUrl: 'https://app.example.com/thanks',
        externalReference: 'order:42',
        // The reference wins over both of these — it is the field that routes.
        idempotencyKey: 'idem_1',
        metadata: { orderNsu: 'ignored' },
      });
      sent = lastCall(fetchMock).body;
    } finally {
      vi.unstubAllGlobals();
    }
    expect(sent.order_nsu).toBe('order:42');
    expect(session.gatewayId).toBe('order:42');

    // Out: order_nsu is the only field InfinitePay echoes, and it lands on externalReference.
    stubFetch(CONFIRMED);
    const event = await makeDriver().parseWebhook(
      JSON.stringify({ ...webhookBody, order_nsu: 'order:42' }),
      {},
    );
    vi.unstubAllGlobals();
    expect((event.data as { externalReference?: string }).externalReference).toBe('order:42');
  });

  it('sends per-link options with the X-Api-Key header and validates the payload', async () => {
    const fetchMock = stubFetch({ url: 'https://checkout.infinitepay.com.br/minha_loja?lenc=x' });
    const validUntil = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    try {
      await makeDriver({ apiKey: 'inchk_test' }).createCheckout({
        amount: 1500,
        successUrl: 'https://app.example.com/thanks',
        externalReference: 'order:42',
        metadata: {
          options: {
            single_payment: true,
            valid_until: validUntil,
            payment_methods_enabled: ['credit_card', 'pix', 'pix'],
            assured_installments: 3,
            require_delivery_address: false,
            discounts: { pix: 5, credit_card: 2.5 },
          },
        },
      });
      const { headers, body } = lastCall(fetchMock);
      expect(headers['X-Api-Key']).toBe('inchk_test');
      expect(body.handle).toBe('minha_loja');
      expect(body.options).toEqual({
        single_payment: true,
        valid_until: validUntil,
        payment_methods_enabled: ['credit_card', 'pix'],
        assured_installments: 3,
        require_delivery_address: false,
        discounts: { pix: 5, credit_card: 2.5 },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reads INFINITEPAY_API_KEY as the fallback for the API-key header', async () => {
    vi.stubEnv('INFINITEPAY_API_KEY', 'inchk_env');
    const fetchMock = stubFetch({ url: 'https://checkout.infinitepay.com.br/minha_loja?lenc=x' });
    try {
      await makeDriver().createCheckout({
        amount: 1500,
        successUrl: 'https://app.example.com/thanks',
        metadata: { options: { single_payment: true } },
      });
      expect(lastCall(fetchMock).headers['X-Api-Key']).toBe('inchk_env');
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('refuses per-link options without an API key instead of creating an unsafe link', async () => {
    const fetchMock = stubFetch({ url: 'https://checkout.infinitepay.com.br/minha_loja?lenc=x' });
    try {
      await expect(
        makeDriver().createCheckout({
          amount: 1500,
          successUrl: 'https://app.example.com/thanks',
          metadata: { options: { single_payment: true } },
        }),
      ).rejects.toThrow(/require an API key.*INFINITEPAY_API_KEY/);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('validates option fields before calling the gateway', async () => {
    const fetchMock = stubFetch({ url: 'https://checkout.infinitepay.com.br/minha_loja?lenc=x' });
    const driver = makeDriver({ apiKey: 'inchk_test' });
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const cases: Array<[unknown, RegExp]> = [
      [null, /must be an object/],
      [{ nope: true }, /unknown field "nope"/],
      [{ assured_installments: 13 }, /integer from 0 to 12/],
      [{ assured_installments: 1.5 }, /integer from 0 to 12/],
      [{ require_delivery_address: 'yes' }, /must be a boolean/],
      [{ single_payment: 'yes' }, /single_payment must be a boolean/],
      [{ valid_until: 'not-a-date' }, /not a valid ISO 8601/],
      [{ valid_until: new Date(Date.now() - 1000).toISOString() }, /must be in the future/],
      [
        { valid_until: new Date(Date.now() + 400 * 24 * 60 * 60 * 1000).toISOString() },
        /within one year/,
      ],
      [{ payment_methods_enabled: [] }, /non-empty array/],
      [{ payment_methods_enabled: ['boleto'] }, /accepts only/],
      [{ discounts: { boleto: 5 } }, /only "pix" and "credit_card"/],
      [{ discounts: { pix: 0 } }, /greater than 0/],
      [{ discounts: { pix: 100 } }, /less than 100/],
    ];
    try {
      for (const [options, pattern] of cases) {
        await expect(
          driver.createCheckout({
            amount: 1500,
            successUrl: 'https://app.example.com/thanks',
            metadata: { options },
          }),
        ).rejects.toThrow(pattern);
      }
      // A valid option alone still works after all refusals.
      await expect(
        driver.createCheckout({
          amount: 1500,
          successUrl: 'https://app.example.com/thanks',
          metadata: { options: { single_payment: true, valid_until: future } },
        }),
      ).resolves.toBeDefined();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('refuses a cart whose lines do not add up to the checkout amount', async () => {
    await expect(
      makeDriver().createCheckout({
        amount: 1500,
        successUrl: 'https://app.example.com/thanks',
        metadata: {
          items: [
            { quantity: 1, price: 1000, description: 'Curso' },
            { quantity: 1, price: 400, description: 'Frete' },
          ],
        },
      }),
    ).rejects.toThrow(/add up to 1400 but the checkout amount is 1500/);
  });

  it('refuses a subscription checkout: InfinitePay has no recurring API', async () => {
    await expect(
      makeDriver().createCheckout({
        amount: 1500,
        successUrl: 'https://app.example.com/thanks',
        planId: 'plan_pro',
      }),
    ).rejects.toThrow(/no documented subscription API/);
  });

  it('throws from every operation the gateway does not expose', async () => {
    const driver = makeDriver();
    await expect(driver.charge({ amount: 100, method: 'pix' })).rejects.toThrow(
      /no documented server-side charge API/,
    );
    await expect(driver.refund('tx-1')).rejects.toThrow(/no documented refund API/);
    await expect(driver.createCustomer({ name: 'A' })).rejects.toThrow(/no customer API/);
    await expect(driver.findCustomer('cus_1')).rejects.toThrow(/no customer API/);
    await expect(driver.updateCustomer('cus_1', {})).rejects.toThrow(/no customer API/);
    await expect(driver.createSubscription({ customerId: 'c', planId: 'p' })).rejects.toThrow(
      /no documented subscription API/,
    );
    await expect(driver.cancelSubscription('sub_1')).rejects.toThrow(/subscription API/);
    await expect(driver.updateSubscription('sub_1', {})).rejects.toThrow(/subscription API/);
    await expect(driver.findSubscription('sub_1')).rejects.toThrow(/subscription API/);
    await expect(driver.listInvoices('cus_1')).rejects.toThrow(/no invoice or listing API/);
  });

  it('refuses findPayment and names the three ids payment_check needs', async () => {
    await expect(makeDriver().findPayment('order_local_1')).rejects.toThrow(
      /order_nsu \+ transaction_nsu \+ slug/,
    );
  });

  it('declares no refunds, invoices or subscriptions', () => {
    expect(makeDriver().capabilities).toEqual({
      refunds: false,
      invoices: false,
      subscriptions: false,
    });
  });

  it('confirms a payment through payment_check with all four ids', async () => {
    const fetchMock = stubFetch({
      success: true,
      paid: true,
      amount: 1500,
      paid_amount: 1510,
      installments: 1,
      capture_method: 'credit_card',
    });
    try {
      const payment = await makeDriver().checkPayment({
        orderNsu: 'order_local_1',
        transactionNsu: 'tx-uuid',
        slug: 'abc123',
      });
      const { url, body } = lastCall(fetchMock);
      expect(url).toBe('https://api.checkout.infinitepay.io/payment_check');
      expect(body).toEqual({
        handle: 'minha_loja',
        order_nsu: 'order_local_1',
        transaction_nsu: 'tx-uuid',
        slug: 'abc123',
      });
      expect(payment?.status).toBe('paid');
      expect(payment?.method).toBe('card');
      expect(payment?.amount).toEqual({ amount: 1510, currency: 'brl' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reports an unpaid check as pending rather than paid', async () => {
    stubFetch({ success: true, paid: false, amount: 1500 });
    try {
      const payment = await makeDriver().checkPayment({
        orderNsu: 'order_local_1',
        transactionNsu: 'tx-uuid',
        slug: 'abc123',
      });
      expect(payment?.status).toBe('pending');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('returns null when payment_check does not know the payment', async () => {
    stubFetch({ success: false, message: 'Not found' });
    try {
      const payment = await makeDriver().checkPayment({
        orderNsu: 'nope',
        transactionNsu: 'nope',
        slug: 'nope',
      });
      expect(payment).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('confirms the webhook with payment_check and builds the event from its answer', async () => {
    const fetchMock = stubFetch(CONFIRMED);
    const event = await makeDriver().parseWebhook(
      // The body claims ten times the money: only the gateway's answer counts.
      JSON.stringify({ ...webhookBody, amount: 100_000, paid_amount: 100_000 }),
      {},
    );
    const { url, body } = lastCall(fetchMock);
    expect(url).toBe('https://api.checkout.infinitepay.io/payment_check');
    expect(body).toEqual({
      handle: 'minha_loja',
      order_nsu: 'order_local_1',
      transaction_nsu: 'tx-uuid',
      slug: 'abc123',
    });
    expect(event.type).toBe('payment.succeeded');
    // No event id exists in the payload; the confirmed transaction is the idempotency key.
    expect(event.id).toBe('tx-uuid');
    const data = event.data as { gatewayId: string; amount: number; externalReference?: string };
    expect(data.gatewayId).toBe('tx-uuid');
    // paid_amount wins over amount, both centavos — from payment_check, not the body.
    expect(data.amount).toBe(1010);
    expect(data.externalReference).toBe('order_local_1');
    expect((event.raw as { paid_amount: number }).paid_amount).toBe(1010);
  });

  it('refuses a forged webhook payment_check does not know', async () => {
    stubFetch({ success: false, message: 'Not found' });
    await expect(makeDriver().parseWebhook(JSON.stringify(webhookBody), {})).rejects.toThrow(
      /refused.*does not confirm order "order_local_1"/,
    );
  });

  it('refuses a webhook for a payment the gateway says is not paid', async () => {
    stubFetch({ success: true, paid: false, amount: 1000 });
    await expect(makeDriver().parseWebhook(JSON.stringify(webhookBody), {})).rejects.toThrow(
      /does not confirm/,
    );
  });

  it('refuses a confirmed payment whose check carries no amount', async () => {
    stubFetch({ success: true, paid: true });
    await expect(makeDriver().parseWebhook(JSON.stringify(webhookBody), {})).rejects.toThrow(
      /returned no amount/,
    );
  });

  it('refuses a body without the three ids, without calling the gateway', async () => {
    const fetchMock = stubFetch(CONFIRMED);
    const { invoice_slug: _slug, ...withoutSlug } = webhookBody;
    await expect(makeDriver().parseWebhook(JSON.stringify(withoutSlug), {})).rejects.toThrow(
      /must carry `order_nsu`, `transaction_nsu` and `invoice_slug`/,
    );
    await expect(makeDriver().parseWebhook('not json', {})).rejects.toThrow(/not JSON/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('declares its deliveries confirmed with the gateway, so the boot check passes', () => {
    expect(makeDriver().webhookVerification).toBe('confirmed');
  });

  it('has no dispute vocabulary at all: nothing it can send is a chargeback', async () => {
    // InfinitePay documents ONE notification — "quando o pagamento for aprovado" — and no
    // chargeback event, no pre-dispute alert and no dispute resource. Contested sales are
    // handled in the app, where the defense documents are uploaded too. Pinned so that
    // teaching this driver to emit a dispute type has to be a deliberate act with a
    // reference behind it, not a copy of a neighbour.
    stubFetch(CONFIRMED);
    const driver = makeDriver();
    const disputeShaped = { ...webhookBody, status: 'chargeback', chargeback: true };
    for (const body of [webhookBody, disputeShaped]) {
      const event = await driver.parseWebhook(JSON.stringify(body), {});
      expect(event.type).toBe('payment.succeeded');
      expect([
        'payment.disputed',
        'payment.dispute_warning',
        'payment.dispute_closed',
      ]).not.toContain(event.type);
    }
  });

  it('feeds the processor a row the billing store can save (driver → processor contract)', async () => {
    stubFetch(CONFIRMED);
    const driver = makeDriver();
    const event = await driver.parseWebhook(JSON.stringify(webhookBody), {});
    const store = new InMemoryBillingStore();
    await new WebhookProcessor({ store, driver }).process(event);

    const row = await store.findPaymentByGatewayId('tx-uuid');
    expect(row?.status).toBe('paid');
    expect(row?.amount).toBe(1010);
    expect(row?.currency).toBe('brl');
  });

  it('a forged delivery marks nothing paid and leaves the event id to the genuine one', async () => {
    const store = new InMemoryBillingStore();
    const driver = makeDriver();
    const processor = new WebhookProcessor({ store, driver });

    // The forger knows the order and guesses ids: the gateway does not confirm them.
    stubFetch({ success: false, message: 'Not found' });
    await expect(
      driver.parseWebhook(JSON.stringify({ ...webhookBody, paid_amount: 1 }), {}),
    ).rejects.toThrow(/refused/);
    expect(await store.findPaymentByGatewayId('tx-uuid')).toBeNull();
    expect(await store.findWebhookEventByGatewayEventId('tx-uuid')).toBeNull();

    // The genuine delivery with the same transaction id is still processed in full.
    stubFetch(CONFIRMED);
    await processor.process(await driver.parseWebhook(JSON.stringify(webhookBody), {}));
    const row = await store.findPaymentByGatewayId('tx-uuid');
    expect(row?.status).toBe('paid');
    expect(row?.amount).toBe(1010);
  });
});
