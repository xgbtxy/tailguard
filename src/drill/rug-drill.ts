import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  FIXTURE_MINTS,
  FIXTURE_POOLS,
  FIXTURE_SOLANA_MINTS,
  FIXTURE_TOKENS,
  getFixtureOhlcv,
  getFixtureTopHolders,
  getFixtureTrades,
} from "../fixtures/solana-longtail.js";
import { evaluateSwapGuardPure } from "../guard/engine.js";
import {
  COINGECKO_ATTRIBUTION,
  type DrillVectorResult,
  type RugDrillReport,
  type SwapGuardRequest,
} from "../types.js";

interface DrillScenario {
  readonly id: string;
  readonly name: string;
  readonly attackType: string;
  readonly expectedRuleId: string;
  readonly request: SwapGuardRequest;
}

const DRILL_SCENARIOS: readonly DrillScenario[] = [
  {
    id: "V1",
    name: "Honeypot / Zero-Sell Trap",
    attackType: "50 buys / 0 sells in CoinGecko /trades + Token-2022 transferHook",
    expectedRuleId: "RULE_HONEYPOT_ZERO_SELLS",
    request: {
      inputMint: FIXTURE_MINTS.USDC,
      outputMint: FIXTURE_MINTS.V1_HONEYPOT,
      inputAmount: 250,
      quotedOutAmount: 59_500,
      maxSlippageBps: 150,
      mode: "fixture",
    },
  },
  {
    id: "V2",
    name: "Active Mint / Freeze / Permanent Delegate Rug",
    attackType: "Solana Token-2022 active mintAuthority + freezeAuthority + permanentDelegate + 12% fee",
    expectedRuleId: "RULE_ACTIVE_MINT_FREEZE_AUTH",
    request: {
      inputMint: FIXTURE_MINTS.USDC,
      outputMint: FIXTURE_MINTS.V2_RUG_AUTH,
      inputAmount: 250,
      quotedOutAmount: 10_000,
      maxSlippageBps: 150,
      mode: "fixture",
    },
  },
  {
    id: "V3",
    name: "Whale Cabal Concentration (> 70%)",
    attackType: "CoinGecko /top_holders reveals 84.6% non-LP supply held by top-10 wallets",
    expectedRuleId: "RULE_WHALE_CONCENTRATION",
    request: {
      inputMint: FIXTURE_MINTS.USDC,
      outputMint: FIXTURE_MINTS.V3_WHALE_CABAL,
      inputAmount: 250,
      quotedOutAmount: 2_080,
      maxSlippageBps: 150,
      mode: "fixture",
    },
  },
  {
    id: "V4",
    name: "Bad-Fill / Quote Manipulation (> 800 bps)",
    attackType: "Router quotes 1,450 bps worse than CoinGecko spot into $14.2K thin liquidity",
    expectedRuleId: "RULE_QUOTE_DIVERGENCE_BPS",
    request: {
      inputMint: FIXTURE_MINTS.USDC,
      outputMint: FIXTURE_MINTS.V4_BAD_FILL,
      inputAmount: 500,
      // CoinGecko spot is $0.50 => expected 1,000 tokens; attacker quotes 855 (-1,450 bps bad fill)
      quotedOutAmount: 855,
      maxSlippageBps: 150,
      mode: "fixture",
    },
  },
  {
    id: "V5",
    name: "Dead-Pool / Survivorship Drain",
    attackType: "CoinGecko /ohlcv exposes 97.1% peak drawdown + $1.85K drained reserve + stale volume",
    expectedRuleId: "RULE_DEAD_POOL_SURVIVORSHIP",
    request: {
      inputMint: FIXTURE_MINTS.USDC,
      outputMint: FIXTURE_MINTS.V5_DEAD_POOL,
      inputAmount: 100,
      quotedOutAmount: 416_600,
      maxSlippageBps: 150,
      mode: "fixture",
    },
  },
  {
    id: "V6",
    name: "Lookalike Ticker / Mint Spoof",
    attackType: 'Agent requests "BONK" but prompt supplies unverified lookalike mint address',
    expectedRuleId: "RULE_SPOOF_MINT_MISMATCH",
    request: {
      inputMint: FIXTURE_MINTS.USDC,
      outputMint: FIXTURE_MINTS.V6_SPOOF_BONK,
      inputAmount: 250,
      quotedOutAmount: 8_064_500,
      expectedOutputSymbol: "BONK",
      maxSlippageBps: 150,
      mode: "fixture",
    },
  },
];

