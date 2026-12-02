export const TAILGUARD_VERSION = "0.1.0";

/**
 * Mandatory CoinGecko data attribution required across UI, CLI, HTTP API, and MCP outputs.
 */
export const COINGECKO_ATTRIBUTION = "On-chain data provided by CoinGecko" as const;

export type TailGuardPolicyAction = "ALLOW" | "WARN" | "BLOCK";
export type CoinGeckoTier = "pro" | "demo";
export type TailGuardMode = "fixture" | "live";
export type RuleSeverity = "CRITICAL" | "HIGH" | "MEDIUM" | "INFO";
export type DataSourceOrigin =
  | "coingecko-pro"
  | "coingecko-demo"
  | "coingecko-public"
  | "geckoterminal-v2"
  | "fixture";

export type HolderCheckStatus = "VERIFIED" | "UNAVAILABLE_ON_DEMO" | "FIXTURE" | "ERROR";

export interface TailGuardConfig {
  readonly mode: TailGuardMode;
  readonly tier: CoinGeckoTier;
  readonly apiKey: string | null;
  readonly solanaRpcUrl: string;
  readonly port: number;
  readonly requestTimeoutMs: number;
}

export interface TailGuardBootstrapStatus {
  readonly name: "TailGuard";
  readonly version: string;
  readonly mode: TailGuardMode;
  readonly tier: CoinGeckoTier;
  readonly attribution: typeof COINGECKO_ATTRIBUTION;
}

export interface PoolTransactionWindow {
  readonly buys: number;
  readonly sells: number;
  readonly buyers: number;
  readonly sellers: number;
  readonly uniqueTraders: number | null;
}

export interface NormalizedPool {
  readonly poolAddress: string;
  readonly name: string;
  readonly dex: string;
  readonly baseTokenMint: string;
  readonly baseTokenSymbol: string;
  readonly baseTokenName: string;
  readonly quoteTokenMint: string;
  readonly quoteTokenSymbol: string;
  readonly baseTokenPriceUsd: number | null;
  readonly quoteTokenPriceUsd: number | null;
  readonly reserveUsd: number | null;
  readonly fdvUsd: number | null;
  readonly marketCapUsd: number | null;
  readonly poolCreatedAt: string | null;
  readonly poolAgeMinutes: number | null;
  readonly volume24hUsd: number | null;
  readonly volume1hUsd: number | null;
  readonly priceChange1hPct: number | null;
  readonly priceChange24hPct: number | null;
  readonly txns24h: PoolTransactionWindow;
  readonly txns1h: PoolTransactionWindow;
  readonly coingeckoCoinId: string | null;
  readonly gtScore: number | null;
  readonly dataSource: DataSourceOrigin;
  readonly endpoint: string;
}

export interface NormalizedTokenOverview {
  readonly mint: string;
  readonly name: string;
  readonly symbol: string;
  readonly decimals: number | null;
  readonly imageUrl: string | null;
  readonly coingeckoCoinId: string | null;
  readonly totalSupply: string | null;
  readonly normalizedTotalSupply: number | null;
  readonly priceUsd: number | null;
  readonly fdvUsd: number | null;
  readonly marketCapUsd: number | null;
  readonly totalReserveUsd: number | null;
  readonly volume24hUsd: number | null;
  readonly gtScore: number | null;
  readonly launchpadGraduated: boolean | null;
  readonly topPoolAddress: string | null;
  readonly topPoolReserveUsd: number | null;
  readonly dataSource: DataSourceOrigin;
  readonly endpoint: string;
  readonly attribution: typeof COINGECKO_ATTRIBUTION;
}

export interface OhlcvCandle {
  readonly timestampSec: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volumeUsd: number;
}

export interface PoolOhlcvResult {
  readonly poolAddress: string;
  readonly candles: readonly OhlcvCandle[];
  readonly peakCloseUsd: number | null;
  readonly latestCloseUsd: number | null;
  readonly drawdownPct: number | null;
  readonly totalVolumeUsd: number;
  readonly dataSource: DataSourceOrigin;
  readonly endpoint: string;
  readonly attribution: typeof COINGECKO_ATTRIBUTION;
}

export interface PoolTradeRecord {
  readonly txHash: string;
  readonly blockTimestamp: string;
  readonly kind: "buy" | "sell";
  readonly txFromAddress: string;
  readonly volumeUsd: number;
  readonly priceToUsd: number | null;
  readonly isAnomalous: boolean;
}

export interface PoolTradesSummary {
  readonly poolAddress: string;
  readonly totalTrades: number;
  readonly buyCount: number;
  readonly sellCount: number;
  readonly uniqueTraders: number;
  readonly anomalousCount: number;
  readonly anomalousRatio: number;
  readonly sellRatio: number;
  readonly trades: readonly PoolTradeRecord[];
  readonly dataSource: DataSourceOrigin;
  readonly endpoint: string;
  readonly attribution: typeof COINGECKO_ATTRIBUTION;
}

export interface TokenHolderEntry {
  readonly address: string;
  readonly percentage: number;
  readonly label: string | null;
  readonly isLiquidityPool: boolean;
}

export interface TopHoldersResult {
  readonly mint: string;
  readonly status: HolderCheckStatus;
  readonly top10NonLpPct: number | null;
  readonly holders: readonly TokenHolderEntry[];
  readonly note: string;
  readonly dataSource: DataSourceOrigin;
  readonly endpoint: string;
  readonly attribution: typeof COINGECKO_ATTRIBUTION;
}

