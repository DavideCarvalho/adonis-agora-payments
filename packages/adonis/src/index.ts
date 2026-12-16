import './container_bindings.js';

export { configure } from '../configure.js';
export type { AccountExtensionContext as PaymentsAccountContext } from './account_console/contract.js';
export type {
  AccountConsolePlan,
  PaymentOwner as AccountConsoleOwner,
  PaymentsAccountConsoleOptions,
} from './account_console/extension.js';
export type {
  PaymentsTenancyOption,
  ResolvedPaymentsTenancy,
  TenantFilter,
  TenantLevel,
  TenantOwner,
  TenantRef,
} from './agora/tenancy.js';
export {
  currentTenantFilter,
  currentTenantOwner,
  resolvePaymentsTenancy,
  runInOwnerTenant,
  tenantOwner,
  tenantOwnerTypes,
} from './agora/tenancy.js';
export type { Arrears, ArrearsQuery } from './billing/arrears.js';
export { arrears } from './billing/arrears.js';
export type {
  BillingHealth,
  BillingHealthCheck,
  BillingHealthOptions,
} from './billing/billing_health.js';
export { billingHealth } from './billing/billing_health.js';
export type { BillingOverview, BillingOverviewMetric } from './billing/billing_overview.js';
export { billingOverview } from './billing/billing_overview.js';
export type {
  AuditEventCountQuery,
  AuditEventListItem,
  AuditEventQuery,
  BillingCountQuery,
  BillingKeyset,
  BillingKeysetPosition,
  BillingListQuery,
  BillingStore,
  CustomerCountQuery,
  CustomerListItem,
  CustomerListQuery,
  DisputeCountQuery,
  DisputeDeadlineQuery,
  DisputeListItem,
  DisputeListQuery,
  OpenDisputeQuery,
  OwnerScoped,
  PaymentCountQuery,
  PaymentListItem,
  PaymentListQuery,
  SubscriptionCountQuery,
  SubscriptionListItem,
  SubscriptionListQuery,
  UsageScope,
  WebhookEventBreakdownLine,
  WebhookEventCountQuery,
  WebhookEventListItem,
  WebhookEventListQuery,
} from './billing/billing_store.js';
export { AUDIT_ACTIONS, OPEN_DISPUTE_STATUSES } from './billing/billing_store.js';
export {
  withBillable,
  withPayment,
  withSubscription,
} from './billing/index.js';
export {
  BILLING_LIST_DEFAULT_SIZE,
  BILLING_LIST_MAX_SIZE,
} from './billing/list_query.js';
export type { BillingDatabaseOptions, BillingModels } from './billing/lucid_billing_store.js';
export { LucidBillingStore, lucidBillingStore } from './billing/lucid_billing_store.js';
export type { ManagedCycle, RenewalOutcome } from './billing/managed_subscriptions.js';
export {
  advancePeriod,
  advancePeriodBy,
  cancelManagedSubscription,
  createManagedSubscription,
  cycleIdempotencyKey,
  renewDueManagedSubscriptions,
  resumeManagedSubscription,
  updateManagedSubscription,
} from './billing/managed_subscriptions.js';
export type { MeteredBill, MeteredBillLine, MeterRate } from './billing/metered_bill.js';
export { meteredBill, meteredBillForSubscription } from './billing/metered_bill.js';
export { BillingAuditEvent } from './billing/mixins/with_audit_event.js';
export { BillingCustomer } from './billing/mixins/with_customer.js';
export { BillingDispute } from './billing/mixins/with_dispute.js';
export { BillingUsageEvent } from './billing/mixins/with_usage_event.js';
export type { BillingOwnerScope } from './billing/owner_scope.js';
export { ownerInScope, ownerScopeOfFilter, tenantOfOwner } from './billing/owner_scope.js';
export { resolveBillingStore } from './billing/resolve_store.js';
export type {
  BillingSchemaOptions,
  LucidDatabase,
  LucidQueryBindings,
  LucidQueryClient,
} from './billing/schema.js';
export {
  BILLING_LIST_INDEXES,
  BILLING_TABLES,
  createBillingListIndexes,
  createBillingTables,
  dropBillingListIndexes,
  dropBillingTables,
  truncateBillingTables,
} from './billing/schema.js';
export { OwnerScopingUnsupportedError, scopedBillingStore } from './billing/scoped_store.js';
export type {
  UsageAllowance,
  UsageApi,
  UsageApiOptions,
  UsagePeriod,
  UsageQuery,
  UsageStore,
} from './billing/usage.js';
export {
  createUsageApi,
  usagePeriodFor,
  usageRemaining,
  usageTotal,
} from './billing/usage.js';
/**
 * The shapes a driver normalizes `event.data` onto. Exported because an app's own webhook
 * handler receives a `WebhookEvent` and needs to read `externalReference` off its payload —
 * without these it has to re-declare the shape as an inline cast, which is a type that
 * agrees with nothing and drifts silently when a field is added here.
 */
