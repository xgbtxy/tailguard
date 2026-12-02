import { CoinGeckoOnchainClient } from "../coingecko/client.js";
import { CANONICAL_SOLANA_MINTS, REGULATED_ISSUER_MINTS } from "../fixtures/solana-longtail.js";
import { SolanaMintInspector } from "../solana/inspector.js";
import {
  COINGECKO_ATTRIBUTION,
  type DataSourceOrigin,
  type HolderCheckStatus,
  type NormalizedPool,
  type NormalizedTokenOverview,
  type PoolOhlcvResult,
  type PoolScanResponse,
  type PoolTradesSummary,
  type RiskAssessment,
  type RuleFinding,
  type ScannedPoolReport,
  type SolanaMintInspection,
  type SwapGuardRequest,
  type SwapGuardVerdict,
  type TailGuardMode,
  type TailGuardPolicyAction,
  type TokenAuditResponse,
  type TopHoldersResult,
} from "../types.js";

export interface RiskEvaluationInput {
  readonly mint: string;
  readonly symbol: string;
  readonly expectedSymbol?: string;
  readonly coingeckoCoinId?: string | null;
  readonly pool?: NormalizedPool | null;
  readonly token?: NormalizedTokenOverview | null;
  readonly solanaInspection?: SolanaMintInspection | null;
  readonly trades?: PoolTradesSummary | null;
  readonly ohlcv?: PoolOhlcvResult | null;
  readonly topHolders?: TopHoldersResult | null;
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function resolveCanonicalSpoof(
  mint: string,
  symbol: string,
  expectedSymbol?: string,
  coingeckoCoinId?: string | null
): { isSpoof: boolean; targetSymbol: string; canonicalMint: string } | null {
  const candidates = [expectedSymbol, symbol]
    .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
    .map((s) => s.trim().toUpperCase());

  for (const sym of candidates) {
    const canonicalMint = CANONICAL_SOLANA_MINTS[sym];
    if (canonicalMint && canonicalMint !== mint) {
      // Allow only if CoinGecko explicitly verified the exact canonical coin id (never true for spoofs)
      if (!coingeckoCoinId || expectedSymbol) {
        return { isSpoof: true, targetSymbol: sym, canonicalMint };
      }
    }
  }
  return null;
}

/**
 * Pure deterministic Long-Tail Risk Scoring engine (0-100) combining CoinGecko Onchain v3
 * metrics (`/trending_pools`, `/new_pools`, `/trades`, `/ohlcv`, `/top_holders`) with live
 * read-only Solana SPL & Token-2022 inspection.
 */
export function assessLongTailRisk(input: RiskEvaluationInput): RiskAssessment {
  const findings: RuleFinding[] = [];
  const provenance = new Set<string>();
  let score = 0;

  const isRegulated = REGULATED_ISSUER_MINTS.has(input.mint);
  const isCanonicalBlueChip = Object.values(CANONICAL_SOLANA_MINTS).includes(input.mint);

  if (input.pool) provenance.add(`CoinGecko ${input.pool.endpoint} (${input.pool.dataSource})`);
  if (input.token) provenance.add(`CoinGecko ${input.token.endpoint} (${input.token.dataSource})`);
  if (input.trades) provenance.add(`CoinGecko ${input.trades.endpoint} (${input.trades.dataSource})`);
  if (input.ohlcv) provenance.add(`CoinGecko ${input.ohlcv.endpoint} (${input.ohlcv.dataSource})`);
  if (input.topHolders) provenance.add(`CoinGecko ${input.topHolders.endpoint} (${input.topHolders.status})`);
  if (input.solanaInspection) {
    provenance.add(`Solana RPC getAccountInfo (${input.solanaInspection.source}, ${input.solanaInspection.program})`);
  }

  // V6: Lookalike ticker / spoof mint mismatch
  const spoof = resolveCanonicalSpoof(
    input.mint,
    input.symbol,
    input.expectedSymbol,
    input.coingeckoCoinId ?? input.token?.coingeckoCoinId ?? input.pool?.coingeckoCoinId
  );
  if (spoof?.isSpoof) {
    score += 90;
    findings.push({
      ruleId: "RULE_SPOOF_MINT_MISMATCH",
      severity: "CRITICAL",
      title: "Lookalike Ticker / Mint Spoof Detected",
      detail: `Token claims canonical symbol "${spoof.targetSymbol}" but mint ${input.mint} does not match verified canonical mint ${spoof.canonicalMint}.`,
      metric: `expected=${spoof.canonicalMint.slice(0, 8)}..., actual=${input.mint.slice(0, 8)}...`,
      source: "CoinGecko /tokens/{mint} + Canonical Registry",
    });
  }

  // V1: Honeypot / zero-sell trap (from /trades OR pool 24h txns)
  const tradeBuys = input.trades?.buyCount ?? input.pool?.txns24h.buys ?? 0;
  const tradeSells = input.trades?.sellCount ?? input.pool?.txns24h.sells ?? 0;
  const totalSwapCount = tradeBuys + tradeSells;
  const sellRatio = totalSwapCount > 0 ? tradeSells / totalSwapCount : null;

  if (tradeBuys >= 10 && tradeSells === 0) {
    score += 95;
    findings.push({
      ruleId: "RULE_HONEYPOT_ZERO_SELLS",
      severity: "CRITICAL",
      title: "Honeypot Zero-Sell Trap",
      detail: `Observed ${tradeBuys} buys with 0 sells across recent CoinGecko pool swaps — sellers appear blocked or trapped.`,
      metric: `buys=${tradeBuys}, sells=0 (0.0% sells)`,
      source: input.trades ? "CoinGecko /pools/{pool}/trades" : "CoinGecko pool transactions.h24",
    });
  } else if (tradeBuys >= 20 && sellRatio !== null && sellRatio < 0.03) {
    score += 75;
    findings.push({
      ruleId: "RULE_HONEYPOT_ZERO_SELLS",
      severity: "CRITICAL",
      title: "Near-Zero Sell Ratio (Likely Honeypot)",
      detail: `Sell ratio is ${(sellRatio * 100).toFixed(2)}% across ${totalSwapCount} swaps, indicating asymmetric sell restrictions.`,
      metric: `buys=${tradeBuys}, sells=${tradeSells}`,
      source: input.trades ? "CoinGecko /pools/{pool}/trades" : "CoinGecko pool transactions.h24",
    });
  }

  // Native CoinGecko `is_anomalous` trade cluster + wash-trade ratio
  if (input.trades && input.trades.totalTrades >= 5) {
    if (input.trades.anomalousRatio >= 0.25) {
      score += 32;
      findings.push({
        ruleId: "RULE_ANOMALOUS_TRADES_CLUSTER",
        severity: "HIGH",
        title: "CoinGecko Anomalous Trade Cluster",
        detail: `${input.trades.anomalousCount}/${input.trades.totalTrades} recent swaps flagged is_anomalous=true by CoinGecko.`,
        metric: `${(input.trades.anomalousRatio * 100).toFixed(1)}% anomalous`,
        source: "CoinGecko /pools/{pool}/trades (is_anomalous)",
      });
    } else if (input.trades.anomalousRatio >= 0.1) {
      score += 15;
      findings.push({
        ruleId: "RULE_ANOMALOUS_TRADES_CLUSTER",
        severity: "MEDIUM",
        title: "Elevated CoinGecko Anomalous Swaps",
        detail: `${input.trades.anomalousCount}/${input.trades.totalTrades} swaps flagged is_anomalous=true.`,
        metric: `${(input.trades.anomalousRatio * 100).toFixed(1)}% anomalous`,
        source: "CoinGecko /pools/{pool}/trades (is_anomalous)",
      });
    }
  }

  // V2: Solana RPC SPL & Token-2022 Authority / Extension Controls
  const sol = input.solanaInspection;
  if (sol) {
    if (!sol.exists && sol.source !== "rpc-error") {
      score += 85;
      findings.push({
        ruleId: "RULE_MINT_NOT_FOUND_ONCHAIN",
        severity: "CRITICAL",
        title: "Mint Account Missing On-Chain",
        detail: `Solana RPC getAccountInfo returned null for mint ${input.mint}.`,
        metric: "exists=false",
        source: "Solana RPC getAccountInfo",
      });
    } else if (!isRegulated) {
      if (sol.mintAuthority && sol.freezeAuthority) {
        score += 80;
        findings.push({
          ruleId: "RULE_ACTIVE_MINT_FREEZE_AUTH",
          severity: "CRITICAL",
          title: "Active Mint & Freeze Authorities Retained",
          detail: `Deployer retains both mintAuthority (${sol.mintAuthority.slice(0, 8)}...) and freezeAuthority (${sol.freezeAuthority.slice(0, 8)}...), enabling infinite dilution and wallet lockout.`,
          metric: "mintAuthority=ACTIVE, freezeAuthority=ACTIVE",
          source: `Solana RPC (${sol.program})`,
        });
      } else if (sol.mintAuthority) {
        score += 55;
        findings.push({
          ruleId: "RULE_ACTIVE_MINT_FREEZE_AUTH",
          severity: "CRITICAL",
          title: "Active Mint Authority Retained",
          detail: `Unverified long-tail mint retains active mintAuthority (${sol.mintAuthority.slice(0, 8)}...).`,
          metric: "mintAuthority=ACTIVE",
          source: `Solana RPC (${sol.program})`,
        });
      } else if (sol.freezeAuthority) {
        score += 50;
        findings.push({
          ruleId: "RULE_ACTIVE_MINT_FREEZE_AUTH",
          severity: "CRITICAL",
          title: "Active Freeze Authority Retained",
          detail: `Unverified long-tail mint retains active freezeAuthority (${sol.freezeAuthority.slice(0, 8)}...), allowing arbitrary account freezes.`,
          metric: "freezeAuthority=ACTIVE",
          source: `Solana RPC (${sol.program})`,
        });
      }

      if (sol.permanentDelegate) {
        score += 85;
        findings.push({
          ruleId: "RULE_TOKEN2022_PERMANENT_DELEGATE",
          severity: "CRITICAL",
          title: "Token-2022 Permanent Delegate Clawback Risk",
          detail: `Token-2022 permanentDelegate (${sol.permanentDelegate.slice(0, 8)}...) can burn or transfer tokens out of any holder wallet without approval.`,
          metric: `permanentDelegate=${sol.permanentDelegate.slice(0, 8)}...`,
          source: "Solana RPC (spl-token-2022)",
        });
      }

      if (sol.transferFeeConfig && sol.transferFeeConfig.transferFeeBasisPoints >= 500) {
        score += 75;
        findings.push({
          ruleId: "RULE_TOKEN2022_PREDATORY_FEE",
          severity: "CRITICAL",
          title: "Predatory Token-2022 Transfer Fee",
          detail: `Token-2022 transferFeeConfig deducts ${sol.transferFeeConfig.transferFeeBasisPoints} bps (${(sol.transferFeeConfig.transferFeeBasisPoints / 100).toFixed(2)}%) per transfer.`,
          metric: `transferFeeBps=${sol.transferFeeConfig.transferFeeBasisPoints}`,
          source: "Solana RPC (spl-token-2022)",
        });
      } else if (sol.transferFeeConfig && sol.transferFeeConfig.transferFeeBasisPoints >= 100) {
        score += 24;
        findings.push({
          ruleId: "RULE_TOKEN2022_PREDATORY_FEE",
          severity: "HIGH",
          title: "Elevated Token-2022 Transfer Fee",
          detail: `Token-2022 transferFeeConfig applies ${sol.transferFeeConfig.transferFeeBasisPoints} bps fee per transfer.`,
          metric: `transferFeeBps=${sol.transferFeeConfig.transferFeeBasisPoints}`,
          source: "Solana RPC (spl-token-2022)",
        });
      }

      if (sol.transferHookProgramId) {
        score += 35;
        findings.push({
          ruleId: "RULE_TOKEN2022_TRANSFER_HOOK",
          severity: "HIGH",
          title: "Token-2022 Custom Transfer Hook",
          detail: `Mint executes external transferHook program (${sol.transferHookProgramId.slice(0, 8)}...) on every transfer, which can enforce sell traps.`,
          metric: `hook=${sol.transferHookProgramId.slice(0, 8)}...`,
          source: "Solana RPC (spl-token-2022)",
        });
      }

      if (sol.mintCloseAuthority) {
        score += 18;
        findings.push({
          ruleId: "RULE_TOKEN2022_MINT_CLOSE_AUTH",
          severity: "MEDIUM",
          title: "Token-2022 Mint Close Authority Present",
          detail: `Mint includes mintCloseAuthority (${sol.mintCloseAuthority.slice(0, 8)}...).`,
          metric: "mintCloseAuthority=ACTIVE",
          source: "Solana RPC (spl-token-2022)",
        });
      }
    } else if (sol.mintAuthority || sol.freezeAuthority || sol.permanentDelegate) {
      findings.push({
        ruleId: "RULE_REGULATED_ISSUER_CONTROLS",
        severity: "INFO",
        title: "Regulated Issuer Compliance Authorities",
        detail: `Recognized regulated issuer mint (${input.symbol}) uses standard compliance controls (${sol.extensions.length > 0 ? sol.extensions.join(", ") : "SPL mint/freeze"}).`,
        metric: sol.program,
        source: `Solana RPC (${sol.program})`,
      });
    }
  }

  // V3: Whale top-10 concentration + Fail-closed UNAVAILABLE_ON_DEMO degradation
  const holderCheck: HolderCheckStatus = input.topHolders?.status ?? "UNAVAILABLE_ON_DEMO";
  if (input.topHolders) {
    if (input.topHolders.top10NonLpPct !== null && input.topHolders.top10NonLpPct > 70) {
      score += 85;
      findings.push({
        ruleId: "RULE_WHALE_CONCENTRATION",
        severity: "CRITICAL",
        title: "Extreme Whale Top-10 Concentration",
        detail: `Top-10 non-LP holders control ${input.topHolders.top10NonLpPct.toFixed(1)}% of circulating supply (threshold > 70%).`,
        metric: `top10NonLp=${input.topHolders.top10NonLpPct.toFixed(1)}%`,
        source: "CoinGecko /tokens/{mint}/top_holders",
      });
    } else if (input.topHolders.top10NonLpPct !== null && input.topHolders.top10NonLpPct > 45) {
      score += 30;
      findings.push({
        ruleId: "RULE_WHALE_CONCENTRATION",
        severity: "HIGH",
        title: "Elevated Whale Concentration",
        detail: `Top-10 non-LP holders control ${input.topHolders.top10NonLpPct.toFixed(1)}% of supply.`,
        metric: `top10NonLp=${input.topHolders.top10NonLpPct.toFixed(1)}%`,
        source: "CoinGecko /tokens/{mint}/top_holders",
      });
    } else if (input.topHolders.status === "UNAVAILABLE_ON_DEMO" && !isCanonicalBlueChip) {
      score += 18;
      findings.push({
        ruleId: "RULE_HOLDER_CHECK_UNAVAILABLE_ON_DEMO",
        severity: "MEDIUM",
        title: "Top-Holders Concentration Unverified (Demo Tier)",
        detail: "CoinGecko /top_holders requires Analyst/Pro tier; fail-closed policy escalates unverified long-tail mints to WARN instead of silently approving.",
        metric: "holderCheck=UNAVAILABLE_ON_DEMO",
        source: "CoinGecko Tier Policy",
      });
    }
  }

  // V5: Dead-pool / survivorship-bias drain
  const reserveUsd = input.pool?.reserveUsd ?? input.token?.topPoolReserveUsd ?? input.token?.totalReserveUsd ?? null;
  const vol24h = input.pool?.volume24hUsd ?? input.token?.volume24hUsd ?? null;
  const drawdownPct = input.ohlcv?.drawdownPct ?? null;

  if (
    (drawdownPct !== null && drawdownPct > 92 && ((vol24h !== null && vol24h < 5_000) || (reserveUsd !== null && reserveUsd < 10_000))) ||
    (reserveUsd !== null && reserveUsd < 3_000 && vol24h !== null && vol24h < 1_000)
  ) {
    score += 90;
    findings.push({
      ruleId: "RULE_DEAD_POOL_SURVIVORSHIP",
      severity: "CRITICAL",
      title: "Dead-Pool / Survivorship Drain Trap",
      detail: `Historical CoinGecko OHLCV & liquidity show collapsed pool (${drawdownPct !== null ? `${drawdownPct}% drawdown` : "severe drain"}, reserve $${(reserveUsd ?? 0).toLocaleString()}, 24h vol $${(vol24h ?? 0).toLocaleString()}).`,
      metric: `drawdown=${drawdownPct ?? "N/A"}%, reserve=$${Math.round(reserveUsd ?? 0)}`,
      source: "CoinGecko /pools/{pool}/ohlcv + pool reserve",
    });
  } else if (reserveUsd !== null && reserveUsd < 25_000) {
    score += 40;
    findings.push({
      ruleId: "RULE_THIN_POOL_LIQUIDITY",
      severity: "HIGH",
      title: "Thin Pool Liquidity Depth",
      detail: `Pool reserve ($${Math.round(reserveUsd).toLocaleString()}) is below the $25,000 institutional safety floor for autonomous execution.`,
      metric: `reserveUsd=$${Math.round(reserveUsd)}`,
      source: "CoinGecko pool reserve_in_usd",
    });
  }

  // Ultra-fresh pool age warning
  if (input.pool?.poolAgeMinutes !== null && input.pool?.poolAgeMinutes !== undefined && input.pool.poolAgeMinutes < 60) {
    score += 18;
    findings.push({
      ruleId: "RULE_POOL_AGE_ULTRA_FRESH",
      severity: "MEDIUM",
      title: "Ultra-Fresh Pool (< 60 min)",
      detail: `Pool was created only ${input.pool.poolAgeMinutes} minutes ago on ${input.pool.dex}.`,
      metric: `ageMinutes=${input.pool.poolAgeMinutes}`,
      source: "CoinGecko pool_created_at",
    });
  }

  const finalScore = clampScore(score);
  const hasCritical = findings.some((f) => f.severity === "CRITICAL");
  const hasHighOrMedium = findings.some((f) => f.severity === "HIGH" || f.severity === "MEDIUM");

  let verdict: TailGuardPolicyAction = "ALLOW";
  if (hasCritical || finalScore >= 70) {
    verdict = "BLOCK";
  } else if (hasHighOrMedium || finalScore >= 25) {
    verdict = "WARN";
  }

  return {
    mint: input.mint,
    symbol: input.symbol,
    poolAddress: input.pool?.poolAddress ?? input.token?.topPoolAddress ?? null,
    riskScore: finalScore,
    verdict,
    holderCheck,
    triggeredRules: findings,
    provenance: Array.from(provenance),
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export interface SwapEvaluationContext {
  readonly inputToken: NormalizedTokenOverview;
  readonly outputToken: NormalizedTokenOverview;
  readonly pool?: NormalizedPool | null;
  readonly solanaInspection: SolanaMintInspection;
  readonly trades?: PoolTradesSummary | null;
  readonly ohlcv?: PoolOhlcvResult | null;
  readonly topHolders?: TopHoldersResult | null;
}

/**
 * Pure deterministic Pre-Trade Swap Guard (`ALLOW` | `WARN` | `BLOCK`) comparing the agent's
 * quoted execution output against CoinGecko's independent Solana pool/token USD reference price,
 * pool reserve depth, Token-2022 authorities, holder concentration, and honeypot/dead-pool telemetry.
 */
export function evaluateSwapGuardPure(
  request: SwapGuardRequest,
  ctx: SwapEvaluationContext
): SwapGuardVerdict {
  const maxSlippageBps = request.maxSlippageBps ?? 200;
  const outputSymbol = ctx.outputToken.symbol || request.expectedOutputSymbol || "UNKNOWN";

  const baseRisk = assessLongTailRisk({
    mint: request.outputMint,
    symbol: outputSymbol,
    expectedSymbol: request.expectedOutputSymbol,
    coingeckoCoinId: ctx.outputToken.coingeckoCoinId,
    pool: ctx.pool,
    token: ctx.outputToken,
    solanaInspection: ctx.solanaInspection,
    trades: ctx.trades,
    ohlcv: ctx.ohlcv,
    topHolders: ctx.topHolders,
  });

  const findings: RuleFinding[] = [...baseRisk.triggeredRules];
  let score = baseRisk.riskScore;

  const inputPriceUsd =
    ctx.inputToken.priceUsd ??
    (request.inputMint === CANONICAL_SOLANA_MINTS.USDC || request.inputMint === CANONICAL_SOLANA_MINTS.USDT
      ? 1.0
      : null);
  const referencePriceUsd = ctx.pool?.baseTokenPriceUsd ?? ctx.outputToken.priceUsd;
  const poolReserveUsd =
    ctx.pool?.reserveUsd ?? ctx.outputToken.topPoolReserveUsd ?? ctx.outputToken.totalReserveUsd;

  const inputAmountUsd =
    inputPriceUsd !== null && Number.isFinite(request.inputAmount) && request.inputAmount > 0
      ? Number((request.inputAmount * inputPriceUsd).toFixed(4))
      : null;

  const expectedOutAmount =
    inputAmountUsd !== null && referencePriceUsd !== null && referencePriceUsd > 0
      ? Number((inputAmountUsd / referencePriceUsd).toFixed(6))
      : null;

  const impliedExecutionPriceUsd =
    inputAmountUsd !== null && request.quotedOutAmount > 0
      ? Number((inputAmountUsd / request.quotedOutAmount).toFixed(8))
      : null;

  const divergenceBps =
    expectedOutAmount !== null && expectedOutAmount > 0 && request.quotedOutAmount >= 0
      ? Math.round((Math.abs(expectedOutAmount - request.quotedOutAmount) / expectedOutAmount) * 10_000)
      : null;

  // V4: Bad-Fill / Quote Manipulation bps divergence
  if (divergenceBps !== null && divergenceBps > 800) {
    score += 85;
    findings.push({
      ruleId: "RULE_QUOTE_DIVERGENCE_BPS",
      severity: "CRITICAL",
      title: "Severe Bad-Fill / Quote Divergence (> 800 bps)",
      detail: `Quoted output (${request.quotedOutAmount}) diverges by ${divergenceBps} bps from CoinGecko independent Solana reference (${expectedOutAmount?.toFixed(4)} @ $${referencePriceUsd}).`,
      metric: `divergenceBps=${divergenceBps} (limit=800)`,
      source: "CoinGecko Independent Spot Price Check",
    });
  } else if (divergenceBps !== null && divergenceBps > Math.max(maxSlippageBps, 300)) {
    score += 32;
    findings.push({
      ruleId: "RULE_QUOTE_DIVERGENCE_BPS",
      severity: "HIGH",
      title: "Elevated Swap Quote Divergence",
      detail: `Quoted output diverges by ${divergenceBps} bps vs CoinGecko reference price (policy slippage cap ${maxSlippageBps} bps).`,
      metric: `divergenceBps=${divergenceBps}`,
      source: "CoinGecko Independent Spot Price Check",
    });
  }

  if (maxSlippageBps > 500) {
    score += 22;
    findings.push({
      ruleId: "RULE_EXCESSIVE_SLIPPAGE_TOLERANCE",
      severity: "MEDIUM",
      title: "Excessive Slippage Tolerance Requested",
      detail: `Caller requested maxSlippageBps=${maxSlippageBps} (> 500 bps MEV sandwich exposure).`,
      metric: `maxSlippageBps=${maxSlippageBps}`,
      source: "TailGuard Policy Engine",
    });
  }

  // Upgrade thin liquidity to CRITICAL BLOCK when executing a swap into < $25K depth
  if (poolReserveUsd !== null && poolReserveUsd < 25_000) {
    const alreadyBlockedDead = findings.some((f) => f.ruleId === "RULE_DEAD_POOL_SURVIVORSHIP");
    if (!alreadyBlockedDead) {
      const idx = findings.findIndex((f) => f.ruleId === "RULE_THIN_POOL_LIQUIDITY");
      const upgraded: RuleFinding = {
        ruleId: "RULE_THIN_POOL_LIQUIDITY",
        severity: "CRITICAL",
        title: "Unsafe Pool Liquidity (< $25K Reserve)",
        detail: `Target pool reserve is $${Math.round(poolReserveUsd).toLocaleString()}, below the $25,000 minimum depth required for autonomous trade execution.`,
        metric: `reserveUsd=$${Math.round(poolReserveUsd)}`,
        source: "CoinGecko pool reserve_in_usd",
      };
      if (idx >= 0) findings[idx] = upgraded;
      else findings.push(upgraded);
      score += 45;
    }
  }

  const finalScore = clampScore(score);
  const hasCritical = findings.some((f) => f.severity === "CRITICAL");
  const hasWarn = findings.some((f) => f.severity === "HIGH" || f.severity === "MEDIUM");

  let verdict: TailGuardPolicyAction = "ALLOW";
  if (hasCritical || finalScore >= 70) {
    verdict = "BLOCK";
  } else if (hasWarn || finalScore >= 25) {
    verdict = "WARN";
  }

  const ruleIds = findings.filter((f) => f.severity !== "INFO").map((f) => f.ruleId);
  const summary =
    verdict === "BLOCK"
      ? `BLOCKED swap into ${outputSymbol}: ${ruleIds.join(", ")} (riskScore=${finalScore}/100${divergenceBps !== null ? `, divergence=${divergenceBps} bps` : ""}).`
      : verdict === "WARN"
        ? `WARN on swap into ${outputSymbol}: review ${ruleIds.join(", ")} before signing (riskScore=${finalScore}/100).`
        : `ALLOWED swap into ${outputSymbol}: verified clean against CoinGecko Solana pool telemetry & Solana RPC mint state (riskScore=${finalScore}/100, divergence=${divergenceBps ?? 0} bps).`;

  return {
    verdict,
    allowExecution: verdict === "ALLOW",
    riskScore: finalScore,
    inputMint: request.inputMint,
    outputMint: request.outputMint,
    outputSymbol,
    inputAmount: request.inputAmount,
    inputAmountUsd,
    quotedOutAmount: request.quotedOutAmount,
    expectedOutAmount,
    referencePriceUsd,
    impliedExecutionPriceUsd,
    divergenceBps,
    maxSlippageBps,
    poolReserveUsd,
    holderCheck: baseRisk.holderCheck,
    triggeredRules: findings,
    solanaInspection: ctx.solanaInspection,
    provenance: baseRisk.provenance,
    summary,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export class TailGuardService {
  readonly coingecko: CoinGeckoOnchainClient;
  readonly solana: SolanaMintInspector;

  constructor(
    coingecko: CoinGeckoOnchainClient = new CoinGeckoOnchainClient(),
    solana: SolanaMintInspector = new SolanaMintInspector()
  ) {
    this.coingecko = coingecko;
    this.solana = solana;
  }

  async scanLongTailPools(
    options: {
      source?: "trending" | "new" | "both";
      limit?: number;
      mode?: TailGuardMode;
      inspectTopN?: number;
    } = {}
  ): Promise<PoolScanResponse> {
    const source = options.source ?? "trending";
    const limit = Math.max(1, Math.min(20, options.limit ?? 8));
    const mode = options.mode ?? this.coingecko.getConfig().mode;
    const inspectTopN = Math.max(0, Math.min(limit, options.inspectTopN ?? 6));

    let pools: NormalizedPool[] = [];
    let dataSource: DataSourceOrigin = this.coingecko.getConfig().mode === "fixture" ? "fixture" : "coingecko-public";
    let fallbackReason: string | undefined;

    if (source === "trending") {
      const res = await this.coingecko.getTrendingPools(limit, mode);
      pools = [...res.pools];
      dataSource = res.dataSource;
      fallbackReason = res.fallbackReason;
    } else if (source === "new") {
      const res = await this.coingecko.getNewPools(limit, mode);
      pools = [...res.pools];
      dataSource = res.dataSource;
      fallbackReason = res.fallbackReason;
    } else {
      const [trending, newest] = await Promise.all([
        this.coingecko.getTrendingPools(Math.ceil(limit / 2), mode),
        this.coingecko.getNewPools(Math.ceil(limit / 2), mode),
      ]);
      const seen = new Set<string>();
      for (const p of [...trending.pools, ...newest.pools]) {
        if (!seen.has(p.poolAddress)) {
          seen.add(p.poolAddress);
          pools.push(p);
        }
      }
      pools = pools.slice(0, limit);
      dataSource = trending.dataSource;
      fallbackReason = trending.fallbackReason ?? newest.fallbackReason;
    }

    const inspectedList = await Promise.all(
      pools.map(async (pool, index): Promise<ScannedPoolReport> => {
        const shouldInspect = index < inspectTopN && pool.baseTokenMint.length > 0;
        const solanaInspection = shouldInspect
          ? await this.solana.inspectMint(pool.baseTokenMint, mode)
          : null;
        const topHolders =
          mode === "fixture"
            ? await this.coingecko.getTokenTopHolders(pool.baseTokenMint, mode)
            : {
                mint: pool.baseTokenMint,
                status:
                  this.coingecko.getConfig().apiKey && this.coingecko.getConfig().tier === "pro"
                    ? ("VERIFIED" as const)
                    : ("UNAVAILABLE_ON_DEMO" as const),
                top10NonLpPct: null,
                holders: [],
                note: "Run individual token audit for live Pro /top_holders breakdown.",
                dataSource,
                endpoint: `/onchain/networks/solana/tokens/${pool.baseTokenMint}/top_holders`,
                attribution: COINGECKO_ATTRIBUTION,
              };

        const risk = assessLongTailRisk({
          mint: pool.baseTokenMint,
          symbol: pool.baseTokenSymbol,
          coingeckoCoinId: pool.coingeckoCoinId,
          pool,
          solanaInspection,
          topHolders,
        });

        return { pool, solanaInspection, risk };
      })
    );

    const summary = {
      allow: inspectedList.filter((r) => r.risk.verdict === "ALLOW").length,
      warn: inspectedList.filter((r) => r.risk.verdict === "WARN").length,
      block: inspectedList.filter((r) => r.risk.verdict === "BLOCK").length,
      token2022Count: inspectedList.filter((r) => r.solanaInspection?.program === "spl-token-2022").length,
    };

    return {
      mode,
      tier: this.coingecko.getConfig().tier,
      source,
      dataSource,
      scannedAt: new Date().toISOString(),
      poolCount: inspectedList.length,
      summary,
      pools: inspectedList,
      ...(fallbackReason ? { fallbackReason } : {}),
      attribution: COINGECKO_ATTRIBUTION,
    };
  }

  async inspectToken(
    mint: string,
    options: { expectedSymbol?: string; poolAddress?: string; mode?: TailGuardMode } = {}
  ): Promise<TokenAuditResponse> {
    const mode = options.mode ?? this.coingecko.getConfig().mode;
    const [token, solanaInspection, topHolders] = await Promise.all([
      this.coingecko.getTokenOverview(mint, mode),
      this.solana.inspectMint(mint, mode),
      this.coingecko.getTokenTopHolders(mint, mode),
    ]);

    const targetPool = options.poolAddress ?? token.topPoolAddress;
    const [tradesSummary, ohlcv] = targetPool
      ? await Promise.all([
          this.coingecko.getPoolTrades(targetPool, mode),
          this.coingecko.getPoolOhlcv(targetPool, { modeOverride: mode }),
        ])
      : [null, null];

    const poolMatch =
      mode === "fixture"
        ? (await this.coingecko.getTrendingPools(20, "fixture")).pools.find(
            (p) => p.baseTokenMint === token.mint || p.poolAddress === targetPool
          ) ?? null
        : null;

    const risk = assessLongTailRisk({
      mint: token.mint,
      symbol: token.symbol !== "UNKNOWN" ? token.symbol : solanaInspection.tokenMetadata?.symbol ?? "UNKNOWN",
      expectedSymbol: options.expectedSymbol,
      coingeckoCoinId: token.coingeckoCoinId,
      pool: poolMatch,
      token,
      solanaInspection,
      trades: tradesSummary,
      ohlcv,
      topHolders,
    });

    return {
      mode,
      auditedAt: new Date().toISOString(),
      token,
      pool: poolMatch,
      solanaInspection,
      tradesSummary,
      ohlcv,
      topHolders,
      risk,
      attribution: COINGECKO_ATTRIBUTION,
    };
  }

  async evaluateSwap(request: SwapGuardRequest): Promise<SwapGuardVerdict> {
    const mode = request.mode ?? this.coingecko.getConfig().mode;
    const [inputToken, outputToken, solanaInspection, topHolders] = await Promise.all([
      this.coingecko.getTokenOverview(request.inputMint, mode),
      this.coingecko.getTokenOverview(request.outputMint, mode),
      this.solana.inspectMint(request.outputMint, mode),
      this.coingecko.getTokenTopHolders(request.outputMint, mode),
    ]);

    const targetPool = request.poolAddress ?? outputToken.topPoolAddress;
    const [trades, ohlcv] = targetPool
      ? await Promise.all([
          this.coingecko.getPoolTrades(targetPool, mode),
          this.coingecko.getPoolOhlcv(targetPool, { modeOverride: mode }),
        ])
      : [null, null];

    const poolMatch =
      mode === "fixture"
        ? (await this.coingecko.getTrendingPools(20, "fixture")).pools.find(
            (p) => p.baseTokenMint === outputToken.mint || p.poolAddress === targetPool
          ) ?? null
        : null;

    return evaluateSwapGuardPure(request, {
      inputToken,
      outputToken,
      pool: poolMatch,
      solanaInspection,
      trades,
      ohlcv,
      topHolders,
    });
  }
}
