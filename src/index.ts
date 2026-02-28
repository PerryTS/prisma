/**
 * perry-prisma: Perry native implementation of Prisma ORM.
 *
 * Drop-in replacement for @prisma/client. Backed by sqlx + MySQL via Rust FFI.
 * The native library reads prisma/schema.prisma at Rust build time (build.rs).
 *
 * Lazy-connects on first query, exactly like the real @prisma/client.
 */

// FFI declarations — Perry resolves these to the Rust native library.
// All functions are synchronous (return NaN-boxed strings via i64).
declare function prisma_connect(configJson: string): string;
declare function prisma_disconnect(handleJson: string): string;
declare function prisma_execute(payloadJson: string): string;
declare function prisma_transaction_begin(handleJson: string): string;
declare function prisma_transaction_end(optionsJson: string): string;

// ─── Constructor options (matches @prisma/client API) ─────────────────────────

export type LogLevel = 'query' | 'info' | 'warn' | 'error';

export interface PrismaClientOptions {
  log?: Array<LogLevel | { level: LogLevel; emit?: 'event' | 'stdout' }>;
  datasources?: {
    db?: { url?: string };
  };
  datasourceUrl?: string;
  errorFormat?: 'pretty' | 'colorless' | 'minimal';
}

// ─── Model Types ──────────────────────────────────────────────────────────────

export interface User {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
  lastActiveAt?: Date | null;
  lastLoginAt?: Date | null;
  deviceTokens?: DeviceToken[];
  watchedWallets?: WatchedWallet[];
  sessions?: Session[];
}

export interface WatchedWallet {
  id: string;
  userId: string;
  address: string;
  label: string;
  ensName?: string | null;
  notes?: string | null;
  isFavorite: boolean;
  createdAt: Date;
  updatedAt: Date;
  notificationsEnabled: boolean;
  notifyChainIds: any;
  notifyAllTx: boolean;
  notifyDexSwaps: boolean;
  notifyNftTransfers: boolean;
  notifyNativeTransfers: boolean;
  notifyTokenTransfers: boolean;
  isIndexed: boolean;
  indexedAt?: Date | null;
  lastSyncBlock?: any | null;
  user?: User;
  sentPushes?: SentPush[];
}

export interface DeviceToken {
  id: string;
  userId: string;
  deviceToken: string;
  deviceType: string;
  deviceName?: string | null;
  apnsEnvironment?: string | null;
  isActive: boolean;
  pushEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
  user?: User;
}

