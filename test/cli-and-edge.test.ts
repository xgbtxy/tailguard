import { describe, expect, it, vi } from "vitest";
import {
  parseCoinGeckoTokenResponse,
  parseCoinGeckoTopHoldersResponse,
} from "../src/coingecko/client.js";
import { runCli } from "../src/cli.js";
import { getBootstrapStatus, loadConfig } from "../src/config.js";
import { FIXTURE_MINTS } from "../src/fixtures/solana-longtail.js";
import { COINGECKO_ATTRIBUTION } from "../src/types.js";

describe("CLI, Config & Extended CoinGecko Parsers", () => {
  it("loads config defaults safely and reports bootstrap status with CoinGecko attribution", () => {
    const cfg = loadConfig({});
    expect(cfg.mode).toBe("fixture");
    expect(cfg.tier).toBe("pro");
    expect(cfg.apiKey).toBeNull();
    expect(cfg.port).toBe(3088);

    const status = getBootstrapStatus({ COINGECKO_MODE: "live", COINGECKO_API_TIER: "demo" });
    expect(status.mode).toBe("live");
    expect(status.tier).toBe("demo");
    expect(status.attribution).toBe(COINGECKO_ATTRIBUTION);
  });

  it("parses CoinGecko /tokens/{mint}?include=top_pools selecting deepest pool reserve", () => {
    const doc = {
      data: {
        id: "solana_TestMint11111111111111111111111111111111",
        type: "token",
        attributes: {
          address: "TestMint11111111111111111111111111111111",
          name: "Test Token",
          symbol: "TEST",
          decimals: 6,
          price_usd: "0.125",
          fdv_usd: "12500000",
          market_cap_usd: null,
          total_reserve_in_usd: "410000",
          volume_usd: { h24: "890000" },
          launchpad_details: { completed: true },
        },
      },
      included: [
        {
          id: "solana_PoolSmall",
          type: "pool",
          attributes: { address: "PoolSmall", reserve_in_usd: "15000" },
        },
        {
          id: "solana_PoolDeep",
          type: "pool",
          attributes: { address: "PoolDeep", reserve_in_usd: "395000" },
        },
      ],
    };

    const parsed = parseCoinGeckoTokenResponse(
      doc,
      "TestMint11111111111111111111111111111111",
      "coingecko-public",
      "/tokens/TestMint"
    );
    expect(parsed.symbol).toBe("TEST");
    expect(parsed.priceUsd).toBe(0.125);
    expect(parsed.marketCapUsd).toBeNull();
    expect(parsed.launchpadGraduated).toBe(true);
    expect(parsed.topPoolAddress).toBe("PoolDeep");
    expect(parsed.topPoolReserveUsd).toBe(395000);
    expect(parsed.attribution).toBe(COINGECKO_ATTRIBUTION);
  });

  it("parses CoinGecko Pro /top_holders excluding DEX LP vaults from non-LP concentration", () => {
    const doc = {
      data: {
        id: "holders",
        type: "top_holders",
        attributes: {
          holders: [
            { address: "RaydiumVault1", percentage: "25.0", label: "Raydium Liquidity Pool" },
            { address: "Whale1", percentage: "42.5", label: "Deployer" },
            { address: "Whale2", percentage: "33.0", label: null },
          ],
        },
      },
    };
    const parsed = parseCoinGeckoTopHoldersResponse(doc, "MintX", "coingecko-pro", "/top_holders");
    expect(parsed.status).toBe("VERIFIED");
    expect(parsed.top10NonLpPct).toBeCloseTo(75.5, 1);
    expect(parsed.holders[0].isLiquidityPool).toBe(true);
    expect(parsed.holders[1].isLiquidityPool).toBe(false);
  });

  it("runs CLI drill, scan, inspect, and guard commands with accurate exit codes", async () => {
    const spy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      const drillCode = await runCli(["drill", "--json"]);
      expect(drillCode).toBe(0);

      const scanCode = await runCli(["scan", "--fixture", "--limit", "3", "--json"]);
      expect(scanCode).toBe(0);

      const inspectCode = await runCli(["inspect", FIXTURE_MINTS.PYUSD, "--fixture", "--json"]);
      expect(inspectCode).toBe(0);

      const allowCode = await runCli([
        "guard",
        "--fixture",
        "--output-mint",
        FIXTURE_MINTS.JUP,
        "--in-amount",
        "250",
        "--quoted-out",
        "293.6",
        "--symbol",
        "JUP",
        "--json",
      ]);
      expect(allowCode).toBe(0);

      const blockCode = await runCli([
        "guard",
        "--fixture",
        "--output-mint",
        FIXTURE_MINTS.V4_BAD_FILL,
        "--in-amount",
        "500",
        "--quoted-out",
        "855",
        "--json",
      ]);
      expect(blockCode).toBe(2);
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
