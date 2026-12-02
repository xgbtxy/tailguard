import { loadConfig, redactCoinGeckoHeaders, redactSecretsInText } from "../config.js";
import {
  FIXTURE_POOLS,
  FIXTURE_TOKENS,
  getFixtureOhlcv,
  getFixtureTopHolders,
  getFixtureTrades,
} from "../fixtures/solana-longtail.js";
import {
  COINGECKO_ATTRIBUTION,
  type DataSourceOrigin,
  type NormalizedPool,
  type NormalizedTokenOverview,
  type OhlcvCandle,
  type PoolOhlcvResult,
  type PoolTradeRecord,
  type PoolTradesSummary,
  type PoolTransactionWindow,
  type TailGuardConfig,
  type TailGuardMode,
  type TokenHolderEntry,
  type TopHoldersResult,
} from "../types.js";

const COINGECKO_PRO_ONCHAIN_BASE = "https://pro-api.coingecko.com/api/v3/onchain";
const COINGECKO_PUBLIC_ONCHAIN_BASE = "https://api.coingecko.com/api/v3/onchain";
const GECKOTERMINAL_V2_BASE = "https://api.geckoterminal.com/api/v2";

export type FetchLike = typeof fetch;

export interface CoinGeckoClientOptions {
  readonly config?: Partial<TailGuardConfig>;
  readonly fetchImpl?: FetchLike;
}

export interface PoolsFetchResult {
  readonly pools: readonly NormalizedPool[];
  readonly dataSource: DataSourceOrigin;
  readonly endpoint: string;
  readonly fallbackReason?: string;
  readonly attribution: typeof COINGECKO_ATTRIBUTION;
}

/**
 * Strips CoinGecko/GeckoTerminal network prefix (`solana_<mint>`) before passing to Solana RPC.
 */
export function stripSolanaPrefix(rawId: string | undefined | null): string {
  if (!rawId) return "";
  return rawId.trim().replace(/^solana_/i, "");
}

/**
 * Safely parses JSON-string USD/FDV/reserve/percentage fields from CoinGecko Onchain v3 payloads.
 */