export interface TokenPrice {
  id: string;
  tokenAddress: string;
  chainId: number;
  usdPrice: number;
  nativePrice?: any | null;
  source?: string | null;
  poolAddress?: string | null;
  confidence?: number | null;
  liquidityUsd?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NativeCurrencyPrice {
  id: string;
  chainId: number;
  currency: string;
  usdPrice: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CachedTransaction {
  id: string;
  txHash: string;
  chainId: number;
  blockNumber: bigint;
  blockTimestamp: Date;
  fromAddress: string;
  toAddress?: string | null;
  value: string;
  input: string;
  gas: string;
  gasPrice: string;
  maxFeePerGas?: string | null;
  maxPriorityFee?: string | null;
  nonce: bigint;
  transactionIndex: number;
  type?: number | null;
  status?: number | null;
  gasUsed?: string | null;
  contractAddress?: string | null;
  logs: any;
  createdAt: Date;
}

export interface CachedBlock {
  id: string;
  blockNumber: bigint;
  chainId: number;
  timestamp: Date;
  blockHash: string;
  createdAt: Date;
}

export interface AddressTransactionLink {
  id: string;
  address: string;
  txHash: string;
  chainId: number;
  role: string;
  createdAt: Date;
}

export interface SentPush {
  id: string;
  watchedWalletId: string;
  txHash: string;
  chainId: number;
  transactionType: string;
  title: string;
  body: string;
  payload?: any | null;
  deviceTokensSent: number;
  deviceTokensFailed: number;
  deliveryStatus: string;
  errorMessage?: string | null;
  sentAt: Date;
  watchedWallet?: WatchedWallet;
}

export interface ChainSyncState {
  id: string;
  chainId: number;
  lastProcessedBlock: bigint;
  lastProcessedAt: Date;
}

export interface Session {
  id: string;
  userId: string;
  name: string;
  isDefault: boolean;
  activeTabId?: string | null;
  createdAt: Date;
  lastModified: Date;
  user?: User;
  tabs?: SessionTab[];
  items?: SessionItem[];
  connections?: SessionConnection[];
}

export interface SessionTab {
  id: string;
  sessionId: string;
  type: string;
  title: string;
  itemId?: string | null;
  scrollPosition?: number | null;
  additionalState: any;
  sortOrder: number;
  createdAt: Date;
}

export interface SessionItem {
  id: string;
  sessionId: string;
  type: string;
  title: string;
  subtitle: string;
  data: any;
  createdAt: Date;
  session?: Session;
  tabs?: SessionTab[];
  connectionsAsItemA?: SessionConnection[];
  connectionsAsItemB?: SessionConnection[];
}

export interface SessionConnection {
  id: string;
  sessionId: string;
  itemAId: string;
  itemBId: string;
  connectionType: string;
  notes?: string | null;
  createdAt: Date;
}

export interface IndexedTokenBalance {
  id: string;
  walletAddress: string;
  chainId: number;
  tokenAddress: string;
  balance: string;
  blockNumber: bigint;
  tokenSymbol?: string | null;
  tokenName?: string | null;
  tokenDecimals?: number | null;
  tokenType?: string | null;
  updatedAt: Date;
}

export interface IndexedNativeBalance {
  id: string;
  walletAddress: string;
  chainId: number;
  balance: string;
  blockNumber: bigint;
  updatedAt: Date;
}

export interface ReorgBuffer {
  id: string;
  walletAddress: string;
  chainId: number;
  tokenAddress: string;
  blockNumber: bigint;
  balanceBefore: string;
  balanceAfter: string;
  txHash: string;
  createdAt: Date;
}

export interface TokenDiscoveryQueue {
  id: string;
  walletAddress: string;
  chainId: number;
  status: string;
  attemptCount: number;
  lastAttemptAt?: Date | null;
  completedAt?: Date | null;
  errorMessage?: string | null;
  tokenCount?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Common arg types ─────────────────────────────────────────────────────────

export type SortOrder = 'asc' | 'desc';

export interface FindManyArgs<T = any> {
  where?: Partial<T> & Record<string, any>;
  select?: Partial<Record<keyof T, boolean>>;
  include?: Record<string, boolean | Record<string, any>>;
  orderBy?: Partial<Record<keyof T, SortOrder>> | Array<Partial<Record<keyof T, SortOrder>>>;
  take?: number;
  skip?: number;
  cursor?: Partial<T>;
  distinct?: (keyof T)[];
}

export interface FindUniqueArgs<T = any> {
  where: Partial<T> & Record<string, any>;
  select?: Partial<Record<keyof T, boolean>>;
  include?: Record<string, boolean | Record<string, any>>;
}

export interface CreateArgs<T = any> {
  data: Record<string, any>;
  select?: Partial<Record<keyof T, boolean>>;
  include?: Record<string, boolean | Record<string, any>>;
}

export interface UpdateArgs<T = any> {
  where: Partial<T> & Record<string, any>;
  data: Record<string, any>;
  select?: Partial<Record<keyof T, boolean>>;
  include?: Record<string, boolean | Record<string, any>>;
}

export interface UpsertArgs<T = any> {
  where: Partial<T> & Record<string, any>;
  create: Record<string, any>;
  update: Record<string, any>;
  select?: Partial<Record<keyof T, boolean>>;
  include?: Record<string, boolean | Record<string, any>>;
}

export interface DeleteArgs<T = any> {
  where: Partial<T> & Record<string, any>;
  select?: Partial<Record<keyof T, boolean>>;
}

export interface DeleteManyArgs<T = any> {
  where?: Partial<T> & Record<string, any>;
}

export interface CountArgs<T = any> {
  where?: Partial<T> & Record<string, any>;
  take?: number;
  skip?: number;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function deserialize(json: string): any {
  return JSON.parse(json);
}

/**
 * Module-level transaction handle. When non-zero, all queries use this handle
 * instead of the PrismaClient._handle. This works because:
 * 1. Everything in Perry is synchronous (no concurrent transactions)
 * 2. Perry can't dispatch method calls on `this` passed through callbacks
 */
var _txHandle: number = 0;

// ─── ModelClient ──────────────────────────────────────────────────────────────

class ModelClient<T> {
  owner: PrismaClient;
  model: string;

  constructor(owner: PrismaClient, model: string) {
    this.owner = owner;
    this.model = model;
  }

  private exec(operation: string, args: any): string {
    var argsVal = args ? args : {};
    var activeHandle = _txHandle !== 0 ? _txHandle : this.owner._handle;
    var payload = JSON.stringify({ handle: activeHandle, model: this.model, operation: operation, args: argsVal });
    var resultJson = prisma_execute(payload);
    // Check for error response
    if (typeof resultJson === "string" && resultJson.indexOf('"__error"') >= 0) {
      var errObj = JSON.parse(resultJson);
      throw new Error(errObj.__error);
    }
    return resultJson;
  }

  findMany(args?: FindManyArgs<T>): T[] {
    return JSON.parse(this.exec('findMany', args));
  }

  findFirst(args?: FindManyArgs<T>): T | null {
    return JSON.parse(this.exec('findFirst', args));
  }

  findUnique(args: FindUniqueArgs<T>): T | null {
    return JSON.parse(this.exec('findUnique', args));
  }

  findUniqueOrThrow(args: FindUniqueArgs<T>): T {
    var result = JSON.parse(this.exec('findUnique', args));
    var s = JSON.stringify(result);
    if (s === "null" || result === null || result === undefined) throw new Error("No " + this.model + " record found");
    return result;
  }

  findFirstOrThrow(args?: FindManyArgs<T>): T {
    var result = JSON.parse(this.exec('findFirst', args));
    var s = JSON.stringify(result);
    if (s === "null" || result === null || result === undefined) throw new Error("No " + this.model + " record found");
    return result;
  }

  create(args: CreateArgs<T>): T {
    return JSON.parse(this.exec('create', args));
  }

  createMany(args: { data: any[]; skipDuplicates?: boolean }): { count: number } {
    return JSON.parse(this.exec('createMany', args));
  }

  update(args: UpdateArgs<T>): T {
    return JSON.parse(this.exec('update', args));
  }

  updateMany(args: { where?: any; data: any }): { count: number } {
    return JSON.parse(this.exec('updateMany', args));
  }

  upsert(args: UpsertArgs<T>): T {
    return JSON.parse(this.exec('upsert', args));
  }

  delete(args: DeleteArgs<T>): T {
    return JSON.parse(this.exec('delete', args));
  }

  deleteMany(args?: DeleteManyArgs<T>): { count: number } {
    return JSON.parse(this.exec('deleteMany', args));
  }

  count(args?: CountArgs<T>): number {
    return JSON.parse(this.exec('count', args));
  }
}

// ─── PrismaClient ─────────────────────────────────────────────────────────────

export class PrismaClient {
  /** @internal — used by ModelClient to call prisma_execute */
  _handle: number = 0;

  private _url: string;

  constructor(options?: PrismaClientOptions) {
    // Resolve connection URL in priority order matching @prisma/client behaviour
    // Note: avoid chained ?? — Perry doesn't handle multi-level nullish coalescing correctly
    var url = '';
    if (options && options.datasources && options.datasources.db && options.datasources.db.url) {
      url = options.datasources.db.url;
    } else if (options && options.datasourceUrl) {
      url = options.datasourceUrl;
    } else if (process.env.DATABASE_URL) {
      url = process.env.DATABASE_URL;
    }
    this._url = url;
  }

  /** Connect to the database. Idempotent — safe to call multiple times. */
  $connect(): void {
    if (this._handle !== 0) return;
    var config = JSON.stringify({ url: this._url });
    var resultJson = prisma_connect(config);
    if (typeof resultJson === "string" && resultJson.indexOf('"__error"') >= 0) {
      var errObj = JSON.parse(resultJson);
      throw new Error(errObj.__error);
    }
    this._handle = parseFloat(resultJson);
  }

  $disconnect(): void {
    if (this._handle === 0) return;
    prisma_disconnect(this._handle.toString());
    this._handle = 0;
  }

  $transaction<T>(
    fn: (tx: PrismaClient) => T,
    _options?: { maxWait?: number; timeout?: number }
  ): T {
    this.$connect();
    var txResultJson = prisma_transaction_begin(this._handle.toString());
    if (typeof txResultJson === "string" && txResultJson.indexOf('"__error"') >= 0) {
      var errObj = JSON.parse(txResultJson);
      throw new Error(errObj.__error);
    }
    var txHandle = parseFloat(txResultJson);
    _txHandle = txHandle;

    try {
      var result = fn(this);
      _txHandle = 0;
      prisma_transaction_end(JSON.stringify({ handle: txHandle, commit: true }));
      return result;
    } catch (err) {
      _txHandle = 0;
      prisma_transaction_end(JSON.stringify({ handle: txHandle, commit: false }));
      throw err;
    }
  }

  $executeRaw(query: string): number {
    this.$connect();
    var activeHandle = _txHandle !== 0 ? _txHandle : this._handle;
    var payload = JSON.stringify({ handle: activeHandle, model: '__raw', operation: 'executeRaw', args: { sql: query, values: [] } });
    var resultJson = prisma_execute(payload);
    if (typeof resultJson === "string" && resultJson.indexOf('"__error"') >= 0) {
      var errObj = JSON.parse(resultJson);
      throw new Error(errObj.__error);
    }
    return JSON.parse(resultJson);
  }

  $queryRaw(query: string): any {
    this.$connect();
    var activeHandle = _txHandle !== 0 ? _txHandle : this._handle;
    var payload = JSON.stringify({ handle: activeHandle, model: '__raw', operation: 'queryRaw', args: { sql: query, values: [] } });
    var resultJson = prisma_execute(payload);
    if (typeof resultJson === "string" && resultJson.indexOf('"__error"') >= 0) {
      var errObj = JSON.parse(resultJson);
      throw new Error(errObj.__error);
    }
    return JSON.parse(resultJson);
  }

  // ─── Model accessors ──────────────────────────────────────────────────────

  get user() { return new ModelClient<User>(this, 'User'); }
  get watchedWallet() { return new ModelClient<WatchedWallet>(this, 'WatchedWallet'); }
  get deviceToken() { return new ModelClient<DeviceToken>(this, 'DeviceToken'); }
  get tokenPrice() { return new ModelClient<TokenPrice>(this, 'TokenPrice'); }
  get nativeCurrencyPrice() { return new ModelClient<NativeCurrencyPrice>(this, 'NativeCurrencyPrice'); }
  get cachedTransaction() { return new ModelClient<CachedTransaction>(this, 'CachedTransaction'); }
  get cachedBlock() { return new ModelClient<CachedBlock>(this, 'CachedBlock'); }
  get addressTransactionLink() { return new ModelClient<AddressTransactionLink>(this, 'AddressTransactionLink'); }
  get sentPush() { return new ModelClient<SentPush>(this, 'SentPush'); }
  get chainSyncState() { return new ModelClient<ChainSyncState>(this, 'ChainSyncState'); }
  get session() { return new ModelClient<Session>(this, 'Session'); }
  get sessionTab() { return new ModelClient<SessionTab>(this, 'SessionTab'); }
  get sessionItem() { return new ModelClient<SessionItem>(this, 'SessionItem'); }
  get sessionConnection() { return new ModelClient<SessionConnection>(this, 'SessionConnection'); }
  get indexedTokenBalance() { return new ModelClient<IndexedTokenBalance>(this, 'IndexedTokenBalance'); }
  get indexedNativeBalance() { return new ModelClient<IndexedNativeBalance>(this, 'IndexedNativeBalance'); }
  get reorgBuffer() { return new ModelClient<ReorgBuffer>(this, 'ReorgBuffer'); }
  get tokenDiscoveryQueue() { return new ModelClient<TokenDiscoveryQueue>(this, 'TokenDiscoveryQueue'); }
}

/** Factory function for creating PrismaClient instances from other modules. */
export function createPrismaClient(options?: PrismaClientOptions): PrismaClient {
  return new PrismaClient(options);
}
