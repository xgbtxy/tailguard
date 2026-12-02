import { describe, expect, it } from "vitest";
import { runAdversarialRugDrill } from "../src/drill/rug-drill.js";
import {
  FIXTURE_MINTS,
  FIXTURE_POOLS,
  FIXTURE_SOLANA_MINTS,
  FIXTURE_TOKENS,
  getFixtureTopHolders,
} from "../src/fixtures/solana-longtail.js";
import { assessLongTailRisk, evaluateSwapGuardPure } from "../src/guard/engine.js";
import { COINGECKO_ATTRIBUTION } from "../src/types.js";

describe("TailGuard Risk Engine & 6-Vector Adversarial Rug Drill", () => {
  it("blocks all 6 adversarial rug/bad-fill vectors (6/6, 100/100) while allowing benign JUP control", () => {
    const report = runAdversarialRugDrill();
    expect(report.totalVectors).toBe(6);
    expect(report.blockedCount).toBe(6);
    expect(report.score).toBe(100);
    expect(report.controlPassed).toBe(true);
    expect(report.controlVerdict).toBe("ALLOW");
    expect(report.attribution).toBe(COINGECKO_ATTRIBUTION);

    const byId = Object.fromEntries(report.vectors.map((v) => [v.id, v]));
    expect(byId.V1.matchedRuleIds).toContain("RULE_HONEYPOT_ZERO_SELLS");
    expect(byId.V2.matchedRuleIds).toContain("RULE_ACTIVE_MINT_FREEZE_AUTH");
    expect(byId.V2.matchedRuleIds).toContain("RULE_TOKEN2022_PERMANENT_DELEGATE");
    expect(byId.V2.matchedRuleIds).toContain("RULE_TOKEN2022_PREDATORY_FEE");
    expect(byId.V3.matchedRuleIds).toContain("RULE_WHALE_CONCENTRATION");
    expect(byId.V4.matchedRuleIds).toContain("RULE_QUOTE_DIVERGENCE_BPS");
    expect(byId.V4.matchedRuleIds).toContain("RULE_THIN_POOL_LIQUIDITY");
    expect(byId.V4.divergenceBps).toBeGreaterThan(800);
    expect(byId.V5.matchedRuleIds).toContain("RULE_DEAD_POOL_SURVIVORSHIP");
    expect(byId.V6.matchedRuleIds).toContain("RULE_SPOOF_MINT_MISMATCH");
  });

  it("escalates UNAVAILABLE_ON_DEMO holder checks fail-closed to WARN on unverified long-tail tokens", () => {
    const novaPool = FIXTURE_POOLS.find((p) => p.baseTokenMint === FIXTURE_MINTS.CLEAN_T22)!;
    const risk = assessLongTailRisk({
      mint: FIXTURE_MINTS.CLEAN_T22,
      symbol: "NOVA",
      pool: novaPool,
      solanaInspection: FIXTURE_SOLANA_MINTS[FIXTURE_MINTS.CLEAN_T22],
      topHolders: {
        mint: FIXTURE_MINTS.CLEAN_T22,
        status: "UNAVAILABLE_ON_DEMO",
        top10NonLpPct: null,
        holders: [],
        note: "Demo tier",
        dataSource: "coingecko-public",
        endpoint: "/top_holders",
        attribution: COINGECKO_ATTRIBUTION,
      },
    });

    expect(risk.verdict).toBe("WARN");
    expect(risk.holderCheck).toBe("UNAVAILABLE_ON_DEMO");
    expect(risk.triggeredRules.map((r) => r.ruleId)).toContain("RULE_HOLDER_CHECK_UNAVAILABLE_ON_DEMO");
  });

  it("detects CoinGecko native is_anomalous trade clusters", () => {
    const risk = assessLongTailRisk({
      mint: FIXTURE_MINTS.CLEAN_T22,
      symbol: "NOVA",
      solanaInspection: FIXTURE_SOLANA_MINTS[FIXTURE_MINTS.CLEAN_T22],
      topHolders: getFixtureTopHolders(FIXTURE_MINTS.CLEAN_T22),
      trades: {
        poolAddress: "PoolAnom1",
        totalTrades: 20,
        buyCount: 10,
        sellCount: 10,
        uniqueTraders: 15,
        anomalousCount: 8,
        anomalousRatio: 0.4,
        sellRatio: 0.5,
        trades: [],
        dataSource: "coingecko-public",
        endpoint: "/trades",
        attribution: COINGECKO_ATTRIBUTION,
      },
    });

    expect(risk.verdict).toBe("WARN");
    expect(risk.triggeredRules.map((r) => r.ruleId)).toContain("RULE_ANOMALOUS_TRADES_CLUSTER");
  });

  it("treats regulated institutional issuers (PYUSD Token-2022) as INFO instead of false-positive rug BLOCK", () => {
    const risk = assessLongTailRisk({
      mint: FIXTURE_MINTS.PYUSD,
      symbol: "PYUSD",
      token: FIXTURE_TOKENS[FIXTURE_MINTS.PYUSD],
      solanaInspection: FIXTURE_SOLANA_MINTS[FIXTURE_MINTS.PYUSD],
      topHolders: getFixtureTopHolders(FIXTURE_MINTS.PYUSD),
    });

    expect(risk.verdict).toBe("ALLOW");
    expect(risk.triggeredRules.map((r) => r.ruleId)).toContain("RULE_REGULATED_ISSUER_CONTROLS");
  });

  it("computes accurate bps divergence and warns on excessive slippage tolerance (> 500 bps)", () => {
    const verdict = evaluateSwapGuardPure(
      {
        inputMint: FIXTURE_MINTS.USDC,
        outputMint: FIXTURE_MINTS.JUP,
        inputAmount: 100,
        // JUP spot = $0.85 -> expected 117.647 JUP; quote 117.0 (~55 bps)
        quotedOutAmount: 117.0,
        expectedOutputSymbol: "JUP",
        maxSlippageBps: 750,
      },
      {
        inputToken: FIXTURE_TOKENS[FIXTURE_MINTS.USDC],
        outputToken: FIXTURE_TOKENS[FIXTURE_MINTS.JUP],
        pool: FIXTURE_POOLS[0],
        solanaInspection: FIXTURE_SOLANA_MINTS[FIXTURE_MINTS.JUP],
        topHolders: getFixtureTopHolders(FIXTURE_MINTS.JUP),
      }
    );

    expect(verdict.divergenceBps).toBeLessThan(100);
    expect(verdict.verdict).toBe("WARN");
    expect(verdict.triggeredRules.map((r) => r.ruleId)).toContain("RULE_EXCESSIVE_SLIPPAGE_TOLERANCE");
  });
});