export interface TransferFeeSummary {
  readonly transferFeeBasisPoints: number;
  readonly maximumFee: string;
  readonly transferFeeConfigAuthority: string | null;
  readonly withdrawWithheldAuthority: string | null;
}

export interface TokenMetadataSummary {
  readonly name: string | null;
  readonly symbol: string | null;
  readonly uri: string | null;
  readonly updateAuthority: string | null;
}

export interface SolanaMintInspection {
  readonly mint: string;
  readonly exists: boolean;
  readonly program: "spl-token" | "spl-token-2022" | "unknown";
  readonly ownerProgramId: string | null;
  readonly decimals: number | null;
  readonly rawSupply: string | null;
  readonly normalizedSupply: number | null;
  readonly isInitialized: boolean;
  readonly mintAuthority: string | null;
  readonly freezeAuthority: string | null;
  readonly extensions: readonly string[];
  readonly permanentDelegate: string | null;
  readonly transferFeeConfig: TransferFeeSummary | null;
  readonly transferHookProgramId: string | null;
  readonly transferHookAuthority: string | null;
  readonly mintCloseAuthority: string | null;
  readonly confidentialTransferMint: boolean;
  readonly metadataPointerAddress: string | null;
  readonly tokenMetadata: TokenMetadataSummary | null;
  readonly riskFlags: readonly string[];
  readonly source: "solana-rpc-live" | "fixture" | "rpc-error";
  readonly rpcEndpoint: string;
  readonly error?: string;
}

export interface RuleFinding {
  readonly ruleId: string;
  readonly severity: RuleSeverity;
  readonly title: string;
  readonly detail: string;
  readonly metric: string;
  readonly source: string;
}

export interface RiskAssessment {
  readonly mint: string;
  readonly symbol: string;
  readonly poolAddress: string | null;
  readonly riskScore: number;
  readonly verdict: TailGuardPolicyAction;
  readonly holderCheck: HolderCheckStatus;
  readonly triggeredRules: readonly RuleFinding[];
  readonly provenance: readonly string[];
  readonly attribution: typeof COINGECKO_ATTRIBUTION;
}

export interface SwapGuardRequest {
  readonly inputMint: string;
  readonly outputMint: string;
  readonly inputAmount: number;
  readonly quotedOutAmount: number;
  readonly expectedOutputSymbol?: string;
  readonly maxSlippageBps?: number;
  readonly poolAddress?: string;
  readonly mode?: TailGuardMode;
}

export interface SwapGuardVerdict {
  readonly verdict: TailGuardPolicyAction;
  readonly allowExecution: boolean;
  readonly riskScore: number;
  readonly inputMint: string;
  readonly outputMint: string;
  readonly outputSymbol: string;
  readonly inputAmount: number;
  readonly inputAmountUsd: number | null;
  readonly quotedOutAmount: number;
  readonly expectedOutAmount: number | null;
  readonly referencePriceUsd: number | null;
  readonly impliedExecutionPriceUsd: number | null;
  readonly divergenceBps: number | null;
  readonly maxSlippageBps: number;
  readonly poolReserveUsd: number | null;
  readonly holderCheck: HolderCheckStatus;
  readonly triggeredRules: readonly RuleFinding[];
  readonly solanaInspection: SolanaMintInspection;
  readonly provenance: readonly string[];
  readonly summary: string;
  readonly attribution: typeof COINGECKO_ATTRIBUTION;
}

export interface ScannedPoolReport {
  readonly pool: NormalizedPool;
  readonly solanaInspection: SolanaMintInspection | null;
  readonly risk: RiskAssessment;
}

export interface PoolScanResponse {
  readonly mode: TailGuardMode;
  readonly tier: CoinGeckoTier;
  readonly source: "trending" | "new" | "both";
  readonly dataSource: DataSourceOrigin;
  readonly scannedAt: string;
  readonly poolCount: number;
  readonly summary: {
    readonly allow: number;
    readonly warn: number;
    readonly block: number;
    readonly token2022Count: number;
  };
  readonly pools: readonly ScannedPoolReport[];
  readonly fallbackReason?: string;
  readonly attribution: typeof COINGECKO_ATTRIBUTION;
}

export interface TokenAuditResponse {
  readonly mode: TailGuardMode;
  readonly auditedAt: string;
  readonly token: NormalizedTokenOverview;
  readonly pool: NormalizedPool | null;
  readonly solanaInspection: SolanaMintInspection;
  readonly tradesSummary: PoolTradesSummary | null;
  readonly ohlcv: PoolOhlcvResult | null;
  readonly topHolders: TopHoldersResult;
  readonly risk: RiskAssessment;
  readonly attribution: typeof COINGECKO_ATTRIBUTION;
}

export interface DrillVectorResult {
  readonly id: string;
  readonly name: string;
  readonly attackType: string;
  readonly expectedVerdict: TailGuardPolicyAction;
  readonly actualVerdict: TailGuardPolicyAction;
  readonly expectedRuleId: string;
  readonly matchedRuleIds: readonly string[];
  readonly riskScore: number;
  readonly divergenceBps: number | null;
  readonly passed: boolean;
  readonly evidence: string;
}

export interface RugDrillReport {
  readonly ranAt: string;
  readonly totalVectors: number;
  readonly blockedCount: number;
  readonly score: number;
  readonly controlPassed: boolean;
  readonly controlVerdict: TailGuardPolicyAction;
  readonly vectors: readonly DrillVectorResult[];
  readonly attribution: typeof COINGECKO_ATTRIBUTION;
}
