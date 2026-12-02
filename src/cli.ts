#!/usr/bin/env node
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { CoinGeckoOnchainClient } from "./coingecko/client.js";
import { loadConfig, redactSecretsInText } from "./config.js";
import { formatDrillReport, runAdversarialRugDrill } from "./drill/rug-drill.js";
import { FIXTURE_MINTS } from "./fixtures/solana-longtail.js";
import { TailGuardService } from "./guard/engine.js";
import { startMcpStdioServer } from "./mcp/server.js";
import { startTailGuardHttpServer } from "./server.js";
import { SolanaMintInspector } from "./solana/inspector.js";
import { COINGECKO_ATTRIBUTION, TAILGUARD_VERSION, type TailGuardMode } from "./types.js";

function getFlagValue(args: readonly string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx < 0 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function resolveMode(args: readonly string[]): TailGuardMode {
  if (args.includes("--live")) return "live";
  if (args.includes("--fixture")) return "fixture";
  return loadConfig().mode;
}

function formatUsd(val: number | null): string {
  if (val === null) return "N/A";
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(2)}`;
}

function printHelp(): void {
  process.stdout.write(
    [
      `TailGuard v${TAILGUARD_VERSION} — Autonomous Solana Long-Tail Risk Scout & Swap Guard`,
      `(${COINGECKO_ATTRIBUTION})`,
      "",
      "Commands:",
      "  scan    [--live|--fixture] [--source trending|new|both] [--limit 8] [--json]",
      "  inspect <mint> [--live|--fixture] [--symbol SYM] [--pool ADDR] [--json]",
      "  guard   --output-mint <mint> --in-amount <num> --quoted-out <num> [--input-mint <mint>] [--symbol SYM] [--max-slippage-bps 200] [--live|--fixture] [--json]",
      "  drill   [--json]",
      "  mcp     (starts native MCP stdio server with 4 tools)",
      "  serve   [--port 3088] [--live|--fixture]",
      "",
    ].join("\n")
  );
}

export async function runCli(argv: readonly string[]): Promise<number> {
  const [command = "help", ...rest] = argv;
  const jsonOutput = rest.includes("--json");
  const mode = resolveMode(rest);

  const cfg = { ...loadConfig(), mode };
  const service = new TailGuardService(
    new CoinGeckoOnchainClient({ config: cfg }),
    new SolanaMintInspector({ config: cfg })
  );

  try {
    if (command === "help" || command === "--help" || command === "-h") {
      printHelp();
      return 0;
    }

    if (command === "scan") {
      const sourceRaw = getFlagValue(rest, "--source");
      const source = sourceRaw === "new" || sourceRaw === "both" ? sourceRaw : "trending";
      const limit = Number(getFlagValue(rest, "--limit") ?? 8);
      const res = await service.scanLongTailPools({
        source,
        limit: Number.isFinite(limit) ? limit : 8,
        mode,
      });

      if (jsonOutput) {
        process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
        return 0;
      }

      process.stdout.write(
        `\nTailGuard Long-Tail Pool Scan (${res.source} | mode=${res.mode} | source=${res.dataSource})\n`
      );
      process.stdout.write(`${res.attribution}\n`);
      if (res.fallbackReason) {
        process.stdout.write(`Note: ${res.fallbackReason}\n`);
      }
      process.stdout.write(
        `Summary: ${res.poolCount} pools | ALLOW=${res.summary.allow} WARN=${res.summary.warn} BLOCK=${res.summary.block} | Token-2022=${res.summary.token2022Count}\n\n`
      );

      for (const item of res.pools) {
        const prog = item.solanaInspection?.program ?? "uninspected";
        const extSummary =
          item.solanaInspection && item.solanaInspection.extensions.length > 0
            ? ` ext=[${item.solanaInspection.extensions.join(",")}]`
            : "";
        const rules =
          item.risk.triggeredRules.length > 0
            ? item.risk.triggeredRules.map((r) => r.ruleId).join(", ")
            : "CLEAN";
        process.stdout.write(
          `[${item.risk.verdict.padEnd(5)}] ${String(item.risk.riskScore).padStart(3)}/100 | ${item.pool.name.padEnd(18)} | ${item.pool.dex.padEnd(10)} | Liq ${formatUsd(item.pool.reserveUsd).padEnd(8)} | 24hVol ${formatUsd(item.pool.volume24hUsd).padEnd(8)} | ${prog}${extSummary}\n`
        );
        process.stdout.write(
          `         mint=${item.pool.baseTokenMint} | rules=${rules}\n`
        );
      }
      process.stdout.write("\n");
      return 0;
    }

    if (command === "inspect") {
      const mint = rest.find((arg) => !arg.startsWith("--"));
      if (!mint) {
        process.stderr.write("Usage: tailguard inspect <mint> [--live|--fixture] [--symbol SYM] [--json]\n");
        return 1;
      }
      const res = await service.inspectToken(mint, {
        expectedSymbol: getFlagValue(rest, "--symbol"),
        poolAddress: getFlagValue(rest, "--pool"),
        mode,
      });

      if (jsonOutput) {
        process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
        return 0;
      }

      process.stdout.write(`\nTailGuard Solana Token Audit — ${res.token.symbol} (${res.token.mint})\n`);
      process.stdout.write(`${res.attribution}\n`);
      process.stdout.write(
        `Verdict: ${res.risk.verdict} | Risk Score: ${res.risk.riskScore}/100 | Holder Check: ${res.topHolders.status}\n`
      );
      process.stdout.write(
        `Solana RPC (${res.solanaInspection.source}): program=${res.solanaInspection.program} | mintAuth=${res.solanaInspection.mintAuthority ?? "REVOKED"} | freezeAuth=${res.solanaInspection.freezeAuthority ?? "REVOKED"}\n`
      );
      process.stdout.write(
        `Token-2022 Extensions: ${res.solanaInspection.extensions.length > 0 ? res.solanaInspection.extensions.join(", ") : "none"}\n`
      );
      if (res.solanaInspection.permanentDelegate) {
        process.stdout.write(`  permanentDelegate: ${res.solanaInspection.permanentDelegate}\n`);
      }
      if (res.solanaInspection.transferFeeConfig) {
        process.stdout.write(
          `  transferFeeBps: ${res.solanaInspection.transferFeeConfig.transferFeeBasisPoints}\n`
        );
      }
      process.stdout.write(
        `CoinGecko (${res.token.dataSource}): priceUsd=${res.token.priceUsd ?? "N/A"} | reserveUsd=${formatUsd(res.token.totalReserveUsd)} | 24hVol=${formatUsd(res.token.volume24hUsd)}\n`
      );
      for (const rule of res.risk.triggeredRules) {
        process.stdout.write(`  - [${rule.severity}] ${rule.ruleId}: ${rule.detail}\n`);
      }
      process.stdout.write("\n");
      return 0;
    }

    if (command === "guard") {
      const inputMint = getFlagValue(rest, "--input-mint") ?? FIXTURE_MINTS.USDC;
      const outputMint = getFlagValue(rest, "--output-mint");
      const inAmount = Number(getFlagValue(rest, "--in-amount") ?? 250);
      const quotedOut = Number(getFlagValue(rest, "--quoted-out"));
      const maxSlippageBps = Number(getFlagValue(rest, "--max-slippage-bps") ?? 200);

      if (!outputMint || !Number.isFinite(inAmount) || inAmount <= 0 || !Number.isFinite(quotedOut) || quotedOut < 0) {
        process.stderr.write(
          "Usage: tailguard guard --output-mint <mint> --in-amount <num> --quoted-out <num> [--input-mint <mint>] [--symbol SYM] [--live|--fixture] [--json]\n"
        );
        return 1;
      }

      const verdict = await service.evaluateSwap({
        inputMint,
        outputMint,
        inputAmount: inAmount,
        quotedOutAmount: quotedOut,
        expectedOutputSymbol: getFlagValue(rest, "--symbol"),
        maxSlippageBps: Number.isFinite(maxSlippageBps) ? maxSlippageBps : 200,
        poolAddress: getFlagValue(rest, "--pool"),
        mode,
      });

      if (jsonOutput) {
        process.stdout.write(`${JSON.stringify(verdict, null, 2)}\n`);
        return verdict.verdict === "BLOCK" ? 2 : 0;
      }

      process.stdout.write(`\nTailGuard Pre-Trade Swap Guard — ${verdict.verdict}\n`);
      process.stdout.write(`${verdict.attribution}\n`);
      process.stdout.write(`Summary: ${verdict.summary}\n`);
      process.stdout.write(
        `Quote Check: quoted=${verdict.quotedOutAmount} vs CoinGecko expected=${verdict.expectedOutAmount ?? "N/A"} | divergence=${verdict.divergenceBps ?? "N/A"} bps | reserve=${formatUsd(verdict.poolReserveUsd)}\n`
      );
      for (const rule of verdict.triggeredRules) {
        process.stdout.write(`  - [${rule.severity}] ${rule.ruleId}: ${rule.detail}\n`);
      }
      process.stdout.write("\n");
      return verdict.verdict === "BLOCK" ? 2 : 0;
    }

    if (command === "drill") {
      const report = runAdversarialRugDrill();
      if (jsonOutput) {
        process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      } else {
        process.stdout.write(`${formatDrillReport(report)}\n`);
      }
      return report.blockedCount === report.totalVectors && report.controlPassed ? 0 : 1;
    }

    if (command === "mcp") {
      startMcpStdioServer(service);
      return 0;
    }

    if (command === "serve") {
      const portRaw = Number(getFlagValue(rest, "--port") ?? cfg.port);
      const { url } = await startTailGuardHttpServer({
        port: Number.isFinite(portRaw) ? portRaw : cfg.port,
        mode,
      });
      process.stdout.write(`TailGuard Mission Control listening on ${url} (${COINGECKO_ATTRIBUTION})\n`);
      return 0;
    }

    process.stderr.write(`Unknown command: ${command}\n`);
    printHelp();
    return 1;
  } catch (caught) {
    process.stderr.write(`TailGuard CLI error: ${redactSecretsInText(String(caught))}\n`);
    return 1;
  }
}

function isDirectEntrypoint(): boolean {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isDirectEntrypoint()) {
  runCli(process.argv.slice(2)).then((code) => {
    if (code !== 0) process.exitCode = code;
  });
}
