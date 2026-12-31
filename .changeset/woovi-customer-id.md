---
'@adonis-agora/payments': patch
---

Woovi: `createCustomer`, `findCustomer` and `updateCustomer` now read the customer out of the `{ customer }` envelope the API answers with. Every customer used to come back with the id `''`, so all of them shared one row in `billing_customers`, owned by whoever came last. A customer without an id is now an error. `charge` sends the payer as the object Woovi expects instead of a bare id, and goes without a payer when the customer cannot be read.

If you already have a Woovi row with an empty `gateway_id` in `billing_customers`, delete it and clear the empty customer ids your app stored: the next purchase creates and records the customer again.
