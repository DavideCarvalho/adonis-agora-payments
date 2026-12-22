---
"@adonis-agora/payments": minor
---

The diagnostics events of a subscription say more: `subscription.canceled` now has `customerId`, and the `subscription.created` and `subscription.updated` that come from a webhook have `planId` when the gateway sent it. `planId` was typed as always present on `subscription.created`, but a webhook never set it; it is now optional in the type.