export type {
  DisputeWebhookData,
  PaymentWebhookData,
  SubscriptionWebhookData,
  WebhookEventType,
} from './billing/webhook_events.js';
/**
 * The canonical event types, as a value and as a type.
 *
 * They existed from the start and were not exported, so an app typed its handler keys as a
 * bare `string` — and `'payment.suceeded'` compiled, registered a handler nothing ever
 * called, and the ledger still recorded the delivery as processed.
 */
export {
  isDisputeWebhookData,
  isPaymentWebhookData,
  isSubscriptionWebhookData,
  isWebhookEventType,
  WEBHOOK_EVENT_TYPES,
} from './billing/webhook_events.js';
export type { WebhookHandler } from './billing/webhook_processor.js';
export { WebhookProcessor } from './billing/webhook_processor.js';
export type { CurrentCustomerOptions } from './current_customer.js';
export { findOwnedCustomer, resolveCurrentOwner } from './current_customer.js';
export type {
  AbacateDriverConfig,
  AdyenDriverConfig,
  AsaasDriverConfig,
  AsaasInvoiceConfig,
  BillingStoreContext,
  BillingStoreFactory,
  DodoDriverConfig,
  EfiDriverConfig,
  ENotasInvoiceConfig,
  FocusInvoiceConfig,
  InfinitePayDriverConfig,
  InvoiceContext,
  InvoiceProviderFactory,
  LemonSqueezyDriverConfig,
  MercadoPagoDriverConfig,
  MollieDriverConfig,
  PaddleDriverConfig,
  PagarmeDriverConfig,
  PagBankDriverConfig,
  PaymentsConfig,
  PaymentsContext,
  PaymentsControlPlaneConfig,
  PaymentsDriverFactory,
  PaymentsTenantConfig,
  PaymentsTopology,
  PayPalDriverConfig,
  PlugNotasInvoiceConfig,
  PolarDriverConfig,
  RazorpayDriverConfig,
  SquareDriverConfig,
  StripeDriverConfig,
  TecnospeedInvoiceConfig,
  WooviDriverConfig,
} from './define_config.js';
export { billingStores, defineConfig, invoice, payments } from './define_config.js';
export type {
  GatewayRequestFailedPayload,
  GatewayRequestPayload,
  PaymentDisputedPayload,
  PaymentsDiagnosticEvent,
  PaymentsDiagnosticPayloads,
  PaymentsDiagnosticsOptions,
  PaymentsTraceFrame,
  WebhookVerificationPayload,
} from './diagnostics.js';
export {
  claimPaymentsDiagnostics,
  configurePaymentsDiagnostics,
  currentPaymentsTrace,
  isPaymentsDiagnosticClaimed,
  newPaymentsTraceId,
  PAYMENTS_DIAGNOSTIC_EVENTS,
  paymentsDiagnosticsEnabled,
  paymentsDiagnosticsOptions,
  publishGatewayRequest,
  publishInvoiceEmittedDiagnostics,
  publishPaymentDiagnostics,
  publishPayments,
  publishRefundDiagnostics,
  publishSubscriptionDiagnostics,
  publishWebhookVerification,
  REDACTED,
  redactBody,
  redactQueryString,
  redactText,
  reportWebhookVerification,
  resetPaymentsDiagnosticsOptions,
  runWithPaymentsTrace,
  tracePayments,
  webhookVerificationOutcome,
} from './diagnostics.js';
export type {
  CardInput,
  CardSetupInput,
  CardSetupSession,
  CardUpdateUrlInput,
  ChargeInput,
  CheckoutInput,
  CreateCustomerInput,
  CreateSubscriptionInput,
  PaymentsDriver,
  SaveCardInput,
  SavedCard,
  TokenizeCardInput,
  UpdateCustomerInput,
  UpdateSubscriptionInput,
  WebhookVerificationState,
} from './driver.js';
export type {
  InfinitePayAddressInput,
  InfinitePayCheckInput,
  InfinitePayCheckoutOptions,
  InfinitePayCustomerInput,
  InfinitePayDiscounts,
  InfinitePayItem,
  InfinitePayPaymentMethod,
} from './drivers/infinitepay.js';
export type { WooviSubAccount } from './drivers/woovi.js';
export type { EnsureCustomerOptions } from './ensure_customer.js';
export { ensureCustomer } from './ensure_customer.js';
// The federated console, from the owning app's side (`consoleCommands` in config/payments.ts).
export { CONSOLE_AUTH_DOCS, ConsoleAuthConfigError } from './federation/auto_auth.js';
export type { ConsoleCommandsOption, FederatedPaymentsAction } from './federation/console.js';
export { FEDERATED_ACTIONS } from './federation/console.js';
export type { ConsoleIdempotencyStore } from './federation/idempotency.js';
export { memoryIdempotencyStore, redisIdempotencyStore } from './federation/idempotency.js';
export type { HttpRequestOptions } from './http.js';
export { headerValue, httpRequest, isNotFound } from './http.js';
export type { EmitInvoiceContext, EmitInvoiceData } from './invoice/emit_invoice.js';
export { emitInvoice, emitInvoiceIfRequested } from './invoice/emit_invoice.js';
export { InvoiceManager, resolveInvoiceProviders } from './invoice/invoice_manager.js';
export type {
  InvoiceCancelOptions,
  InvoiceEmitInput,
  InvoiceProvider,
} from './invoice/invoice_provider.js';
export { currencyExponent, formatDecimal, fromDecimal, toDecimal } from './money.js';
export { PaymentsManager, resolveDrivers } from './payments_manager.js';
export type {
  ResolvedSubscriptionLifecycle,
  SubscriptionOperation,
} from './subscription_lifecycle.js';
export {
  gatewayPerforms,
  gatewaySubscriptionLifecycle,
} from './subscription_lifecycle.js';
export type { SubscriptionMode, SubscriptionsConfig } from './subscription_mode.js';
export { resolveSubscriptionMode } from './subscription_mode.js';
export type { CreateSubscriptionRequest, SubscriptionHandle } from './subscriptions_api.js';
export { SubscriptionsApi } from './subscriptions_api.js';
// ── Topology: control plane and tenants ─────────────────────────────────────────────────────
export type {
  GatewayIdempotencyPolicy,
  PaymentsControlPlane,
  PaymentsControlPlaneOptions,
  PaymentsTenantAppOptions,
} from './topology/control_plane.js';
export {
  createPaymentsControlPlane,
  GATEWAY_IDEMPOTENCY,
} from './topology/control_plane.js';
export type { TenantCallState, TenantLedger, TenantObjectKind } from './topology/ledger.js';
export { memoryTenantLedger } from './topology/ledger.js';
export type { LucidTenantLedgerOptions } from './topology/lucid_ledger.js';
export {
  createTenantLedgerTables,
  dropTenantLedgerTables,
  lucidTenantLedger,
  TENANT_LEDGER_TABLES,
} from './topology/lucid_ledger.js';
export type {
  HubCallMessage,
  HubDriverCall,
  HubErrorCode,
  HubEventEnvelope,
  HubOperation,
  HubProviderDescription,
  HubReplyMessage,
} from './topology/protocol.js';
export {
  capabilityAllows,
  HUB_DRIVER_CALLS,
  HUB_MESSAGE_VERSION,
  HUB_OPERATION_CAPABILITY,
  HUB_OPERATIONS,
  hasCapability,
  isHubOutcomeUnknown,
  isHubUnavailable,
  PaymentsHubError,
} from './topology/protocol.js';
export {
  fallbackTransport,
  paymentsCsrfExceptions,
  resolveTopology,
} from './topology/runtime.js';
export type {
  HubAccountBilling,
  HubClient,
  HubClientOptions,
  HubEventPumpOptions,
  HubProviderDeclaration,
  HubTokenSource,
  PaymentsHubApi,
} from './topology/tenant.js';
export {
  createHubClient,
  createPaymentsHubApi,
  describeRemoteDrivers,
  HubEventPump,
  RemoteDriver,
} from './topology/tenant.js';
export type {
  HttpHubTransportOptions,
  HubRedisLike,
  HubRedisSource,
  HubTransport,
  HubUrlSource,
  RedisHubTransportOptions,
  ServeRedisOptions,
} from './topology/transports.js';
export {
  httpHubTransport,
  hubTransports,
  redisHubTransport,
  serveRedisHub,
} from './topology/transports.js';
export type {
  SharedSecretTenant,
  TenantAuthRequest,
  TenantVerifier,
  TenantVerifierInput,
  VerifiedTenant,
} from './topology/verify.js';
export { resolveTenantVerifier, sharedSecretVerifier } from './topology/verify.js';
export type {
  BillingStatus,
  CheckoutSession,
  Currency,
  Customer,
  Dispute,
  DisputeDocument,
  DisputeDocumentKind,
  DisputeEvidence,
  DisputeStatus,
  Invoice,
  InvoiceOptions,
  InvoiceTaxes,
  Money,
  MoneyAmount,
  Payment,
  PaymentMethodName,
  PaymentMethodType,
  PriorUndisputedPayment,
  Refund,
  Subscription,
  SubscriptionStatus,
  TokenizedCard,
  WebhookEvent,
} from './types.js';
export type {
  DiscoveredWebhookHandler,
  TypedWebhookHandler,
  WebhookEventDataFor,
  WebhookEventDataMap,
  WebhookEventFor,
  WebhookHandlerDefinition,
  WebhookHandlerModule,
  WebhookHandlerRegistration,
  WebhookHandlerService,
  WebhookHandlersBarrel,
} from './webhook_handlers.js';
export {
  assertWebhookHandlerTypes,
  defineWebhookHandler,
  discoverWebhookHandlers,
  isWebhookHandlerService,
  loadWebhookHandlersFromBarrel,
  normalizeWebhookHandlerModule,
  pickModuleExt,
  resolveWebhookHandler,
} from './webhook_handlers.js';
