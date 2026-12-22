import type { NormalizeConstructor } from '@adonisjs/core/types/helpers';
import { DateTime } from 'luxon';
import {
  type AuditEventCountQuery,
  type AuditEventListItem,
  type AuditEventQuery,
  type BillingCountQuery,
  type BillingKeyset,
  type BillingStore,
  type CustomerCountQuery,
  type CustomerListItem,
  type CustomerListQuery,
  type DisputeCountQuery,
  type DisputeDeadlineQuery,
  type DisputeListItem,
  type DisputeListQuery,
  type ManagedSubscriptionInput,
  type ManagedSubscriptionPatch,
  OPEN_DISPUTE_STATUSES,
  type OpenDisputeQuery,
  type OwnerScoped,
  type PaymentCountQuery,
  type PaymentListItem,
  type PaymentListQuery,
  type SubscriptionCountQuery,
  type SubscriptionCycleTotal,
  type SubscriptionListItem,
  type SubscriptionListQuery,
  type UsageScope,
  type WebhookEventBreakdownLine,
  type WebhookEventCountQuery,
  type WebhookEventListItem,
  type WebhookEventListQuery,
} from './billing_store.js';
import { clampSize, listOffset } from './list_query.js';
import {
  BillingAuditEvent as DefaultAuditEvent,
  BillingCustomer as DefaultCustomer,
  BillingDispute as DefaultDispute,
  BillingPayment as DefaultPayment,
  BillingSubscription as DefaultSubscription,
  BillingUsageEvent as DefaultUsageEvent,
  BillingWebhookEvent as DefaultWebhookEvent,
} from './mixins/index.js';
import type { BillingOwnerScope } from './owner_scope.js';
import {
  PREFETCHED_DISPUTE,
  PREFETCHED_PAYMENT,
  PREFETCHED_SUBSCRIPTION,
  prefetchedRow,
} from './prefetch.js';
import {
  assertBillingSchemaName,
  assertSchemaDialect,
  createBillingTables,
  detectDialect,
  type LucidDatabase,
  registerBillingSchemaCache,
} from './schema.js';

/** The slice of a Lucid query builder the keyset predicate needs. */
interface KeysetBuilder {
  where(column: string, operator: string, value: unknown): KeysetBuilder;
  where(callback: (q: KeysetBuilder) => void): KeysetBuilder;
  orWhere(column: string, operator: string, value: unknown): KeysetBuilder;
}

/**
 * Models the billing layer persists through. Apps may override any of them with their own
 * model composed from the corresponding mixin (authkit `lucidStores` pattern).
 */
export interface BillingModels {
  customerModel?: NormalizeConstructor<typeof DefaultCustomer>;
  subscriptionModel?: NormalizeConstructor<typeof DefaultSubscription>;
  paymentModel?: NormalizeConstructor<typeof DefaultPayment>;
  webhookEventModel?: NormalizeConstructor<typeof DefaultWebhookEvent>;
  usageEventModel?: NormalizeConstructor<typeof DefaultUsageEvent>;
  disputeModel?: NormalizeConstructor<typeof DefaultDispute>;
  auditEventModel?: NormalizeConstructor<typeof DefaultAuditEvent>;
}

/**
 * Where the Lucid store's tables live. Set once, in `billing` of `config/payments.ts`; the
 * store and the models it reads through inherit it.
 */
export interface BillingDatabaseOptions {
  /**
   * The Lucid connection the billing models query. Default: each model's own `connection`, else
   * the app's default connection. A model that sets its own `static connection` keeps it.
   */
  connection?: string | undefined;
  /**
   * The Postgres schema (MySQL: database) the billing tables live in. Every query names it —
   * `"billing"."billing_payments"` — so nothing depends on the connection's `search_path`. A
   * model whose `static table` is already qualified (`'other.billing_payments'`) keeps it.
   * Default: none, so table names are unqualified, exactly as before.
   */
  schema?: string | undefined;
}

/**
 * Tunables for the 2.x read-through cache in {@link LucidBillingStore}.
 *
 * Reads (lists, counts, aggregates, point lookups) are cached per store instance for `ttlMs`
 * and every write through the same store clears the cache. Writes from another process or
 * connection are not seen until the entry expires; call {@link LucidBillingStore.clearCache}
 * or pass `cache: false` when that matters. Returned values are shared cached objects — treat
 * them as read-only.
 */
export interface BillingReadCacheOptions {
  /** How long a cached read may be served, in milliseconds. Default 5000. */
  ttlMs?: number;
  /** Maximum cached reads before the least-recently-used one is evicted. Default 500. */
  maxEntries?: number;
}

/** Stable, type-tagged serialization of cache arguments (Dates included, object keys sorted). */
function cachePart(value: unknown): string {
  if (value === undefined) return 'u';
  if (value === null) return 'n';
  if (value instanceof Date) return `d${value.getTime()}`;
  if (Array.isArray(value)) return `[${value.map(cachePart).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys.map((key) => `${key}:${cachePart(record[key])}`).join(',')}}`;
  }
  return `${typeof value}:${String(value)}`;
}

/** A billing model class, as far as {@link bindModel} needs one. */
interface BindableModel {
  table: string;
  connection?: string | undefined;
  boot(): void;
  name: string;
}

/**
 * The model the store actually queries: `model` itself when it already reads the right place,
 * else a subclass that names the configured connection and schema.
 *
 * A subclass rather than a mutation: the shipped models are module singletons, and two stores
 * (two schemas in one test run, or an app's own store beside the default) must not rewrite each
 * other's table. Columns, hooks and `instanceof` all carry over to the subclass.
 */
function bindModel<Model extends BindableModel>(model: Model, db: BillingDatabaseOptions): Model {
  if (db.connection === undefined && db.schema === undefined) return model;
  model.boot();
  const table =
    db.schema !== undefined && !model.table.includes('.')
      ? `${db.schema}.${model.table}`
      : model.table;
  const connection = model.connection ?? db.connection;
  if (table === model.table && connection === model.connection) return model;
  const Base = model as unknown as new (...args: unknown[]) => object;
  const Bound = class extends Base {} as unknown as Model;
  Object.defineProperty(Bound, 'name', { value: model.name });
  Bound.table = table;
  if (connection !== undefined) Bound.connection = connection;
  return Bound;
}

/** Lucid hands back Luxon `DateTime`s; the read SPI speaks plain `Date`. */
function toDate(value: DateTime | null | undefined): Date | null {
  return value ? value.toJSDate() : null;
}

/**
 * Read a single aggregate row.
 *
 * Every aggregate query below must go through `.pojo()`. A model query builder hydrates
 * its rows into model INSTANCES, and a value with no matching column — `count(*) as total`
 * — is not assigned to the instance; it is tucked into `$extras`. Reading `row.total` off
 * the instance therefore yields `undefined`, which `?? 0` then turns into a confident,
 * silent zero. `.pojo()` opts out of hydration and hands back the raw row.
 *
 * Counts also come back as strings on some drivers (Postgres `bigint`), hence the `Number`.
 */
function toCount(rows: unknown): number {
  const first = (rows as Array<{ total?: string | number }> | undefined)?.[0];
  return Number(first?.total ?? 0);
}

/**
 * The instant a deadline query looks up to: `now + withinHours`.
 *
 * There is no lower bound on purpose. A deadline that has already PASSED is still open and
 * still unanswered, and excluding it would make the alert go quiet at exactly the moment it
 * became true.
 */
function deadlineCutoff(query: { withinHours: number; now?: Date }): Date {
  const now = query.now ?? new Date();
  return new Date(now.getTime() + query.withinHours * 3_600_000);
}

/** One dispute row, normalized for reading. `amount` stays integer minor units. */
function disputeItem(row: {
  id: string;
  gatewayId: string;
  paymentGatewayId: string;
  provider: string;
  status: string;
  reason: string | null;
  amount: number | null;
  currency: string | null;
  evidenceDueBy: DateTime | null;
  outcome: string | null;
  openedAt: DateTime | null;
  closedAt: DateTime | null;
  createdAt: DateTime;
  updatedAt?: DateTime | null;
}): DisputeListItem {
  return {
    id: String(row.id),
    gatewayId: row.gatewayId,
    paymentGatewayId: row.paymentGatewayId,
    provider: row.provider,
    status: row.status,
    reason: row.reason ?? null,
    // `bigint` comes back as a STRING on Postgres, like every other amount in this store.
    amount: row.amount === null || row.amount === undefined ? null : Number(row.amount),
    currency: row.currency ?? null,
    evidenceDueBy: toDate(row.evidenceDueBy),
    outcome: row.outcome ?? null,
    openedAt: toDate(row.openedAt),
    closedAt: toDate(row.closedAt),
    createdAt: toDate(row.createdAt),
    updatedAt: toDate(row.updatedAt),
  };
}

/**
 * The normalized event, as a jsonb-storable value.
 *
 * Drivers normalize onto object shapes (`PaymentWebhookData`, `SubscriptionWebhookData`), but
 * `WebhookEvent.data` is `unknown` and a driver may hand back anything. Anything that is not
 * an object is stored as `null` rather than coerced: the retry checks for `null` and says it
 * cannot replay, which is a better answer than rebuilding an event around a string.
 */
function normalizedColumn(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/**
 * What a ledger row records in `payment_gateway_id`: the normalized `gatewayId` of a
 * `payment.*` event — payment and dispute events both key on the payment — and `''` for an event
 * about anything else. A `payment.*` event that normalized no id stays `NULL`, so the timeline
 * still finds it the way it finds rows recorded before the column existed.
 */
function paymentGatewayIdOf(
  type: string,
  normalized: Record<string, unknown> | null,
): string | null {
  if (!type.startsWith('payment.')) return '';
  const gatewayId = normalized?.gatewayId;
  return typeof gatewayId === 'string' && gatewayId !== '' ? gatewayId : null;
}

/** Whether a driver error is a unique-constraint violation, on any dialect this store runs on. */
function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: unknown; errno?: unknown; message?: unknown } | null;
  if (e === null || typeof e !== 'object') return false;
  // Postgres `unique_violation`, MySQL `ER_DUP_ENTRY`, SQLite `SQLITE_CONSTRAINT_UNIQUE`.
  if (e.code === '23505' || e.code === 'ER_DUP_ENTRY' || e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
    return true;
  }
  if (e.errno === 1062) return true;
  return typeof e.message === 'string' && /UNIQUE constraint failed/i.test(e.message);
}