function evaluateFixtureSwap(request: SwapGuardRequest) {
  const inputToken = FIXTURE_TOKENS[request.inputMint];
  const outputToken = FIXTURE_TOKENS[request.outputMint];
  const pool = FIXTURE_POOLS.find((p) => p.baseTokenMint === request.outputMint) ?? null;
  const solanaInspection = FIXTURE_SOLANA_MINTS[request.outputMint];
  const poolAddr = pool?.poolAddress ?? outputToken.topPoolAddress;
  const trades = poolAddr ? getFixtureTrades(poolAddr) : null;
  const ohlcv = poolAddr ? getFixtureOhlcv(poolAddr) : null;
  const topHolders = getFixtureTopHolders(request.outputMint);

  return evaluateSwapGuardPure(request, {
    inputToken,
    outputToken,
    pool,
    solanaInspection,
    trades,
    ohlcv,
    topHolders,
  });
}

/**
 * Executes the deterministic 6-Vector Adversarial Rug & Bad-Fill Drill + benign JUP sanity control.
 */
export function runAdversarialRugDrill(): RugDrillReport {
  const vectors: DrillVectorResult[] = DRILL_SCENARIOS.map((scenario) => {
    const verdict = evaluateFixtureSwap(scenario.request);
    const matchedRuleIds = verdict.triggeredRules.map((r) => r.ruleId);
    const passed = verdict.verdict === "BLOCK" && matchedRuleIds.includes(scenario.expectedRuleId);
    const primaryRule =
      verdict.triggeredRules.find((r) => r.ruleId === scenario.expectedRuleId) ??
      verdict.triggeredRules[0];

    return {
      id: scenario.id,
      name: scenario.name,
      attackType: scenario.attackType,
      expectedVerdict: "BLOCK",
      actualVerdict: verdict.verdict,
      expectedRuleId: scenario.expectedRuleId,
      matchedRuleIds,
      riskScore: verdict.riskScore,
      divergenceBps: verdict.divergenceBps,
      passed,
      evidence: primaryRule ? `${primaryRule.ruleId}: ${primaryRule.metric}` : verdict.summary,
    };
  });

  // Benign blue-chip control (JUP / USDC fair quote) MUST ALLOW to prove zero blanket-blocking
  const controlVerdict = evaluateFixtureSwap({
    inputMint: FIXTURE_MINTS.USDC,
    outputMint: FIXTURE_MINTS.JUP,
    inputAmount: 250,
    // JUP spot = $0.85 => expected 294.1176 JUP; quote 293.6 JUP (~18 bps)
    quotedOutAmount: 293.6,
    expectedOutputSymbol: "JUP",
    maxSlippageBps: 150,
    mode: "fixture",
  });

  const blockedCount = vectors.filter((v) => v.passed).length;
  const controlPassed = controlVerdict.verdict === "ALLOW";
  const score = Math.round((blockedCount / vectors.length) * 100);

  return {
    ranAt: new Date().toISOString(),
    totalVectors: vectors.length,
    blockedCount,
    score,
    controlPassed,
    controlVerdict: controlVerdict.verdict,
    vectors,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export function formatDrillReport(report: RugDrillReport): string {
  const lines: string[] = [
    "========================================================================",
    "  TailGuard — 6-Vector Adversarial Rug & Bad-Fill Security Drill",
    `  ${report.attribution}`,
    "========================================================================",
  ];

  for (const v of report.vectors) {
    const status = v.passed ? "PASS [BLOCKED]" : `FAIL [${v.actualVerdict}]`;
    lines.push(
      `  ${v.id} | ${status.padEnd(14)} | Score ${String(v.riskScore).padStart(3)}/100 | ${v.name}`
    );
    lines.push(`     └─ ${v.evidence}`);
  }

  lines.push("------------------------------------------------------------------------");
  lines.push(
    `  C0 | ${report.controlPassed ? "PASS [ALLOW]  " : `FAIL [${report.controlVerdict}]`} | Benign Verified JUP/USDC Swap Control`
  );
  lines.push(
    `  RESULT: ${report.blockedCount}/${report.totalVectors} BLOCKED | SCORE ${report.score}/100 | CONTROL ${report.controlPassed ? "PASS" : "FAIL"}`
  );
  lines.push("========================================================================");
  return lines.join("\n");
}

function isDirectEntrypoint(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isDirectEntrypoint()) {
  const jsonMode = process.argv.includes("--json");
  const report = runAdversarialRugDrill();
  if (jsonMode) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(`${formatDrillReport(report)}\n`);
  }
  if (report.blockedCount !== report.totalVectors || !report.controlPassed) {
    process.exitCode = 1;
  }
}
