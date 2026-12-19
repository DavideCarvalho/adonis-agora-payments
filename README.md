# `@adonis-agora/payments`

[![npm version](https://img.shields.io/npm/v/@adonis-agora/payments)](https://www.npmjs.com/package/@adonis-agora/payments) [![npm downloads](https://img.shields.io/npm/dm/@adonis-agora/payments)](https://www.npmjs.com/package/@adonis-agora/payments) [![CI](https://github.com/DavideCarvalho/adonis-agora-payments/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/DavideCarvalho/adonis-agora-payments/actions/workflows/ci.yml) [![license](https://img.shields.io/npm/l/@adonis-agora/payments)](https://www.npmjs.com/package/@adonis-agora/payments)

> Payments and billing for **AdonisJS** — 18 gateways behind one driver contract, a
> Cashier-style subscription layer, idempotent webhook processing and invoice emission. Part of
> the [Agora](https://davidecarvalho.github.io/agora/) ecosystem.

**Gateways:** Asaas, AbacatePay, Woovi, Pagar.me, PagBank, Efí, InfinitePay, Mercado Pago ·
Stripe, Adyen, PayPal, Mollie, Razorpay, Square · Paddle, Lemon Squeezy, Polar, Dodo Payments.

## Install

```sh
node ace add @adonis-agora/payments
```

## Use

Configure gateways in `config/payments.ts` and route each payment method to one:

```ts
import env from '#start/env'
import { defineConfig, payments } from '@adonis-agora/payments'

export default defineConfig({
  default: 'asaas',
  providers: {
    asaas: payments.asaas({
      apiKey: env.get('PAYMENTS_ASAAS_KEY'),
      webhookToken: env.get('PAYMENTS_ASAAS_WEBHOOK_TOKEN'),
    }),
  },
  methods: { pix: 'asaas', credit_card: 'asaas' },
})
```

Then charge through the routed driver:

```ts
import { getPayments } from '@adonis-agora/payments/services/main'

const payments = getPayments()

const customer = await payments.driver('pix').createCustomer({
  name: 'Jane Doe',
  email: 'jane@example.com',
  taxId: '123.456.789-00',
})

const payment = await payments.driver('pix').charge({
  customerId: customer.id,
  amount: 1990, // integer cents: R$ 19,90
  externalReference: order.id, // your own row; comes back on every webhook for this charge
})

// payment.pixCode → the copy-paste BR code to show the customer
```

## Live reload (config providers)

`config/payments.ts` can stay a plain `defineConfig({...})` object, or export a
`configProvider` from `@adonisjs/core` when values come from a config server or
`@adonis-agora/config`:

```ts title="config/payments.ts"
import { configProvider } from '@adonisjs/core'
import config from '@adonis-agora/config/services/main'
import { defineConfig, payments } from '@adonis-agora/payments'

export default configProvider.create(async () =>
  defineConfig({
    default: 'asaas',
    providers: {
      asaas: payments.asaas({
        apiKey: config.payments.asaas.apiKey,
        webhookToken: config.payments.asaas.webhookToken,
      }),
    },
    methods: { pix: 'asaas', credit_card: 'asaas' },
  })
)
```

Wire the reload callback where the app starts (for example a preloaded `start/payments.ts`):

```ts title="start/payments.ts"
import config from '@adonis-agora/config/services/main'
import { getPayments } from '@adonis-agora/payments/services/main'

config.onChange('payments.*', () => getPayments().reload())
```

`getPayments().reload()` (also `payments.reload()` from
`@adonis-agora/payments/services/payments`, `PaymentsProvider.reload()`, or
`reload(nextConfig)` with a config passed directly) re-resolves the stored source, runs
`defineConfig`/validation, rebuilds config-dependent drivers, invoice providers and the
billing/webhook layer before swapping atomically. The same `PaymentsManager` singleton is
kept, so code holding it sees the new config. If resolution, validation or a factory throws,
the promise rejects and the previous config, drivers and store keep working. In-flight
requests and webhook work finish on the config they started with. Structural changes such as
`topology`, `billing.role`, `billing.enabled`, mounted route paths and the federated
`consoleCommands` channel still need a restart; `reload()` refuses those changes with the
previous config preserved.

## Documentation

Gateways, webhooks, subscriptions and billing, invoices, testing and production notes:
**https://davidecarvalho.github.io/agora/docs/payments**

## Sponsors

Every Agora library is MIT and stays free. The work is funded by partners and
sponsors — [become one](https://davidecarvalho.github.io/agora/partners).

## License

MIT