export function parseNumericString(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseIntSafe(value: unknown): number {
  const num = parseNumericString(value);
  return num === null ? 0 : Math.max(0, Math.round(num));
}

function parseTxnWindow(raw: Record<string, unknown> | undefined): PoolTransactionWindow {
  if (!raw || typeof raw !== "object") {
    return { buys: 0, sells: 0, buyers: 0, sellers: 0, uniqueTraders: null };
  }
  const uniqueRaw = parseNumericString(raw.unique_traders);
  return {
    buys: parseIntSafe(raw.buys),
    sells: parseIntSafe(raw.sells),
    buyers: parseIntSafe(raw.buyers),
    sellers: parseIntSafe(raw.sellers),
    uniqueTraders: uniqueRaw === null ? null : Math.max(0, Math.round(uniqueRaw)),
  };
}

interface JsonApiResource {
  id?: string;
  type?: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<string, { data?: { id?: string; type?: string } | Array<{ id?: string; type?: string }> }>;
}

interface JsonApiDocument {
  data?: JsonApiResource | JsonApiResource[];
  included?: JsonApiResource[];
}

export function parseCoinGeckoPoolsResponse(
  doc: JsonApiDocument,
  dataSource: DataSourceOrigin,
  endpoint: string,
  nowMs: number = Date.now()
): NormalizedPool[] {
  const includedMap = new Map<string, JsonApiResource>();
  for (const item of doc.included ?? []) {
    if (item.type && item.id) {
      includedMap.set(`${item.type}:${item.id}`, item);
    }
  }

  const rawPools = Array.isArray(doc.data) ? doc.data : doc.data ? [doc.data] : [];
  const pools: NormalizedPool[] = [];

  for (const item of rawPools) {
    const attrs = item.attributes ?? {};
    const rels = item.relationships ?? {};
    const baseRel = !Array.isArray(rels.base_token?.data) ? rels.base_token?.data : undefined;
    const quoteRel = !Array.isArray(rels.quote_token?.data) ? rels.quote_token?.data : undefined;
    const dexRel = !Array.isArray(rels.dex?.data) ? rels.dex?.data : undefined;

    const baseTokenResource = baseRel?.id ? includedMap.get(`token:${baseRel.id}`) : undefined;
    const quoteTokenResource = quoteRel?.id ? includedMap.get(`token:${quoteRel.id}`) : undefined;
    const dexResource = dexRel?.id ? includedMap.get(`dex:${dexRel.id}`) : undefined;

    const poolAddress = String(attrs.address ?? stripSolanaPrefix(item.id));
    const name = String(attrs.name ?? "UNKNOWN / SOL");
    const [fallbackBaseSym = "UNKNOWN", fallbackQuoteSym = "SOL"] = name.split("/").map((s) => s.trim());

    const baseAttrs = baseTokenResource?.attributes ?? {};
    const quoteAttrs = quoteTokenResource?.attributes ?? {};
    const dexAttrs = dexResource?.attributes ?? {};

    const baseTokenMint = String(baseAttrs.address ?? stripSolanaPrefix(baseRel?.id));
    const quoteTokenMint = String(quoteAttrs.address ?? stripSolanaPrefix(quoteRel?.id));
    const baseTokenSymbol = String(baseAttrs.symbol ?? fallbackBaseSym);
    const baseTokenName = String(baseAttrs.name ?? baseTokenSymbol);
    const quoteTokenSymbol = String(quoteAttrs.symbol ?? fallbackQuoteSym);
    const dex = String(dexAttrs.name ?? dexRel?.id ?? "solana-dex").toLowerCase();

    const poolCreatedAt = typeof attrs.pool_created_at === "string" ? attrs.pool_created_at : null;
    let poolAgeMinutes: number | null = null;
    if (poolCreatedAt) {
      const createdMs = Date.parse(poolCreatedAt);
      if (Number.isFinite(createdMs)) {
        poolAgeMinutes = Math.max(0, Math.round((nowMs - createdMs) / 60_000));
      }
    }

    const txnsMap = (attrs.transactions ?? {}) as Record<string, Record<string, unknown> | undefined>;
    const volMap = (attrs.volume_usd ?? {}) as Record<string, unknown>;
    const pctMap = (attrs.price_change_percentage ?? {}) as Record<string, unknown>;

    pools.push({
      poolAddress,
      name,
      dex,
      baseTokenMint,
      baseTokenSymbol,
      baseTokenName,
      quoteTokenMint,
      quoteTokenSymbol,
      baseTokenPriceUsd: parseNumericString(attrs.base_token_price_usd),
      quoteTokenPriceUsd: parseNumericString(attrs.quote_token_price_usd),
      reserveUsd: parseNumericString(attrs.reserve_in_usd),
      fdvUsd: parseNumericString(attrs.fdv_usd),
      marketCapUsd: parseNumericString(attrs.market_cap_usd),
      poolCreatedAt,
      poolAgeMinutes,
      volume24hUsd: parseNumericString(volMap.h24),
      volume1hUsd: parseNumericString(volMap.h1),
      priceChange1hPct: parseNumericString(pctMap.h1),
      priceChange24hPct: parseNumericString(pctMap.h24),
      txns24h: parseTxnWindow(txnsMap.h24),
      txns1h: parseTxnWindow(txnsMap.h1),
      coingeckoCoinId: typeof baseAttrs.coingecko_coin_id === "string" ? baseAttrs.coingecko_coin_id : null,
      gtScore: parseNumericString(baseAttrs.gt_score ?? attrs.gt_score),
      dataSource,
      endpoint,
    });
  }

  return pools;
}

export function parseCoinGeckoTokenResponse(
  doc: JsonApiDocument,
  mint: string,
  dataSource: DataSourceOrigin,
  endpoint: string
): NormalizedTokenOverview {
  const resource = Array.isArray(doc.data) ? doc.data[0] : doc.data;
  const attrs = resource?.attributes ?? {};
  const volMap = (attrs.volume_usd ?? {}) as Record<string, unknown>;
  const launchpad = (attrs.launchpad_details ?? null) as Record<string, unknown> | null;

  let topPoolAddress: string | null = null;
  let topPoolReserveUsd: number | null = null;

  const includedPools = (doc.included ?? []).filter((item) => item.type === "pool");
  if (includedPools.length > 0) {
    let bestPool = includedPools[0];
    let bestReserve = parseNumericString(bestPool.attributes?.reserve_in_usd) ?? -1;
    for (const candidate of includedPools) {
      const r = parseNumericString(candidate.attributes?.reserve_in_usd) ?? -1;
      if (r > bestReserve) {
        bestPool = candidate;
        bestReserve = r;
      }
    }
    topPoolAddress = String(bestPool.attributes?.address ?? stripSolanaPrefix(bestPool.id));
    topPoolReserveUsd = bestReserve >= 0 ? bestReserve : null;
  } else {
    const topPoolRel = resource?.relationships?.top_pools?.data;
    if (Array.isArray(topPoolRel) && topPoolRel[0]?.id) {
      topPoolAddress = stripSolanaPrefix(topPoolRel[0].id);
    }
  }

  return {
    mint: String(attrs.address ?? mint),
    name: String(attrs.name ?? "Unknown Token"),
    symbol: String(attrs.symbol ?? "UNKNOWN"),
    decimals: parseNumericString(attrs.decimals),
    imageUrl: typeof attrs.image_url === "string" ? attrs.image_url : null,
    coingeckoCoinId: typeof attrs.coingecko_coin_id === "string" ? attrs.coingecko_coin_id : null,
    totalSupply: typeof attrs.total_supply === "string" ? attrs.total_supply : null,
    normalizedTotalSupply: parseNumericString(attrs.normalized_total_supply),
    priceUsd: parseNumericString(attrs.price_usd),
    fdvUsd: parseNumericString(attrs.fdv_usd),
    marketCapUsd: parseNumericString(attrs.market_cap_usd),
    totalReserveUsd: parseNumericString(attrs.total_reserve_in_usd),
    volume24hUsd: parseNumericString(volMap.h24),
    gtScore: parseNumericString(attrs.gt_score),
    launchpadGraduated:
      launchpad && typeof launchpad.completed === "boolean" ? launchpad.completed : null,
    topPoolAddress,
    topPoolReserveUsd,
    dataSource,
    endpoint,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export function parseCoinGeckoOhlcvResponse(
  doc: JsonApiDocument,
  poolAddress: string,
  dataSource: DataSourceOrigin,
  endpoint: string
): PoolOhlcvResult {
  const resource = Array.isArray(doc.data) ? doc.data[0] : doc.data;
  const rawList = (resource?.attributes?.ohlcv_list ?? []) as unknown[];
  const candles: OhlcvCandle[] = [];

  for (const row of rawList) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const [ts, open, high, low, close, vol] = row.map((v) => parseNumericString(v));
    if (ts === null || open === null || high === null || low === null || close === null || vol === null) {
      continue;
    }
    candles.push({
      timestampSec: Math.round(ts),
      open,
      high,
      low,
      close,
      volumeUsd: vol,
    });
  }

  candles.sort((a, b) => a.timestampSec - b.timestampSec);

  let peakCloseUsd: number | null = null;
  let totalVolumeUsd = 0;
  for (const c of candles) {
    if (peakCloseUsd === null || c.high > peakCloseUsd) {
      peakCloseUsd = c.high;
    }
    totalVolumeUsd += c.volumeUsd;
  }

  const latestCloseUsd = candles.length > 0 ? candles[candles.length - 1].close : null;
  const drawdownPct =
    peakCloseUsd !== null && peakCloseUsd > 0 && latestCloseUsd !== null
      ? Number((((peakCloseUsd - latestCloseUsd) / peakCloseUsd) * 100).toFixed(2))
      : null;

  return {
    poolAddress,
    candles,
    peakCloseUsd,
    latestCloseUsd,
    drawdownPct,
    totalVolumeUsd: Number(totalVolumeUsd.toFixed(2)),
    dataSource,
    endpoint,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export function parseCoinGeckoTradesResponse(
  doc: JsonApiDocument,
  poolAddress: string,
  dataSource: DataSourceOrigin,
  endpoint: string
): PoolTradesSummary {
  const rawTrades = Array.isArray(doc.data) ? doc.data : [];
  const trades: PoolTradeRecord[] = [];
  const uniqueTraders = new Set<string>();
  let buyCount = 0;
  let sellCount = 0;
  let anomalousCount = 0;

  for (const item of rawTrades) {
    const attrs = item.attributes ?? {};
    const kind = attrs.kind === "sell" ? "sell" : "buy";
    const txFromAddress = String(attrs.tx_from_address ?? "");
    const isAnomalous = Boolean(attrs.is_anomalous);
    const volumeUsd = parseNumericString(attrs.volume_in_usd) ?? 0;

    if (kind === "buy") buyCount += 1;
    else sellCount += 1;
    if (isAnomalous) anomalousCount += 1;
    if (txFromAddress) uniqueTraders.add(txFromAddress);

    trades.push({
      txHash: String(attrs.tx_hash ?? item.id ?? ""),
      blockTimestamp: String(attrs.block_timestamp ?? ""),
      kind,
      txFromAddress,
      volumeUsd,
      priceToUsd: parseNumericString(attrs.price_to_in_usd),
      isAnomalous,
    });
  }

  const totalTrades = trades.length;
  return {
    poolAddress,
    totalTrades,
    buyCount,
    sellCount,
    uniqueTraders: uniqueTraders.size,
    anomalousCount,
    anomalousRatio: totalTrades > 0 ? Number((anomalousCount / totalTrades).toFixed(4)) : 0,
    sellRatio: totalTrades > 0 ? Number((sellCount / totalTrades).toFixed(4)) : 0,
    trades,
    dataSource,
    endpoint,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export function parseCoinGeckoTopHoldersResponse(
  doc: JsonApiDocument,
  mint: string,
  dataSource: DataSourceOrigin,
  endpoint: string
): TopHoldersResult {
  const resource = Array.isArray(doc.data) ? doc.data[0] : doc.data;
  const rawHolders =
    (resource?.attributes?.holders as Array<Record<string, unknown>> | undefined) ??
    (Array.isArray(doc.data) ? doc.data.map((d) => d.attributes ?? {}) : []);

  const holders: TokenHolderEntry[] = [];
  for (const row of rawHolders.slice(0, 20)) {
    const address = String(row.address ?? "");
    const pct = parseNumericString(row.percentage ?? row.percentage_held) ?? 0;
    const label = typeof row.label === "string" && row.label.trim().length > 0 ? row.label.trim() : null;
    const lowerLabel = (label ?? "").toLowerCase();
    const isLiquidityPool =
      Boolean(row.is_liquidity_pool) ||
      lowerLabel.includes("raydium") ||
      lowerLabel.includes("orca") ||
      lowerLabel.includes("meteora") ||
      lowerLabel.includes("pumpswap") ||
      lowerLabel.includes("pool") ||
      lowerLabel.includes("liquidity");

    if (address) {
      holders.push({ address, percentage: pct, label, isLiquidityPool });
    }
  }

  const nonLpTop10 = holders
    .filter((h) => !h.isLiquidityPool)
    .slice(0, 10)
    .reduce((acc, item) => acc + item.percentage, 0);

  return {
    mint,
    status: "VERIFIED",
    top10NonLpPct: Number(nonLpTop10.toFixed(2)),
    holders,
    note: `Top-10 non-LP concentration verified from CoinGecko Pro (${nonLpTop10.toFixed(2)}%).`,
    dataSource,
    endpoint,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

interface HttpAttempt {
  readonly baseUrl: string;
  readonly origin: DataSourceOrigin;
  readonly headers: Record<string, string>;
}

export class CoinGeckoOnchainClient {
  private readonly config: TailGuardConfig;
  private readonly fetchImpl: FetchLike;

  constructor(options: CoinGeckoClientOptions = {}) {
    const envCfg = loadConfig();
    this.config = { ...envCfg, ...options.config };
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  getConfig(): TailGuardConfig {
    return this.config;
  }

  /**
   * Builds the ordered 3-tier request routing plan:
   * 1. CoinGecko Analyst/Pro (`pro-api.coingecko.com/api/v3/onchain`) when key + pro tier
   * 2. CoinGecko Demo/Public (`api.coingecko.com/api/v3/onchain`) -> GeckoTerminal v2 fallback
   */
  buildRoutingPlan(proOnly = false): HttpAttempt[] {
    const attempts: HttpAttempt[] = [];
    const baseHeaders: Record<string, string> = {
      accept: "application/json",
      "user-agent": "TailGuard/0.1.0 (Solana Long-Tail Guard)",
    };

    if (this.config.apiKey && this.config.tier === "pro") {
      attempts.push({
        baseUrl: COINGECKO_PRO_ONCHAIN_BASE,
        origin: "coingecko-pro",
        headers: {
          ...baseHeaders,
          "x-cg-pro-api-key": this.config.apiKey,
        },
      });
    }

    if (!proOnly) {
      if (this.config.apiKey && this.config.tier === "demo") {
        attempts.push({
          baseUrl: COINGECKO_PUBLIC_ONCHAIN_BASE,
          origin: "coingecko-demo",
          headers: {
            ...baseHeaders,
            "x-cg-demo-api-key": this.config.apiKey,
          },
        });
      } else {
        attempts.push({
          baseUrl: COINGECKO_PUBLIC_ONCHAIN_BASE,
          origin: "coingecko-public",
          headers: baseHeaders,
        });
      }

      attempts.push({
        baseUrl: GECKOTERMINAL_V2_BASE,
        origin: "geckoterminal-v2",
        headers: baseHeaders,
      });
    }

    return attempts;
  }

  private async requestJson(
    endpointPath: string,
    options: { proOnly?: boolean } = {}
  ): Promise<{ doc: JsonApiDocument; origin: DataSourceOrigin; endpoint: string; status: number }> {
    const plan = this.buildRoutingPlan(options.proOnly ?? false);
    if (plan.length === 0) {
      const err = new Error("PRO_KEY_REQUIRED_FOR_ENDPOINT");
      (err as Error & { statusCode?: number }).statusCode = 401;
      throw err;
    }

    let lastError: Error | null = null;
    for (const attempt of plan) {
      const url = `${attempt.baseUrl}${endpointPath}`;
      try {
        const res = await this.fetchImpl(url, {
          method: "GET",
          headers: attempt.headers,
          signal: AbortSignal.timeout(this.config.requestTimeoutMs),
        });

        if (res.ok) {
          const doc = (await res.json()) as JsonApiDocument;
          return { doc, origin: attempt.origin, endpoint: endpointPath, status: res.status };
        }

        const safeHeaders = JSON.stringify(redactCoinGeckoHeaders(attempt.headers));
        let rawBody = "";
        try {
          rawBody = await res.text();
        } catch {
          rawBody = "";
        }
        const safeMsg = redactSecretsInText(
          `HTTP ${res.status} from ${attempt.origin} ${endpointPath} (headers=${safeHeaders}): ${rawBody.slice(0, 180)}`,
          [this.config.apiKey]
        );
        const httpErr = new Error(safeMsg);
        (httpErr as Error & { statusCode?: number }).statusCode = res.status;
        lastError = httpErr;

        // Pro-only endpoint unauthorized -> stop trying immediately
        if (options.proOnly && (res.status === 401 || res.status === 403)) {
          throw httpErr;
        }
      } catch (caught) {
        const rawMessage = caught instanceof Error ? caught.message : String(caught);
        const sanitized = redactSecretsInText(rawMessage, [this.config.apiKey]);
        const wrapped = new Error(sanitized);
        if (caught instanceof Error && "statusCode" in caught) {
          (wrapped as Error & { statusCode?: number }).statusCode = (
            caught as Error & { statusCode?: number }
          ).statusCode;
        }
        lastError = wrapped;
        if (options.proOnly && (wrapped as Error & { statusCode?: number }).statusCode === 401) {
          throw wrapped;
        }
      }
    }

    throw lastError ?? new Error(`All CoinGecko upstream tiers failed for ${endpointPath}`);
  }

  async getTrendingPools(limit = 10, modeOverride?: TailGuardMode): Promise<PoolsFetchResult> {
    const mode = modeOverride ?? this.config.mode;
    const endpoint = "/networks/solana/trending_pools?include=base_token,quote_token,dex&page=1";
    if (mode === "fixture") {
      return {
        pools: FIXTURE_POOLS.slice(0, limit),
        dataSource: "fixture",
        endpoint: `/onchain${endpoint}`,
        attribution: COINGECKO_ATTRIBUTION,
      };
    }

    try {
      const { doc, origin } = await this.requestJson(endpoint);
      const parsed = parseCoinGeckoPoolsResponse(doc, origin, `/onchain${endpoint}`).slice(0, limit);
      return {
        pools: parsed,
        dataSource: origin,
        endpoint: `/onchain${endpoint}`,
        attribution: COINGECKO_ATTRIBUTION,
      };
    } catch (err) {
      const reason = redactSecretsInText(err instanceof Error ? err.message : String(err), [this.config.apiKey]);
      return {
        pools: FIXTURE_POOLS.slice(0, limit),
        dataSource: "fixture",
        endpoint: `/onchain${endpoint}`,
        fallbackReason: `Upstream unavailable (${reason}); degraded to deterministic offline fixture.`,
        attribution: COINGECKO_ATTRIBUTION,
      };
    }
  }

  async getNewPools(limit = 10, modeOverride?: TailGuardMode): Promise<PoolsFetchResult> {
    const mode = modeOverride ?? this.config.mode;
    const endpoint = "/networks/solana/new_pools?include=base_token,quote_token,dex&page=1";
    if (mode === "fixture") {
      const newFixturePools = FIXTURE_POOLS.filter((p) => p.endpoint.includes("new_pools"));
      return {
        pools: (newFixturePools.length > 0 ? newFixturePools : FIXTURE_POOLS).slice(0, limit),
        dataSource: "fixture",
        endpoint: `/onchain${endpoint}`,
        attribution: COINGECKO_ATTRIBUTION,
      };
    }

    try {
      const { doc, origin } = await this.requestJson(endpoint);
      const parsed = parseCoinGeckoPoolsResponse(doc, origin, `/onchain${endpoint}`).slice(0, limit);
      return {
        pools: parsed,
        dataSource: origin,
        endpoint: `/onchain${endpoint}`,
        attribution: COINGECKO_ATTRIBUTION,
      };
    } catch (err) {
      const reason = redactSecretsInText(err instanceof Error ? err.message : String(err), [this.config.apiKey]);
      return {
        pools: FIXTURE_POOLS.slice(0, limit),
        dataSource: "fixture",
        endpoint: `/onchain${endpoint}`,
        fallbackReason: `Upstream unavailable (${reason}); degraded to deterministic offline fixture.`,
        attribution: COINGECKO_ATTRIBUTION,
      };
    }
  }

  async getTokenOverview(mint: string, modeOverride?: TailGuardMode): Promise<NormalizedTokenOverview> {
    const mode = modeOverride ?? this.config.mode;
    const cleanMint = stripSolanaPrefix(mint);
    const endpoint = `/networks/solana/tokens/${encodeURIComponent(cleanMint)}?include=top_pools`;

    if (mode === "fixture") {
      const fixture = FIXTURE_TOKENS[cleanMint];
      if (fixture) return fixture;
      return {
        mint: cleanMint,
        name: "Unindexed Solana Token",
        symbol: "UNKNOWN",
        decimals: null,
        imageUrl: null,
        coingeckoCoinId: null,
        totalSupply: null,
        normalizedTotalSupply: null,
        priceUsd: null,
        fdvUsd: null,
        marketCapUsd: null,
        totalReserveUsd: null,
        volume24hUsd: null,
        gtScore: null,
        launchpadGraduated: null,
        topPoolAddress: null,
        topPoolReserveUsd: null,
        dataSource: "fixture",
        endpoint: `/onchain${endpoint}`,
        attribution: COINGECKO_ATTRIBUTION,
      };
    }

    try {
      const { doc, origin } = await this.requestJson(endpoint);
      return parseCoinGeckoTokenResponse(doc, cleanMint, origin, `/onchain${endpoint}`);
    } catch {
      const fallback = FIXTURE_TOKENS[cleanMint];
      if (fallback) return fallback;
      return {
        mint: cleanMint,
        name: "Unindexed Solana Token",
        symbol: "UNKNOWN",
        decimals: null,
        imageUrl: null,
        coingeckoCoinId: null,
        totalSupply: null,
        normalizedTotalSupply: null,
        priceUsd: null,
        fdvUsd: null,
        marketCapUsd: null,
        totalReserveUsd: null,
        volume24hUsd: null,
        gtScore: null,
        launchpadGraduated: null,
        topPoolAddress: null,
        topPoolReserveUsd: null,
        dataSource: "fixture",
        endpoint: `/onchain${endpoint}`,
        attribution: COINGECKO_ATTRIBUTION,
      };
    }
  }

  async getPoolOhlcv(
    poolAddress: string,
    options: { aggregate?: number; limit?: number; modeOverride?: TailGuardMode } = {}
  ): Promise<PoolOhlcvResult> {
    const mode = options.modeOverride ?? this.config.mode;
    const aggregate = options.aggregate ?? 5;
    const limit = options.limit ?? 24;
    const endpoint = `/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/minute?aggregate=${aggregate}&limit=${limit}`;

    if (mode === "fixture") {
      return getFixtureOhlcv(poolAddress);
    }

    try {
      const { doc, origin } = await this.requestJson(endpoint);
      return parseCoinGeckoOhlcvResponse(doc, poolAddress, origin, `/onchain${endpoint}`);
    } catch {
      return getFixtureOhlcv(poolAddress);
    }
  }

  async getPoolTrades(
    poolAddress: string,
    modeOverride?: TailGuardMode
  ): Promise<PoolTradesSummary> {
    const mode = modeOverride ?? this.config.mode;
    const endpoint = `/networks/solana/pools/${encodeURIComponent(poolAddress)}/trades?trade_volume_in_usd_greater_than=0`;

    if (mode === "fixture") {
      return getFixtureTrades(poolAddress);
    }

    try {
      const { doc, origin } = await this.requestJson(endpoint);
      return parseCoinGeckoTradesResponse(doc, poolAddress, origin, `/onchain${endpoint}`);
    } catch {
      return getFixtureTrades(poolAddress);
    }
  }

  /**
   * Fetches CoinGecko Pro `/top_holders` concentration.
   * Fail-closed: when running keyless or on Demo tier (or HTTP 401/403), explicitly marks
   * `status: "UNAVAILABLE_ON_DEMO"` rather than silently approving concentration risk.
   */
  async getTokenTopHolders(mint: string, modeOverride?: TailGuardMode): Promise<TopHoldersResult> {
    const mode = modeOverride ?? this.config.mode;
    const cleanMint = stripSolanaPrefix(mint);
    const endpoint = `/networks/solana/tokens/${encodeURIComponent(cleanMint)}/top_holders`;

    if (mode === "fixture") {
      return getFixtureTopHolders(cleanMint);
    }

    if (!this.config.apiKey || this.config.tier !== "pro") {
      return {
        mint: cleanMint,
        status: "UNAVAILABLE_ON_DEMO",
        top10NonLpPct: null,
        holders: [],
        note: "CoinGecko /top_holders requires Analyst/Pro tier (COINGECKO_API_KEY + COINGECKO_API_TIER=pro); degraded fail-closed as UNAVAILABLE_ON_DEMO.",
        dataSource: this.config.apiKey ? "coingecko-demo" : "coingecko-public",
        endpoint: `/onchain${endpoint}`,
        attribution: COINGECKO_ATTRIBUTION,
      };
    }

    try {
      const { doc, origin } = await this.requestJson(endpoint, { proOnly: true });
      return parseCoinGeckoTopHoldersResponse(doc, cleanMint, origin, `/onchain${endpoint}`);
    } catch (err) {
      const statusCode = (err as Error & { statusCode?: number })?.statusCode;
      const isAuth = statusCode === 401 || statusCode === 403;
      const safeErr = redactSecretsInText(err instanceof Error ? err.message : String(err), [this.config.apiKey]);
      return {
        mint: cleanMint,
        status: isAuth ? "UNAVAILABLE_ON_DEMO" : "ERROR",
        top10NonLpPct: null,
        holders: [],
        note: isAuth
          ? "CoinGecko Pro /top_holders returned 401/403; degraded fail-closed as UNAVAILABLE_ON_DEMO."
          : `Holder concentration lookup failed (${safeErr}).`,
        dataSource: "coingecko-pro",
        endpoint: `/onchain${endpoint}`,
        attribution: COINGECKO_ATTRIBUTION,
      };
    }
  }
}