/** The affected-row count of a query-builder `update`, which drivers report as a number or a
 *  one-element array. */
function affectedRows(result: unknown): number {
  const first = Array.isArray(result) ? result[0] : result;
  return Number(first ?? 0);
}

/**
 * Whether a driver error says the table or column does not exist — on any dialect this store
 * runs on — rather than some other failure.
 */
function isMissingRelationError(error: unknown): boolean {
  const e = error as { code?: unknown; errno?: unknown; message?: unknown } | null;
  if (e === null || typeof e !== 'object') return false;
  // Postgres `undefined_table`, `undefined_column`, `invalid_schema_name`.
  if (e.code === '42P01' || e.code === '42703' || e.code === '3F000') return true;
  // MySQL `ER_NO_SUCH_TABLE`, `ER_BAD_FIELD_ERROR`, `ER_BAD_DB_ERROR`.
  if (e.errno === 1146 || e.errno === 1054 || e.errno === 1049) return true;
  // SQLite reports both as a message under the generic `SQLITE_ERROR`.
  return typeof e.message === 'string' && /no such (table|column)/i.test(e.message);
}

/** The part of a billing model the capability probe uses. */
interface ProbedModel {
  table: string;
  connection?: string;
  query(): {
    pojo(): {
      whereRaw(sql: string): PromiseLike<unknown> & { select(column: string): unknown };
    };
  };
}

type CustomerInstance = InstanceType<typeof DefaultCustomer>;
type SubscriptionInstance = InstanceType<typeof DefaultSubscription>;
type PaymentInstance = InstanceType<typeof DefaultPayment>;
type WebhookEventInstance = InstanceType<typeof DefaultWebhookEvent>;
type UsageEventInstance = InstanceType<typeof DefaultUsageEvent>;
type DisputeInstance = InstanceType<typeof DefaultDispute>;
type AuditEventInstance = InstanceType<typeof DefaultAuditEvent>;

/** One ledger row, normalized for reading. The stored payload is NEVER part of it. */
function webhookEventItem(row: WebhookEventInstance): WebhookEventListItem {
  return {
    id: String(row.id),
    gatewayEventId: row.gatewayEventId,
    provider: row.provider,
    type: row.type,
    status: row.status,
    error: row.error ?? null,
    createdAt: toDate(row.createdAt),
    updatedAt: toDate(row.updatedAt),
  };
}

/** One customer-mapping row, normalized for reading. Shared by both customer reads. */
function customerItem(row: CustomerInstance): CustomerListItem {
  return {
    id: String(row.id),
    gatewayId: row.gatewayId,
    provider: row.provider,
    ownerType: row.ownerType ?? null,
    ownerId: row.ownerId ?? null,
    email: row.email ?? null,
    name: row.name ?? null,
    taxId: row.taxId ?? null,
    createdAt: toDate(row.createdAt),
    updatedAt: toDate(row.updatedAt),
  };
}

/** One audit row, normalized for reading. `amount` is BIGINT — a STRING on Postgres. */
function auditItem(row: AuditEventInstance): AuditEventListItem {
  return {
    id: String(row.id),
    action: row.action,
    actor: row.actor ?? null,
    provider: row.provider ?? null,
    subjectType: row.subjectType ?? null,
    subjectId: row.subjectId ?? null,
    amount: row.amount === null || row.amount === undefined ? null : Number(row.amount),
    currency: row.currency ?? null,
    message: row.message ?? null,
    metadata: (row.metadata as Record<string, unknown> | null | undefined) ?? null,
    createdAt: toDate(row.createdAt),
  };
}

/**
 * Lucid implementation of {@link BillingStore}. Resolves the models passed in (defaulting
 * to the bundled ones) and writes through them, so custom models/composed mixins keep
 * working with the same store.
 */
/**
 * O subconjunto do query builder do Lucid que os filtros de assinatura usam.
 *
 * Estrutural em vez do tipo do Lucid porque `count()`/`sum()` devolvem builders com genéricos
 * diferentes, e o filtro é o mesmo nos dois — tipar pelo que é CHAMADO evita um cast por
 * chamada sem afrouxar nada que importe.
 */
interface SubscriptionQuery {
  where(column: string, value: unknown): SubscriptionQuery;
  where(column: string, operator: string, value: unknown): SubscriptionQuery;
  whereNotNull(column: string): SubscriptionQuery;
}

/**
 * The part of a Lucid query builder the tenant (owner) scope uses. Structural for the same reason
 * as {@link SubscriptionQuery}: list, count and sum builders differ only in their generics.
 */
interface ScopeQuery {
  where(callback: (query: ScopeQuery) => void): ScopeQuery;
  orWhere(callback: (query: ScopeQuery) => void): ScopeQuery;
  whereIn(column: string, values: readonly unknown[] | object): ScopeQuery;
  whereNotIn(column: string, values: readonly unknown[] | object): ScopeQuery;
  orWhereNotIn(column: string, values: readonly unknown[] | object): ScopeQuery;
  whereNull(column: string): ScopeQuery;
  orWhereNull(column: string): ScopeQuery;
  whereNotNull(column: string): ScopeQuery;
  whereRaw(sql: string): ScopeQuery;
}

