---
"@adonis-agora/payments": patch
---

Reuse the payment, subscription and dispute rows already loaded by webhook handlers during saves, removing duplicate SELECTs from existing-row webhook updates.
