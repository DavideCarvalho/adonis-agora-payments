---
'@adonis-agora/payments': minor
---

InfinitePay: per-link checkout options (`single_payment`, `valid_until`,
`payment_methods_enabled`, `discounts`, `assured_installments`,
`require_delivery_address`) can now be passed as `metadata.options` on
`createCheckout`. They are validated by the driver and sent with the
`X-Api-Key` header, configured through the new `apiKey` option (or
`INFINITEPAY_API_KEY`). A plain link still works with only the handle, and
requesting options without an API key is refused instead of silently creating
a link that never expires and accepts multiple payments.