export class LucidBillingStore
  implements
    BillingStore<
      SubscriptionInstance,
      PaymentInstance,
      WebhookEventInstance,
      UsageEventInstance,
      CustomerInstance,
      DisputeInstance
    >
{
  /**
   * Per-column answers to "does this install's table actually have it?", cached per store.
   *
   * `external_reference` and `normalized` arrive in a SECOND migration
   * (an earlier schema), because the first one is already in production
   * everywhere this package is installed. An app that upgrades the package before running it
   * must keep taking webhooks — a payment that records no reference, and a ledger row the
   * dashboard cannot replay, are both survivable; a `column ... does not exist` on every
   * gateway delivery is not. So the write asks once, per column, and skips what is not there —
   * out loud. See {@link LucidBillingStore.#probe}.
   *
   * Keyed by connection, table and column. One probe per column per process, then nothing.
   */
  #columnCache: Map<string, Promise<boolean>> = new Map();

  /** Reads honour `owners` (tenant scope). See {@link BillingStore.ownerScoping}. */
  readonly ownerScoping = true;

  /**
   * Whether to create the billing tables on first use. On by default — the ecosystem
   * convention is that a lib owns its own schema, the same way `@adonis-agora/durable` and
   * `@adonis-agora/authz` do. An app that wants explicit control sets
   * `billing.autoCreateSchema: false` and calls {@link createBillingTables} from a migration
   * instead; both paths run the SAME DDL, so they cannot drift.
   */
  #autoCreateSchema: boolean;

  /**
   * The one-shot schema promise. Cached so the DDL runs once per store, not once per query,
   * and so concurrent first calls await the same round trip rather than racing six
   * `CREATE TABLE IF NOT EXISTS` statements against each other.
   */
  #schemaReady: Promise<void> | undefined;

  #customerModel: typeof DefaultCustomer;
  #subscriptionModel: typeof DefaultSubscription;
  #paymentModel: typeof DefaultPayment;
  #webhookEventModel: typeof DefaultWebhookEvent;
  #usageEventModel: typeof DefaultUsageEvent;
  #disputeModel: typeof DefaultDispute;
  #auditEventModel: typeof DefaultAuditEvent;

  /** `billing.connection` / `billing.schema`, as this store was built with them. */
  readonly database: Readonly<BillingDatabaseOptions>;

  /** The one-shot "can this connection hold `schema`?" answer. See {@link LucidBillingStore.#ready}. */
  #dialectChecked = false;

  /** 2.x read-through cache for list/count/aggregate/point reads. See {@link BillingReadCacheOptions}. */
  #readCache = new Map<string, { value: Promise<unknown>; expiresAt: number }>();
  #cacheEnabled = true;
  #cacheTtlMs = 5000;
  #cacheMaxEntries = 500;

  constructor(
    models: BillingModels = {},
    options: {
      autoCreateSchema?: boolean;
      cache?: boolean | BillingReadCacheOptions;
    } & BillingDatabaseOptions = {},
  ) {
    if (options.schema !== undefined) assertBillingSchemaName(options.schema);
    this.database = Object.freeze({
      ...(options.connection !== undefined ? { connection: options.connection } : {}),
      ...(options.schema !== undefined ? { schema: options.schema } : {}),
    });
    const db = this.database;
    this.#autoCreateSchema = options.autoCreateSchema !== false;
    const cache = options.cache ?? true;
    this.#cacheEnabled = cache !== false;
    this.#cacheTtlMs =
      typeof cache === 'object' && cache.ttlMs !== undefined ? Math.max(0, cache.ttlMs) : 5000;
    this.#cacheMaxEntries =
      typeof cache === 'object' && cache.maxEntries !== undefined
        ? Math.max(1, Math.floor(cache.maxEntries))
        : 500;
    this.#customerModel = bindModel(
      (models.customerModel ?? DefaultCustomer) as typeof DefaultCustomer,
      db,
    );
    this.#subscriptionModel = bindModel(
      (models.subscriptionModel ?? DefaultSubscription) as typeof DefaultSubscription,
      db,
    );
    this.#paymentModel = bindModel(
      (models.paymentModel ?? DefaultPayment) as typeof DefaultPayment,
      db,
    );
    this.#webhookEventModel = bindModel(
      (models.webhookEventModel ?? DefaultWebhookEvent) as typeof DefaultWebhookEvent,
      db,
    );
    this.#usageEventModel = bindModel(
      (models.usageEventModel ?? DefaultUsageEvent) as typeof DefaultUsageEvent,
      db,
    );
    this.#disputeModel = bindModel(
      (models.disputeModel ?? DefaultDispute) as typeof DefaultDispute,
      db,
    );
    this.#auditEventModel = bindModel(
      (models.auditEventModel ?? DefaultAuditEvent) as typeof DefaultAuditEvent,
      db,
    );
    // So `dropBillingTables()` can invalidate the memo below. Without it a suite that drops
    // the tables between groups leaves this store certain they still exist, and every
    // following query fails on a table nothing will re-create.
    registerBillingSchemaCache(() => {
      this.#schemaReady = undefined;
      this.#columnCache.clear();
      this.#readCache.clear();
    });
  }

  /** Drop every cached read (use after out-of-band writes when the cache is enabled). */
  clearCache(): void {
    this.#readCache.clear();
  }

  /** Invalidate the read cache after a write through this store. */
  #invalidate(): void {
    this.#readCache.clear();
  }

  /**
   * Run a read through the cache: one in-flight promise per key (concurrent identical reads
   * coalesce), served for `ttlMs`, evicted LRU past `maxEntries`, never caching a rejection.
   */
  #cached<T>(method: string, args: unknown[], run: () => Promise<T>): Promise<T> {
    if (!this.#cacheEnabled) return run();
    const key = `${method}:${cachePart(args)}`;
    const now = Date.now();
    const existing = this.#readCache.get(key);
    if (existing !== undefined) {
      if (existing.expiresAt > now) {
        this.#readCache.delete(key);
        this.#readCache.set(key, existing);
        return existing.value as Promise<T>;
      }
      this.#readCache.delete(key);
    }
    const value = run();
    this.#readCache.set(key, { value, expiresAt: now + this.#cacheTtlMs });
    value.catch(() => {
      if (this.#readCache.get(key)?.value === value) this.#readCache.delete(key);
    });
    while (this.#readCache.size > this.#cacheMaxEntries) {
      const oldest = this.#readCache.keys().next().value;
      if (oldest === undefined) break;
      this.#readCache.delete(oldest);
    }
    return value;
  }

  /**
   * Create the billing tables if they are not there. Idempotent, and safe to call from an
   * app that already ran the published migration — every statement is `IF NOT EXISTS`.
   *
   * Public because an app that turns `autoCreateSchema` off may still want it in a seeder or
   * a test bootstrap without reaching for the standalone function.
   */
  /**
   * Turn the automatic schema creation off after construction.
   *
   * One direction only, and deliberately: the flag exists to keep a library from running
   * DDL against a database somebody else owns, so honouring `false` wherever it appears is
   * the safe move and there is no way to switch it back on from here.
   *
   * It exists because the flag can arrive after the store does. An app that builds its own
   * store — `billing.store: () => lucidBillingStore({ paymentModel: MyPayment })` — has
   * already constructed it by the time the provider reads the config, and skipping the flag
   * there would create tables in exactly the shared database it was set to protect.
   */
  disableAutoCreateSchema(): void {
    this.#autoCreateSchema = false;
  }

  async ensureSchema(): Promise<void> {
    // NOT gated by `#ready()`: that is what calls this, and awaiting it here would have the
    // promise await itself. A deadlock, not a crash — every query would hang forever.
    await createBillingTables(this.#paymentModel.query().client as unknown as LucidDatabase, {
      schema: this.database.schema,
    });
  }

  /**
   * Refuse a `schema` the billing connection cannot hold (SQLite), before anything is read or
   * written. Called by the provider at boot, and again on first use for a store built by hand.
   * Needs no round trip: the dialect is configuration.
   */
  assertDatabase(): void {
    if (this.#dialectChecked || this.database.schema === undefined) return;
    assertSchemaDialect(
      this.database.schema,
      detectDialect(this.#paymentModel.query().client as unknown as LucidDatabase),
    );
    this.#dialectChecked = true;
  }

  /**
   * Awaited at the top of every public method.
   *
   * Every one, not just the writes: a read against a table that does not exist is the same
   * error, and it is the first thing an app hits — a dashboard opened before the first
   * charge. `test/lucid_store_schema.spec.ts` enumerates this class's public methods and
   * fails when one of them skips this, because "I added a method and forgot" is exactly how
   * a lazily-created schema becomes a schema that exists most of the time.
   */
  async #ready(): Promise<void> {
    this.assertDatabase();
    if (!this.#autoCreateSchema) return;
    if (!this.#schemaReady) this.#schemaReady = this.ensureSchema();
    return this.#schemaReady;
  }

  /**
   * Does the table this model reads have `column`? See {@link LucidBillingStore.#probe}.
   */
  async #hasColumn(model: ProbedModel, column: string): Promise<boolean> {
    return this.#probe(model, column);
  }

  /**
   * Does this install have the `billing_disputes` table at all?
   *
   * Same question as {@link LucidBillingStore.hasColumn}, one level up, and for the same
   * reason: `billing_disputes` arrives in a THIRD migration (an earlier schema), so an
   * app that upgrades the package before running it has a processor that wants to write
   * disputes and no table to write them to. The dispute row is ADDITIONAL — the payment row
   * still moves, the diagnostics still publish — so with `autoCreateSchema: false` a missing
   * table skips the write (with a warning) and every dispute read answers empty, rather than
   * failing every gateway delivery with `relation "billing_disputes" does not exist`.
   */
  async #hasDisputesTable(): Promise<boolean> {
    return this.#probe(this.#disputeModel, undefined);
  }

  /**
   * Does this install have `billing_audit_events`?
   *
   * Same question, same tolerance: the table arrives after the package shipped, and every write
   * to it is ADDITIONAL to an action that already happened. Refusing a refund the gateway
   * already accepted because the audit note could not be filed would be strictly worse than
   * filing no note.
   */
  async #hasAuditTable(): Promise<boolean> {
    return this.#probe(this.#auditEventModel, undefined);
  }

  /**
   * "Can this model read `column` (or, without one, its table at all)?", answered once per
   * process and cached.
   *
   * The probe is a query THROUGH THE MODEL — `SELECT <column> FROM <model table> WHERE 1 = 0` —
   * not a catalog lookup. A catalog lookup (`columnsInfo`) filters by the connection's current
   * schema and takes the table name verbatim, so a model whose `static table` is qualified
   * (`billing.billing_disputes`) or that lives in another schema came back with no columns,
   * read as "not installed", and every dispute and audit write was skipped without a word. The
   * model query resolves the table exactly the way the real INSERT will, whatever the schema,
   * search path or connection.
   *
   * Only a "no such table/column" error counts as missing. Any other failure answers "present",
   * so the real query then says exactly what is wrong.
   *
   * A missing answer is never silent:
   * - `autoCreateSchema` on: the store just ran the DDL, so the model reading a table that is not
   *   there means it points somewhere the DDL did not create (another connection, schema or
   *   table name). That is a configuration error, and the caller gets it as one.
   * - `autoCreateSchema` off: the app owns the DDL and has not run it yet — the documented
   *   upgrade window. The write is skipped, as before, and a warning names what is missing and
   *   how to add it, once per process.
   */
  #probe(model: ProbedModel, column: string | undefined): Promise<boolean> {
    const key = `${model.connection ?? ''}|${model.table}|${column ?? '*'}`;
    let answer = this.#columnCache.get(key);
    if (answer === undefined) {
      const builder = model.query().pojo().whereRaw('1 = 0');
      if (column !== undefined) builder.select(column);
      answer = Promise.resolve(builder).then(
        () => true,
        (error: unknown) => {
          if (!isMissingRelationError(error)) return true;
          return this.#missing(model, column, error);
        },
      );
      this.#columnCache.set(key, answer);
    }
    return answer;
  }

  /** What to do with a probe that found nothing. See {@link LucidBillingStore.#probe}. */
  #missing(model: ProbedModel, column: string | undefined, error: unknown): false {
    const what =
      column === undefined ? `table "${model.table}"` : `column "${model.table}.${column}"`;
    const where = model.connection === undefined ? '' : ` on connection "${model.connection}"`;
    const cause = error instanceof Error ? error.message : String(error);
    if (this.#autoCreateSchema) {
      throw new Error(
        `[@adonis-agora/payments] The ${what}${where} does not exist, although autoCreateSchema created the billing tables. ` +
          `The model reads a table the DDL did not create — check its connection and \`static table\`. (${cause})`,
        { cause: error },
      );
    }
    console.warn(
      `[@adonis-agora/payments] The ${what}${where} does not exist and autoCreateSchema is off, so the billing data that goes there is NOT being stored. ` +
        'Run a migration that calls `createBillingTables` (see the troubleshooting docs), then restart.',
    );
    return false;
  }

  /** `gateway_id`s of the customers owned by one of the scope's tenants. */
  #tenantCustomerIds(scope: BillingOwnerScope): object {
    return this.#customerModel
      .query()
      .select('gateway_id')
      .whereIn('owner_type', [...scope.tenantOwnerTypes])
      .whereIn('owner_id', [...scope.tenantIds]);
  }

  /** `gateway_id`s of every customer owned by SOME tenant. */
  #stampedCustomerIds(scope: BillingOwnerScope): object {
    return this.#customerModel
      .query()
      .select('gateway_id')
      .whereIn('owner_type', [...scope.tenantOwnerTypes])
      .whereNotNull('owner_id');
  }

  /**
   * Confine a read to `scope` through a column holding a gateway CUSTOMER id (`customer_id` on
   * payments, subscriptions and usage). A row with no customer, or whose customer no tenant owns,
   * is a "no tenant" row.
   */
  #scopeByCustomer(builder: unknown, column: string, scope: BillingOwnerScope | undefined): void {
    if (scope === undefined) return;
    const query = builder as ScopeQuery;
    const tenants = scope.tenantIds.length > 0 && scope.tenantOwnerTypes.length > 0;
    if (!tenants && !scope.includeNull) {
      query.whereRaw('1 = 0');
      return;
    }
    if (scope.includeNull && scope.tenantOwnerTypes.length === 0) return;
    query.where((group) => {
      if (tenants) group.whereIn(column, this.#tenantCustomerIds(scope));
      if (scope.includeNull) {
        group.orWhere((none) => {
          none.whereNull(column).orWhereNotIn(column, this.#stampedCustomerIds(scope));
        });
      }
    });
  }

  /** {@link #scopeByCustomer} for `billing_customers` itself. */
  #scopeCustomers(builder: unknown, scope: BillingOwnerScope | undefined): void {
    if (scope === undefined) return;
    const query = builder as ScopeQuery;
    const types = [...scope.tenantOwnerTypes];
    const tenants = scope.tenantIds.length > 0 && types.length > 0;
    if (!tenants && !scope.includeNull) {
      query.whereRaw('1 = 0');
      return;
    }
    if (scope.includeNull && types.length === 0) return;
    query.where((group) => {
      if (tenants) {
        group.where((own) => {
          own.whereIn('owner_type', types).whereIn('owner_id', [...scope.tenantIds]);
        });
      }
      if (scope.includeNull) {
        group.orWhere((none) => {
          none.whereNull('owner_type').orWhereNull('owner_id').orWhereNotIn('owner_type', types);
        });
      }
    });
  }

  /** {@link #scopeByCustomer} for disputes, through the disputed payment's customer. */
  #scopeDisputes(builder: unknown, scope: BillingOwnerScope | undefined): void {
    if (scope === undefined) return;
    const query = builder as ScopeQuery;
    const tenants = scope.tenantIds.length > 0 && scope.tenantOwnerTypes.length > 0;
    if (!tenants && !scope.includeNull) {
      query.whereRaw('1 = 0');
      return;
    }
    if (scope.includeNull && scope.tenantOwnerTypes.length === 0) return;
    const paymentsOf = (customers: object): object =>
      (this.#paymentModel.query().select('gateway_id') as unknown as ScopeQuery).whereIn(
        'customer_id',
        customers,
      );
    query.where((group) => {
      if (tenants) {
        group.whereIn('payment_gateway_id', paymentsOf(this.#tenantCustomerIds(scope)));
      }
      if (scope.includeNull) {
        group.orWhere((none) => {
          none.whereNotIn('payment_gateway_id', paymentsOf(this.#stampedCustomerIds(scope)));
        });
      }
    });
  }

  async saveCustomer(customer: {
    gatewayId: string;
    provider: string;
    ownerType?: string | null;
    ownerId?: string | null;
    email?: string | null;
    name?: string | null;
    taxId?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<CustomerInstance> {
    await this.#ready();
    this.#invalidate();
    const existing = await this.findCustomerByGatewayId(customer.gatewayId);
    const row = (existing ?? new this.#customerModel()) as CustomerInstance;
    row.gatewayId = customer.gatewayId;
    row.provider = customer.provider;
    // Absent fields do NOT erase what is already recorded: a later call that only knows the
    // gateway id — a reconcile, a webhook — would otherwise blank the owner mapping that an
    // earlier, better-informed call wrote, which is the whole reason the row exists.
    if (customer.ownerType !== undefined) row.ownerType = customer.ownerType;
    if (customer.ownerId !== undefined) row.ownerId = customer.ownerId;
    if (customer.email !== undefined) row.email = customer.email;
    if (customer.name !== undefined) row.name = customer.name;
    if (customer.taxId !== undefined) row.taxId = customer.taxId;
    if (customer.metadata !== undefined) row.metadata = customer.metadata;
    await row.save();
    this.#invalidate();
    return row;
  }

  async findCustomerByGatewayId(gatewayId: string): Promise<CustomerInstance | null> {
    return this.#cached('findCustomerByGatewayId', [gatewayId], async () => {
      await this.#ready();
      return (await this.#customerModel.findBy('gateway_id', gatewayId)) as CustomerInstance | null;
    });
  }

  async findCustomerByOwner(
    ownerType: string,
    ownerId: string,
    provider: string,
  ): Promise<CustomerInstance | null> {
    return this.#cached('findCustomerByOwner', [ownerType, ownerId, provider], async () => {
      await this.#ready();
      return (await this.#customerModel
        .query()
        .where('owner_type', ownerType)
        .where('owner_id', ownerId)
        .where('provider', provider)
        .first()) as CustomerInstance | null;
    });
  }

  /**
   * One page of a newest-first list (`created_at, id` descending — the builder carries the order).
   * `page`/`size` read by offset; `keyset` seeks past the previous page's last row with a predicate
   * every dialect can range-scan on `(created_at[, id])`, and reads one row more than `size` so
   * the caller knows whether another page follows. The timestamp is bound as a Luxon `DateTime`,
   * so it is written in the same format the column was (on SQLite, a string compared as one).
   */
  #page(builder: unknown, query: { page?: number; size?: number; keyset?: BillingKeyset }) {
    const b = builder as {
      client: { dialect: { dateTimeFormat: string } };
      where(callback: (q: KeysetBuilder) => void): unknown;
      limit(n: number): { offset(n: number): unknown } & PromiseLike<unknown>;
    };
    const size = clampSize(query.size);
    if (query.keyset === undefined) return b.limit(size).offset(listOffset(query.page, query.size));
    const after = query.keyset.after;
    if (after !== undefined) {
      // Written exactly as `@column.dateTime` writes the column on this dialect.
      const at = DateTime.fromJSDate(after.createdAt).toFormat(b.client.dialect.dateTimeFormat);
      b.where((q) => {
        q.where('created_at', '<=', at).where((tie) => {
          tie.where('created_at', '<', at).orWhere('id', '<', after.id);
        });
      });
    }
    return b.limit(size + 1);
  }

  async listCustomers(query: CustomerListQuery): Promise<CustomerListItem[]> {
    return this.#cached('listCustomers', [query], async () => {
      await this.#ready();
      const builder = this.#customerModel
        .query()
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc');
      this.#applyCustomerFilters(builder, query);
      const rows = (await this.#page(builder, query)) as CustomerInstance[];
      return rows.map(customerItem);
    });
  }

  async countCustomers(query: CustomerCountQuery): Promise<number> {
    return this.#cached('countCustomers', [query], async () => {
      await this.#ready();
      const builder = this.#customerModel.query().count('* as total').pojo();
      this.#applyCustomerFilters(builder, query);
      return toCount(await builder);
    });
  }

  /** The customer filters, applied identically by the list and the count. */
  #applyCustomerFilters(builder: unknown, query: CustomerCountQuery): void {
    const b = builder as { where(column: string, value: unknown): unknown };
    if (query.provider !== undefined) b.where('provider', query.provider);
    if (query.ownerType !== undefined) b.where('owner_type', query.ownerType);
    if (query.ownerId !== undefined) b.where('owner_id', query.ownerId);
    if (query.gatewayId !== undefined) b.where('gateway_id', query.gatewayId);
    this.#scopeCustomers(builder, query.owners);
  }

  async listCustomersByGatewayIds(gatewayIds: readonly string[]): Promise<CustomerListItem[]> {
    return this.#cached('listCustomersByGatewayIds', [gatewayIds], async () => {
      await this.#ready();
      // No ids means no query. `whereIn('gateway_id', [])` is a guaranteed-empty scan on some
      // dialects and a syntax error on others; either way it is a round trip for a known answer.
      if (gatewayIds.length === 0) return [];
      const rows = (await this.#customerModel
        .query()
        .whereIn('gateway_id', [...new Set(gatewayIds)])) as CustomerInstance[];
      return rows.map(customerItem);
    });
  }

  /*
   * Parameter taken FROM THE CONTRACT instead of restated.
   *
   * It used to be an inline copy, and it drifted: `externalReference` was added to
   * `BillingStore.saveSubscription` and never here, so the field was silently unassignable
   * and every subscription persisted without the id its app routes on. TypeScript could not
   * complain — a narrower parameter is allowed — so the two definitions disagreed in
   * production while both compiled.
   */
  async saveSubscription(
    sub: Parameters<BillingStore['saveSubscription']>[0],
  ): Promise<SubscriptionInstance> {
    await this.#ready();
    this.#invalidate();
    const handoff = prefetchedRow<SubscriptionInstance>(sub, PREFETCHED_SUBSCRIPTION);
    const existing =
      handoff instanceof this.#subscriptionModel
        ? handoff
        : await this.findSubscriptionByGatewayId(sub.gatewayId);
    const row = (existing ?? new this.#subscriptionModel()) as SubscriptionInstance;
    row.gatewayId = sub.gatewayId;
    row.provider = sub.provider;
    row.customerId = sub.customerId;
    row.status = sub.status;
    row.planId = sub.planId;
    row.trialEndsAt = sub.trialEndsAt ? DateTime.fromJSDate(sub.trialEndsAt) : null;
    row.endsAt = sub.endsAt ? DateTime.fromJSDate(sub.endsAt) : null;
    // `!== undefined`, não truthiness: ausente é "este evento não falou de preço" e preserva o
    // que já estava. Um `subscription.canceled` não carrega valor, e sobrescrever com null
    // apagaria o preço que o `created` gravou.
    if (sub.amount !== undefined) row.amount = sub.amount;
    if (sub.currency !== undefined) row.currency = sub.currency;
    if (sub.cycle !== undefined) row.cycle = sub.cycle;
    /*
     * Same absent-vs-null rule as `amount` above, and it matters more here: this is the id
     * the APP routes on. A `subscription.canceled` event carries no external reference, and
     * writing `null` through would erase the only key `listSubscriptions({ externalReference })`
     * can find the row by — at the exact moment an operator is looking for it.
     *
     * This line was MISSING while the contract, the list filter and the in-memory store all
     * had it: `saveSubscription` accepted an `externalReference` and dropped it on the floor,
     * so a gateway-mode subscription persisted with a null reference and became unfindable by
     * the app that created it. The type-level work looked complete; only a test against the
     * real store showed the write was not there.
     */
    if (sub.externalReference !== undefined) row.externalReference = sub.externalReference;
    row.payload = sub.payload ?? {};
    await row.save();
    this.#invalidate();
    return row;
  }

  async createManagedSubscription(sub: ManagedSubscriptionInput): Promise<SubscriptionInstance> {
    await this.#ready();
    this.#invalidate();
    const row = new this.#subscriptionModel() as SubscriptionInstance;
    // No `gatewayId`: nothing was created at the gateway. It stays null, which is why the
    // column is nullable and `findSubscriptionByGatewayId` can never reach this row.
    row.gatewayId = null;
    row.provider = sub.provider;
    row.customerId = sub.customerId;
    row.status = sub.status;
    row.planId = sub.planId;
    row.managed = true;
    row.amount = sub.amount;
    row.currency = sub.currency;
    row.cycle = sub.cycle;
    row.method = sub.method ?? null;
    row.description = sub.description ?? null;
    row.externalReference = sub.externalReference ?? null;
    row.currentPeriodStart = DateTime.fromJSDate(sub.currentPeriodStart);
    row.currentPeriodEnd = DateTime.fromJSDate(sub.currentPeriodEnd);
    row.nextChargeAt = sub.nextChargeAt ? DateTime.fromJSDate(sub.nextChargeAt) : null;
    row.cancelAtPeriodEnd = false;
    row.paymentMethodId = sub.paymentMethodId ?? null;
    row.payload = sub.payload ?? {};
    await row.save();
    this.#invalidate();
    return row;
  }

  async findSubscriptionById(id: string): Promise<SubscriptionInstance | null> {
    return this.#cached('findSubscriptionById', [id], async () => {
      await this.#ready();
      return (await this.#subscriptionModel.find(id)) as SubscriptionInstance | null;
    });
  }

  async updateManagedSubscription(
    id: string,
    patch: ManagedSubscriptionPatch,
  ): Promise<SubscriptionInstance | null> {
    await this.#ready();
    this.#invalidate();
    const row = (await this.#subscriptionModel.find(id)) as SubscriptionInstance | null;
    if (row === null) return null;

    if (patch.status !== undefined) row.status = patch.status;
    if (patch.amount !== undefined) row.amount = patch.amount;
    if (patch.description !== undefined) row.description = patch.description;
    if (patch.cycle !== undefined) row.cycle = patch.cycle;
    if (patch.currentPeriodStart !== undefined) {
      row.currentPeriodStart = DateTime.fromJSDate(patch.currentPeriodStart);
    }
    if (patch.currentPeriodEnd !== undefined) {
      row.currentPeriodEnd = DateTime.fromJSDate(patch.currentPeriodEnd);
    }
    // `null` is a MEANING here (stop renewing), not "leave alone" — hence the explicit
    // `undefined` check rather than a truthiness one.
    if (patch.nextChargeAt !== undefined) {
      row.nextChargeAt = patch.nextChargeAt ? DateTime.fromJSDate(patch.nextChargeAt) : null;
    }
    if (patch.cancelAtPeriodEnd !== undefined) row.cancelAtPeriodEnd = patch.cancelAtPeriodEnd;
    if (patch.endsAt !== undefined) {
      row.endsAt = patch.endsAt ? DateTime.fromJSDate(patch.endsAt) : null;
    }
    if (patch.paymentMethodId !== undefined) row.paymentMethodId = patch.paymentMethodId;
    if (patch.planId !== undefined) row.planId = patch.planId;
    // Without these three the failure streak never reached the database: the console's
    // "failing renewals" list stayed empty and a retry delay would restart from the first step.
    if (patch.lastRenewalError !== undefined) row.lastRenewalError = patch.lastRenewalError;
    if (patch.lastRenewalAttemptAt !== undefined) {
      row.lastRenewalAttemptAt = patch.lastRenewalAttemptAt
        ? DateTime.fromJSDate(patch.lastRenewalAttemptAt)
        : null;
    }
    if (patch.renewalFailureCount !== undefined) {
      row.renewalFailureCount = patch.renewalFailureCount;
    }
    await row.save();
    this.#invalidate();
    return row;
  }

  async listDueManagedSubscriptions(now: Date, limit: number): Promise<SubscriptionInstance[]> {
    return this.#cached('listDueManagedSubscriptions', [now, limit], async () => {
      await this.#ready();
      return (await this.#subscriptionModel
        .query()
        .where('managed', true)
        .where('status', 'active')
        .whereNotNull('next_charge_at')
        .where('next_charge_at', '<=', DateTime.fromJSDate(now).toSQL() ?? now.toISOString())
        .orderBy('next_charge_at', 'asc')
        .limit(limit)) as SubscriptionInstance[];
    });
  }

  async listSubscriptions(query: SubscriptionListQuery): Promise<SubscriptionListItem[]> {
    return this.#cached('listSubscriptions', [query], async () => {
      await this.#ready();
      const builder = this.#subscriptionModel
        .query()
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc');
      this.#applySubscriptionFilters(builder, query);
      const rows = (await this.#page(builder, query)) as SubscriptionInstance[];
      return rows.map((row) => ({
        id: String(row.id),
        gatewayId: row.gatewayId,
        provider: row.provider,
        status: row.status,
        planId: row.planId,
        customerId: row.customerId ?? null,
        externalReference: row.externalReference ?? null,
        trialEndsAt: toDate(row.trialEndsAt),
        endsAt: toDate(row.endsAt),
        createdAt: toDate(row.createdAt),
        updatedAt: toDate(row.updatedAt),
        // Sem estes campos o console não sabe dizer quanto uma assinatura GERENCIADA cobra nem
        // quando vem a próxima — e numa linha gerenciada não há `gatewayId` para abrir no painel
        // do gateway e descobrir. Era a lista inteira mostrando um id nulo e nada mais.
        managed: row.managed === true,
        amount: row.amount ?? null,
        currency: row.currency ?? null,
        cycle: row.cycle ?? null,
        currentPeriodEnd: toDate(row.currentPeriodEnd),
        nextChargeAt: toDate(row.nextChargeAt),
        cancelAtPeriodEnd: row.cancelAtPeriodEnd === true,
        lastRenewalError: row.lastRenewalError ?? null,
        lastRenewalAttemptAt: toDate(row.lastRenewalAttemptAt),
        renewalFailureCount: row.renewalFailureCount ?? 0,
      }));
    });
  }

  /** The filters `listSubscriptions`, `countSubscriptions` and `subscriptionAmountByCycle` share. */
  #applySubscriptionFilters(builder: SubscriptionQuery, query: SubscriptionCountQuery): void {
    this.#scopeByCustomer(builder, 'customer_id', query.owners);
    if (query.status !== undefined) builder.where('status', query.status);
    if (query.provider !== undefined) builder.where('provider', query.provider);
    // Exact equality, like `listPayments`: a LIKE would let `clinic-4` match `clinic-42`.
    if (query.externalReference !== undefined) {
      builder.where('external_reference', query.externalReference);
    }
    if (query.gatewayId !== undefined) builder.where('gateway_id', query.gatewayId);
    if (query.customerId !== undefined) builder.where('customer_id', query.customerId);
    if (query.id !== undefined) builder.where('id', query.id);
    if (query.createdBefore !== undefined) builder.where('created_at', '<', query.createdBefore);
    if (query.createdAfter !== undefined) builder.where('created_at', '>=', query.createdAfter);
    if (query.managed !== undefined) builder.where('managed', query.managed);
    if (query.nextChargeBefore !== undefined) {
      // `whereNotNull` junto: `next_charge_at` nulo é "não renova mais", e num comparador SQL
      // isso não é "menor que agora" — é NULL, que sai do resultado. Explícito para o leitor.
      builder.whereNotNull('next_charge_at').where('next_charge_at', '<', query.nextChargeBefore);
    }
    if (query.minRenewalFailures !== undefined) {
      builder.where('renewal_failure_count', '>=', query.minRenewalFailures);
    }
  }

  async countSubscriptions(query: SubscriptionCountQuery): Promise<number> {
    return this.#cached('countSubscriptions', [query], async () => {
      await this.#ready();
      const builder = this.#subscriptionModel.query().count('* as total').pojo();
      this.#applySubscriptionFilters(builder as unknown as SubscriptionQuery, query);
      return toCount(await builder);
    });
  }

  async subscriptionAmountByCycle(
    query: BillingCountQuery & OwnerScoped,
  ): Promise<SubscriptionCycleTotal[]> {
    return this.#cached('subscriptionAmountByCycle', [query], async () => {
      await this.#ready();
      const builder = this.#subscriptionModel
        .query()
        .select('cycle')
        .sum('amount as total')
        .count('* as count')
        .groupBy('cycle')
        .pojo();
      this.#applySubscriptionFilters(builder as unknown as SubscriptionQuery, query);
      const rows = (await builder) as unknown as {
        cycle: string | null;
        total: string | number | null;
        count: string | number | null;
      }[];
      return rows
        .filter((row): row is typeof row & { cycle: string } => typeof row.cycle === 'string')
        .map((row) => ({
          cycle: row.cycle,
          // `SUM` de BIGINT volta como STRING no node-postgres, pela mesma razão que `amount`
          // volta: acima de 2^53 a precisão se perderia em silêncio.
          total: Number(row.total ?? 0),
          count: Number(row.count ?? 0),
        }));
    });
  }

  async findSubscriptionByGatewayId(gatewayId: string): Promise<SubscriptionInstance | null> {
    return this.#cached('findSubscriptionByGatewayId', [gatewayId], async () => {
      await this.#ready();
      const row = await this.#subscriptionModel.findBy('gateway_id', gatewayId);
      return row as SubscriptionInstance | null;
    });
  }

  async savePayment(payment: {
    gatewayId: string;
    provider: string;
    status: string;
    amount: number;
    currency: string;
    customerId?: string | null;
    subscriptionId?: string | null;
    externalReference?: string | null;
    paidAt?: Date | null;
    refundedAmount?: number | null;
    payload?: Record<string, unknown>;
  }): Promise<PaymentInstance> {
    await this.#ready();
    this.#invalidate();
    const handoff = prefetchedRow<PaymentInstance>(payment, PREFETCHED_PAYMENT);
    const existing =
      handoff instanceof this.#paymentModel
        ? handoff
        : await this.findPaymentByGatewayId(payment.gatewayId);
    const row = (existing ?? new this.#paymentModel()) as PaymentInstance;
    row.gatewayId = payment.gatewayId;
    row.provider = payment.provider;
    row.status = payment.status;
    row.amount = payment.amount;
    row.currency = payment.currency;
    row.customerId = payment.customerId ?? null;
    row.subscriptionId = payment.subscriptionId ?? null;
    // An ABSENT reference does not erase the stored one — same rule as `saveCustomer`'s owner
    // mapping, and for a sharper reason: `payment.succeeded` carries the app's reference,
    // `payment.refunded` and `payment.disputed` frequently do not, and blanking it there would
    // destroy the only key `findPaymentByExternalReference` can route on. `null` still clears.
    if (
      payment.externalReference !== undefined &&
      (await this.#hasColumn(this.#paymentModel, 'external_reference'))
    ) {
      row.externalReference = payment.externalReference;
    }
    // An ABSENT `paidAt` does not erase the stored one — the same leave-alone rule as the
    // reference above, and with a sharper consequence. `payment.refunded`,
    // `payment.disputed` and `payment.dispute_closed` all call this WITHOUT a `paidAt`
    // (a refund/dispute payload carries no settlement date), and `revenue()` filters on
    // `status = 'paid' AND paid_at >= from AND paid_at < to`. Writing `null` through meant a
    // dispute closed as WON restored `status = 'paid'` with `paid_at = NULL`, so the recovered
    // money vanished from every windowed revenue figure — permanently, because `paid_at` is
    // the only record of when the charge landed. `null` still clears it, explicitly.
    if (payment.paidAt !== undefined) {
      row.paidAt = payment.paidAt === null ? null : DateTime.fromJSDate(payment.paidAt);
    }
    // Same leave-alone rule, same reason: only a partial-refund event knows this figure, and
    // every other write about the payment would otherwise reset it to zero.
    if (
      payment.refundedAmount !== undefined &&
      (await this.#hasColumn(this.#paymentModel, 'refunded_amount'))
    ) {
      row.refundedAmount = payment.refundedAmount;
    }
    row.payload = payment.payload ?? {};
    await row.save();
    this.#invalidate();
    return row;
  }

  async findPaymentByGatewayId(gatewayId: string): Promise<PaymentInstance | null> {
    return this.#cached('findPaymentByGatewayId', [gatewayId], async () => {
      await this.#ready();
      const row = await this.#paymentModel.findBy('gateway_id', gatewayId);
      return row as PaymentInstance | null;
    });
  }

  async findPaymentByExternalReference(reference: string): Promise<PaymentInstance | null> {
    return this.#cached('findPaymentByExternalReference', [reference], async () => {
      await this.#ready();
      // An install that has not run an earlier schema has no column to match on,
      // and every row it holds would answer `null` anyway — so say `null` instead of raising
      // `column "external_reference" does not exist` at a browser that is merely polling.
      if (!(await this.#hasColumn(this.#paymentModel, 'external_reference'))) return null;
      // Newest first: nothing stops an app reusing a reference across retries, and the row an
      // operator (or a polling checkout page) means is the most recent one.
      const row = await this.#paymentModel
        .query()
        .where('external_reference', reference)
        .orderBy('created_at', 'desc')
        .first();
      return row as PaymentInstance | null;
    });
  }

  async listPayments(query: PaymentListQuery): Promise<PaymentListItem[]> {
    return this.#cached('listPayments', [query], async () => {
      await this.#ready();
      const builder = this.#paymentModel
        .query()
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc');
      if (!(await this.#applyPaymentFilters(builder, query))) return [];
      const rows = (await this.#page(builder, query)) as PaymentInstance[];
      return rows.map((row) => ({
        id: String(row.id),
        gatewayId: row.gatewayId,
        provider: row.provider,
        status: row.status,
        amount: Number(row.amount),
        currency: row.currency,
        customerId: row.customerId ?? null,
        subscriptionId: row.subscriptionId ?? null,
        externalReference: row.externalReference ?? null,
        // `bigint` arrives as a STRING on Postgres, and `undefined` on an install whose table
        // predates the column — both normalize to the same honest answer.
        refundedAmount:
          row.refundedAmount === null || row.refundedAmount === undefined
            ? null
            : Number(row.refundedAmount),
        paidAt: toDate(row.paidAt),
        createdAt: toDate(row.createdAt),
        updatedAt: toDate(row.updatedAt),
      }));
    });
  }

  async countPayments(query: PaymentCountQuery): Promise<number> {
    return this.#cached('countPayments', [query], async () => {
      await this.#ready();
      const builder = this.#paymentModel.query().count('* as total').pojo();
      if (!(await this.#applyPaymentFilters(builder, query))) return 0;
      if (query.createdBefore !== undefined) builder.where('created_at', '<', query.createdBefore);
      if (query.createdAfter !== undefined) builder.where('created_at', '>=', query.createdAfter);
      return toCount(await builder);
    });
  }

  /**
   * The payment filters, applied identically by the list and the count. `false` when the query
   * can match nothing: an install that has not run the `external_reference` ALTER has no column
   * to match on, and an empty answer beats raising `column does not exist` at a filter box.
   */
  async #applyPaymentFilters(
    builder: unknown,
    query: Omit<PaymentListQuery, 'page' | 'size'>,
  ): Promise<boolean> {
    const b = builder as { where(column: string, value: unknown): unknown };
    if (query.status !== undefined) b.where('status', query.status);
    if (query.provider !== undefined) b.where('provider', query.provider);
    if (query.gatewayId !== undefined) b.where('gateway_id', query.gatewayId);
    if (query.customerId !== undefined) b.where('customer_id', query.customerId);
    if (query.subscriptionId !== undefined) b.where('subscription_id', query.subscriptionId);
    if (query.externalReference !== undefined) {
      if (!(await this.#hasColumn(this.#paymentModel, 'external_reference'))) return false;
      b.where('external_reference', query.externalReference);
    }
    this.#scopeByCustomer(builder, 'customer_id', query.owners);
    return true;
  }

  async saveDispute(dispute: {
    gatewayId: string;
    paymentGatewayId: string;
    provider: string;
    status: string;
    reason?: string | null;
    amount?: number | null;
    currency?: string | null;
    evidenceDueBy?: Date | null;
    outcome?: string | null;
    openedAt?: Date | null;
    closedAt?: Date | null;
    payload?: Record<string, unknown>;
  }): Promise<DisputeInstance | null> {
    await this.#ready();
    this.#invalidate();
    if (!(await this.#hasDisputesTable())) return null;
    const handoff = prefetchedRow<DisputeInstance>(dispute, PREFETCHED_DISPUTE);
    const existing =
      handoff instanceof this.#disputeModel
        ? handoff
        : await this.findDisputeByGatewayId(dispute.gatewayId);
    const row = (existing ?? new this.#disputeModel()) as DisputeInstance;
    row.gatewayId = dispute.gatewayId;
    row.paymentGatewayId = dispute.paymentGatewayId;
    row.provider = dispute.provider;
    row.status = dispute.status;
    // A new row starts with every optional column explicitly `null` rather than absent, so a
    // reader never has to tell "the gateway sent nothing" apart from "the column was omitted".
    if (existing === null) {
      row.reason = null;
      row.amount = null;
      row.currency = null;
      row.evidenceDueBy = null;
      row.outcome = null;
      row.closedAt = null;
      row.payload = {};
    }
    // Absent does NOT erase: the event that OPENS a dispute carries the deadline and the
    // reason, and the one that CLOSES it carries neither. Blanking them on the close would
    // destroy the only record of the window that was answered. `null` still clears.
    if (dispute.reason !== undefined) row.reason = dispute.reason;
    if (dispute.amount !== undefined) row.amount = dispute.amount;
    if (dispute.currency !== undefined) row.currency = dispute.currency;
    if (dispute.evidenceDueBy !== undefined) {
      row.evidenceDueBy = dispute.evidenceDueBy ? DateTime.fromJSDate(dispute.evidenceDueBy) : null;
    }
    if (dispute.outcome !== undefined) row.outcome = dispute.outcome;
    if (dispute.closedAt !== undefined) {
      row.closedAt = dispute.closedAt ? DateTime.fromJSDate(dispute.closedAt) : null;
    }
    // `openedAt` is when the dispute FIRST reached us and is never moved afterwards: a later
    // event re-stamping it would make every dispute look brand new and destroy the only
    // measure of how long one has been open.
    if (existing === null || existing.openedAt === null) {
      row.openedAt = dispute.openedAt ? DateTime.fromJSDate(dispute.openedAt) : DateTime.now();
    }
    if (dispute.payload !== undefined) row.payload = dispute.payload;
    await row.save();
    this.#invalidate();
    return row;
  }

  async findDisputeByGatewayId(gatewayId: string): Promise<DisputeInstance | null> {
    return this.#cached('findDisputeByGatewayId', [gatewayId], async () => {
      await this.#ready();
      if (!(await this.#hasDisputesTable())) return null;
      return (await this.#disputeModel.findBy('gateway_id', gatewayId)) as DisputeInstance | null;
    });
  }

  async findOpenDisputeByPayment(paymentGatewayId: string): Promise<DisputeInstance | null> {
    return this.#cached('findOpenDisputeByPayment', [paymentGatewayId], async () => {
      await this.#ready();
      if (!(await this.#hasDisputesTable())) return null;
      const row = await this.#disputeModel
        .query()
        .where('payment_gateway_id', paymentGatewayId)
        .whereIn('status', [...OPEN_DISPUTE_STATUSES])
        .orderBy('created_at', 'desc')
        .first();
      return row as DisputeInstance | null;
    });
  }

  async listDisputes(query: DisputeListQuery): Promise<DisputeListItem[]> {
    return this.#cached('listDisputes', [query], async () => {
      await this.#ready();
      if (!(await this.#hasDisputesTable())) return [];
      const builder = this.#disputeModel
        .query()
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc');
      this.#applyDisputeFilters(builder, query);
      const rows = (await this.#page(builder, query)) as DisputeInstance[];
      return rows.map(disputeItem);
    });
  }

  async countDisputes(query: DisputeCountQuery): Promise<number> {
    return this.#cached('countDisputes', [query], async () => {
      await this.#ready();
      if (!(await this.#hasDisputesTable())) return 0;
      const builder = this.#disputeModel.query().count('* as total').pojo();
      this.#applyDisputeFilters(builder, query);
      if (query.createdBefore !== undefined) builder.where('created_at', '<', query.createdBefore);
      if (query.createdAfter !== undefined) builder.where('created_at', '>=', query.createdAfter);
      return toCount(await builder);
    });
  }
  /** The dispute filters, applied identically by the list and the count. */
  #applyDisputeFilters(builder: unknown, query: Omit<DisputeListQuery, 'page' | 'size'>): void {
    const b = builder as { where(column: string, value: unknown): unknown };
    if (query.status !== undefined) b.where('status', query.status);
    if (query.provider !== undefined) b.where('provider', query.provider);
    if (query.paymentGatewayId !== undefined) b.where('payment_gateway_id', query.paymentGatewayId);
    this.#scopeDisputes(builder, query.owners);
  }

  async listDisputesDueWithin(query: DisputeDeadlineQuery): Promise<DisputeListItem[]> {
    return this.#cached('listDisputesDueWithin', [query], async () => {
      await this.#ready();
      if (!(await this.#hasDisputesTable())) return [];
      const builder = this.#disputeModel
        .query()
        .whereIn('status', [...OPEN_DISPUTE_STATUSES])
        // Explicit, though `<=` would already exclude NULLs: a gateway that sent no deadline
        // gives nothing to be late for, and the reader should not have to know SQL's NULL rules
        // to be sure of that.
        .whereNotNull('evidence_due_by')
        .where('evidence_due_by', '<=', deadlineCutoff(query))
        // Soonest first — the priority order, not the arrival order. The only list in this store
        // that is not newest-first.
        .orderBy('evidence_due_by', 'asc');
      if (query.provider !== undefined) builder.where('provider', query.provider);
      this.#scopeDisputes(builder, query.owners);
      const rows = (await builder
        .limit(clampSize(query.size))
        .offset(listOffset(query.page, query.size))) as DisputeInstance[];
      return rows.map(disputeItem);
    });
  }

  async countDisputesDueWithin(
    query: Omit<DisputeDeadlineQuery, 'page' | 'size'>,
  ): Promise<number> {
    return this.#cached('countDisputesDueWithin', [query], async () => {
      await this.#ready();
      if (!(await this.#hasDisputesTable())) return 0;
      const builder = this.#disputeModel
        .query()
        .whereIn('status', [...OPEN_DISPUTE_STATUSES])
        .whereNotNull('evidence_due_by')
        .where('evidence_due_by', '<=', deadlineCutoff(query))
        .count('* as total')
        .pojo();
      if (query.provider !== undefined) builder.where('provider', query.provider);
      this.#scopeDisputes(builder, query.owners);
      return toCount(await builder);
    });
  }

  async listOpenDisputes(query: OpenDisputeQuery): Promise<DisputeListItem[]> {
    return this.#cached('listOpenDisputes', [query], async () => {
      await this.#ready();
      if (!(await this.#hasDisputesTable())) return [];
      // Oldest FIRST, and it is the opposite of every other list here. With no deadline to sort
      // on, "nobody has answered this for eleven days" is the only priority signal there is.
      const builder = this.#disputeModel
        .query()
        .whereIn('status', [...OPEN_DISPUTE_STATUSES])
        .orderBy('created_at', 'asc');
      if (query.provider !== undefined) builder.where('provider', query.provider);
      this.#scopeDisputes(builder, query.owners);
      const rows = (await builder
        .limit(clampSize(query.size))
        .offset(listOffset(query.page, query.size))) as DisputeInstance[];
      return rows.map(disputeItem);
    });
  }

  async countOpenDisputes(query: { provider?: string } & OwnerScoped): Promise<number> {
    return this.#cached('countOpenDisputes', [query], async () => {
      await this.#ready();
      if (!(await this.#hasDisputesTable())) return 0;
      const builder = this.#disputeModel
        .query()
        .whereIn('status', [...OPEN_DISPUTE_STATUSES])
        .count('* as total')
        .pojo();
      if (query.provider !== undefined) builder.where('provider', query.provider);
      this.#scopeDisputes(builder, query.owners);
      return toCount(await builder);
    });
  }

  async recordAuditEvent(event: {
    action: string;
    actor?: string | null;
    provider?: string | null;
    subjectType?: string | null;
    subjectId?: string | null;
    amount?: number | null;
    currency?: string | null;
    message?: string | null;
    metadata?: Record<string, unknown> | null;
    createdAt?: Date;
  }): Promise<AuditEventListItem | null> {
    await this.#ready();
    this.#invalidate();
    if (!(await this.#hasAuditTable())) return null;
    const row = new this.#auditEventModel() as AuditEventInstance;
    row.action = event.action;
    row.actor = event.actor ?? null;
    row.provider = event.provider ?? null;
    row.subjectType = event.subjectType ?? null;
    row.subjectId = event.subjectId ?? null;
    row.amount = event.amount ?? null;
    row.currency = event.currency ?? null;
    row.message = event.message ?? null;
    row.metadata = event.metadata ?? null;
    if (event.createdAt !== undefined) row.createdAt = DateTime.fromJSDate(event.createdAt);
    await row.save();
    this.#invalidate();
    return auditItem(row);
  }

  async listAuditEvents(query: AuditEventQuery): Promise<AuditEventListItem[]> {
    return this.#cached('listAuditEvents', [query], async () => {
      await this.#ready();
      if (!(await this.#hasAuditTable())) return [];
      const builder = this.#auditEventModel
        .query()
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc');
      this.#applyAuditFilters(builder, query);
      const rows = (await this.#page(builder, query)) as AuditEventInstance[];
      return rows.map(auditItem);
    });
  }

  async countAuditEvents(query: AuditEventCountQuery): Promise<number> {
    return this.#cached('countAuditEvents', [query], async () => {
      await this.#ready();
      if (!(await this.#hasAuditTable())) return 0;
      const builder = this.#auditEventModel.query().count('* as total').pojo();
      this.#applyAuditFilters(builder, query);
      return toCount(await builder);
    });
  }

  /** The audit filter, applied identically by the list and the count — see `#matchesCount`'s
   *  note in the in-memory store: a bound one of them ignored would report a healthy zero. */
  #applyAuditFilters(
    builder: {
      where(column: string, value: unknown): unknown;
      where(column: string, operator: string, value: unknown): unknown;
      whereIn(column: string, values: unknown[]): unknown;
    },
    query: AuditEventCountQuery,
  ): void {
    if (query.action !== undefined) builder.where('action', query.action);
    if (query.actions !== undefined) builder.whereIn('action', [...query.actions]);
    if (query.actor !== undefined) builder.where('actor', query.actor);
    if (query.provider !== undefined) builder.where('provider', query.provider);
    if (query.subjectType !== undefined) builder.where('subject_type', query.subjectType);
    if (query.subjectId !== undefined) builder.where('subject_id', query.subjectId);
    if (query.createdBefore !== undefined) builder.where('created_at', '<', query.createdBefore);
    if (query.createdAfter !== undefined) builder.where('created_at', '>=', query.createdAfter);
  }

  async recordWebhookEvent(event: {
    gatewayEventId: string;
    provider: string;
    type: string;
    payload: Record<string, unknown>;
    normalized?: unknown;
  }): Promise<WebhookEventInstance | null> {
    await this.#ready();
    this.#invalidate();
    const row = new this.#webhookEventModel() as WebhookEventInstance;
    row.gatewayEventId = event.gatewayEventId;
    row.provider = event.provider;
    row.type = event.type;
    row.status = 'received';
    row.payload = event.payload;
    const normalized = normalizedColumn(event.normalized);
    if (normalized !== null && (await this.#hasColumn(this.#webhookEventModel, 'normalized'))) {
      row.normalized = normalized;
    }
    if (await this.#hasColumn(this.#webhookEventModel, 'payment_gateway_id')) {
      row.paymentGatewayId = paymentGatewayIdOf(event.type, normalized);
    }
    row.error = null;
    // The INSERT is the claim: the unique `gateway_event_id` lets exactly one of several
    // concurrent deliveries of the same event through, and every other one lands below.
    try {
      await row.save();
      this.#invalidate();
      return row;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const existing = (await this.#webhookEventModel.findBy(
        'gateway_event_id',
        event.gatewayEventId,
      )) as WebhookEventInstance | null;
      if (existing === null) throw error;
      return this.#reclaimFailed(existing);
    }
  }

  /**
   * A previous attempt failed: claim it again so the retry re-runs. Anything else (in flight,
   * or already processed) is a redelivery, answered `null`.
   *
   * Conditional on `status = 'failed'` in the UPDATE itself, so of two retries racing for the
   * same failed row exactly one gets it back. `payload` and `normalized` are not touched: the
   * retry re-claims this row precisely to read back what the original delivery recorded.
   */
  async #reclaimFailed(existing: WebhookEventInstance): Promise<WebhookEventInstance | null> {
    if (existing.status !== 'failed') return null;
    const claimed = await this.#updateWebhookEvent(
      existing.id,
      { status: 'received', error: null },
      'failed',
    );
    if (!claimed) return null;
    existing.status = 'received';
    existing.error = null;
    return existing;
  }

  /**
   * One `UPDATE` by primary key, optionally only while the row is in `whenStatus`. Answers
   * whether a row changed. `updatedAt` is stamped here because a query-builder update skips
   * the model's `autoUpdate`.
   */
  async #updateWebhookEvent(
    id: string,
    fields: { status: string; error?: string | null },
    whenStatus?: string,
  ): Promise<boolean> {
    const query = this.#webhookEventModel.query().where('id', id);
    if (whenStatus !== undefined) query.where('status', whenStatus);
    const format = query.client.dialect.dateTimeFormat;
    const result: unknown = await query.update({
      ...fields,
      updatedAt: DateTime.now().toFormat(format),
    });
    this.#invalidate();
    return affectedRows(result) > 0;
  }

  async markWebhookProcessed(id: string): Promise<void> {
    await this.#ready();
    await this.#updateWebhookEvent(id, { status: 'processed' });
  }

  async markWebhookFailed(id: string, error: string): Promise<void> {
    await this.#ready();
    await this.#updateWebhookEvent(id, { status: 'failed', error });
  }

  async listWebhookEvents(query: WebhookEventListQuery): Promise<WebhookEventListItem[]> {
    return this.#cached('listWebhookEvents', [query], async () => {
      await this.#ready();
      const builder = this.#webhookEventModel
        .query()
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc');
      if (query.status !== undefined) builder.where('status', query.status);
      if (query.provider !== undefined) builder.where('provider', query.provider);
      if (query.type !== undefined) builder.where('type', query.type);
      const rows = (await this.#page(builder, query)) as WebhookEventInstance[];
      return rows.map(webhookEventItem);
    });
  }

  async listWebhookEventsForPayment(
    paymentGatewayId: string,
    query: { size?: number } = {},
  ): Promise<WebhookEventListItem[]> {
    return this.#cached('listWebhookEventsForPayment', [paymentGatewayId, query], async () => {
      await this.#ready();
      // An empty needle would match the whole table — the timeline of "no payment at all".
      if (paymentGatewayId === '') return [];
      const size = clampSize(query.size);
      if (!(await this.#hasColumn(this.#webhookEventModel, 'payment_gateway_id'))) {
        return (await this.#payloadMentioning(paymentGatewayId, size, false)).map(webhookEventItem);
      }
      // Rows recorded with the column are an indexed equality. Rows recorded before it existed
      // (`NULL`) can only be found in their payload; the `IS NULL` keeps that scan to them.
      const [recorded, older] = await Promise.all([
        this.#webhookEventModel
          .query()
          .where('payment_gateway_id', paymentGatewayId)
          .orderBy('created_at', 'desc')
          .limit(size) as unknown as Promise<WebhookEventInstance[]>,
        this.#payloadMentioning(paymentGatewayId, size, true),
      ]);
      return [...recorded, ...older]
        .sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis())
        .slice(0, size)
        .map(webhookEventItem);
    });
  }

  /** The ledger rows whose stored payload contains `needle`, newest first. */
  async #payloadMentioning(
    needle: string,
    size: number,
    onlyUnlinked: boolean,
  ): Promise<WebhookEventInstance[]> {
    // The payload column's type differs per dialect (JSONB / JSON / TEXT) and only one of the
    // three can be compared to a string directly, so it is cast. MySQL spells the text type
    // `CHAR`; Postgres and SQLite take `TEXT`.
    const dialect = detectDialect(
      this.#webhookEventModel.query().client as unknown as LucidDatabase,
    );
    const textType = /mysql|mariadb/i.test(dialect ?? '') ? 'CHAR' : 'TEXT';
    const builder = this.#webhookEventModel.query();
    if (onlyUnlinked) builder.whereNull('payment_gateway_id');
    return (await builder
      .whereRaw(`CAST(payload AS ${textType}) LIKE ?`, [`%${needle}%`])
      .orderBy('created_at', 'desc')
      .limit(size)) as WebhookEventInstance[];
  }

  async findWebhookEventByGatewayEventId(
    gatewayEventId: string,
  ): Promise<WebhookEventListItem | null> {
    return this.#cached('findWebhookEventByGatewayEventId', [gatewayEventId], async () => {
      await this.#ready();
      const row = (await this.#webhookEventModel.findBy(
        'gateway_event_id',
        gatewayEventId,
      )) as WebhookEventInstance | null;
      if (!row) return null;
      return webhookEventItem(row);
    });
  }

  async countWebhookEvents(query: WebhookEventCountQuery): Promise<number> {
    return this.#cached('countWebhookEvents', [query], async () => {
      await this.#ready();
      const builder = this.#webhookEventModel.query().count('* as total').pojo();
      if (query.status !== undefined) builder.where('status', query.status);
      if (query.provider !== undefined) builder.where('provider', query.provider);
      if (query.type !== undefined) builder.where('type', query.type);
      if (query.createdBefore !== undefined) builder.where('created_at', '<', query.createdBefore);
      if (query.createdAfter !== undefined) builder.where('created_at', '>=', query.createdAfter);
      return toCount(await builder);
    });
  }

  async webhookEventBreakdown(query: BillingCountQuery): Promise<WebhookEventBreakdownLine[]> {
    return this.#cached('webhookEventBreakdown', [query], async () => {
      await this.#ready();
      const builder = this.#webhookEventModel
        .query()
        .select('provider', 'type')
        .count('* as total')
        .groupBy('provider', 'type')
        .orderBy('total', 'desc')
        .pojo();
      if (query.status !== undefined) builder.where('status', query.status);
      if (query.createdBefore !== undefined) builder.where('created_at', '<', query.createdBefore);
      if (query.createdAfter !== undefined) builder.where('created_at', '>=', query.createdAfter);
      // Through `unknown`: the query builder is typed as yielding model instances, but a
      // grouped `select(...).count(...)` yields aggregate rows, which do not overlap with it.
      const rows = (await builder) as unknown as Array<{
        provider: string;
        type: string;
        total: string | number;
      }>;
      return rows.map((row) => ({
        provider: row.provider,
        type: row.type,
        count: Number(row.total),
      }));
    });
  }

  async recordUsage(event: {
    subscriptionId?: string | null;
    customerId?: string;
    scope?: UsageScope | null;
    meter: string;
    quantity: number;
    metadata?: Record<string, unknown>;
    recordedAt?: Date;
  }): Promise<UsageEventInstance> {
    await this.#ready();
    this.#invalidate();
    const row = new this.#usageEventModel() as UsageEventInstance;
    row.subscriptionId = event.subscriptionId ?? null;
    row.customerId = event.customerId ?? null;
    row.scopeType = event.scope?.type ?? null;
    row.scopeId = event.scope?.id ?? null;
    row.meter = event.meter;
    row.quantity = event.quantity;
    row.metadata = event.metadata ?? {};
    row.recordedAt = event.recordedAt ? DateTime.fromJSDate(event.recordedAt) : DateTime.now();
    await row.save();
    this.#invalidate();
    return row;
  }

  async usageReport(
    query: {
      subscriptionId?: string;
      customerId?: string;
      scope?: UsageScope;
      meter?: string;
      from?: Date;
      to?: Date;
    } & OwnerScoped,
  ): Promise<Array<{ meter: string; quantity: number }>> {
    return this.#cached('usageReport', [query], async () => {
      await this.#ready();
      const builder = this.#usageEventModel
        .query()
        .select('meter')
        .sum('quantity as quantity')
        .groupBy('meter')
        .pojo();
      // Every filter combines, as in InMemoryBillingStore — dropping `customerId` when a
      // subscription is given would over-count in production and not in tests.
      if (query.subscriptionId !== undefined)
        builder.where('subscription_id', query.subscriptionId);
      if (query.customerId !== undefined) builder.where('customer_id', query.customerId);
      // Both halves, always: a scope id is only unique within its type.
      if (query.scope !== undefined) {
        builder.where('scope_type', query.scope.type).where('scope_id', query.scope.id);
      }
      if (query.meter !== undefined) builder.where('meter', query.meter);
      if (query.from !== undefined) builder.where('recorded_at', '>=', query.from);
      if (query.to !== undefined) builder.where('recorded_at', '<', query.to);
      this.#scopeByCustomer(builder, 'customer_id', query.owners);
      const rows = await builder;
      return (rows as Array<{ meter: string; quantity: string | number }>).map((row) => ({
        meter: row.meter,
        quantity: Number(row.quantity),
      }));
    });
  }

  async revenue(query: { from?: Date; to?: Date } & OwnerScoped): Promise<number> {
    return this.#cached('revenue', [query], async () => {
      await this.#ready();
      const builder = this.#paymentModel
        .query()
        .where('status', 'paid')
        .sum('amount as total')
        .pojo();
      this.#scopeByCustomer(builder, 'customer_id', query.owners);
      if (query.from !== undefined) builder.where('paid_at', '>=', query.from);
      if (query.to !== undefined) builder.where('paid_at', '<', query.to);
      return toCount(await builder);
    });
  }

  /**
   * Gross minus what came back. Same rows, same window, one subtraction.
   *
   * Three details this has to get right, each of which has already bitten this package:
   *
   * 1. `COALESCE(refunded_amount, 0)`. `refunded_amount` is `NULL` on every row written before
   *    the column existed, and SQL `amount - NULL` is `NULL`, which propagates through `SUM`
   *    and turns the whole window into `NULL` — one legacy row would report zero net revenue
   *    for an install that took a million. `NULL` means "nothing came back".
   * 2. `SUM` over no rows is `NULL`, not `0`; `toCount` normalizes it, exactly as `revenue()`
   *    already relies on.
   * 3. Postgres returns a `BIGINT` sum as a STRING. `toCount` runs it through `Number` for the
   *    same reason `amount` is read through `Number` everywhere else in this file — without it
   *    the metric would cross the API as `"9000"` and the SPA would render `"9000" / 100`.
   *
   * An install whose table predates the column has no refund recorded anywhere, so net IS
   * gross — and asking for a column Postgres does not have would raise `column
   * "refunded_amount" does not exist` at a dashboard that is merely loading its overview.
   */
  async netRevenue(query: { from?: Date; to?: Date } & OwnerScoped): Promise<number> {
    return this.#cached('netRevenue', [query], async () => {
      await this.#ready();
      if (!(await this.#hasColumn(this.#paymentModel, 'refunded_amount'))) {
        return this.revenue(query);
      }
      const builder = this.#paymentModel.query().where('status', 'paid').pojo();
      builder.select(builder.client.raw('SUM(amount - COALESCE(refunded_amount, 0)) as total'));
      this.#scopeByCustomer(builder, 'customer_id', query.owners);
      if (query.from !== undefined) builder.where('paid_at', '>=', query.from);
      if (query.to !== undefined) builder.where('paid_at', '<', query.to);
      return toCount(await builder);
    });
  }

  async countActiveSubscriptions(query: OwnerScoped = {}): Promise<number> {
    return this.#cached('countActiveSubscriptions', [query], async () => {
      await this.#ready();
      const builder = this.#subscriptionModel
        .query()
        .whereIn('status', ['active', 'trialing'])
        .count('* as total')
        .pojo();
      this.#scopeByCustomer(builder, 'customer_id', query.owners);
      return toCount(await builder);
    });
  }
}

/** Builder matching the authkit `lucidStores(...)` convention. */
export function lucidBillingStore(
  models: BillingModels = {},
  options: {
    autoCreateSchema?: boolean;
    cache?: boolean | BillingReadCacheOptions;
  } & BillingDatabaseOptions = {},
): BillingStore {
  return new LucidBillingStore(models, options);
}
