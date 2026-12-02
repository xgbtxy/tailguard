import { describe, expect, it } from "vitest";
import {
  CoinGeckoOnchainClient,
  parseCoinGeckoOhlcvResponse,
  parseCoinGeckoPoolsResponse,
  parseCoinGeckoTradesResponse,
  parseNumericString,
  stripSolanaPrefix,
} from "../src/coingecko/client.js";
import { redactCoinGeckoHeaders, redactSecretsInText } from "../src/config.js";
import { COINGECKO_ATTRIBUTION } from "../src/types.js";

describe("CoinGecko Onchain Client & Parsers", () => {
  it("strips solana_ prefix and parses JSON-string numbers safely", () => {
    expect(stripSolanaPrefix("solana_2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM")).toBe(
      "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM"
    );
    expect(stripSolanaPrefix("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v")).toBe(
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
    );
    expect(parseNumericString("546530.3031")).toBeCloseTo(546530.3031, 4);
    expect(parseNumericString("-4.504")).toBeCloseTo(-4.504, 3);
    expect(parseNumericString(null)).toBeNull();
    expect(parseNumericString("")).toBeNull();
    expect(parseNumericString("not-a-number")).toBeNull();
  });

  it("parses CoinGecko Onchain JSON:API trending_pools payload with string prices & nullable market_cap", () => {
    const mockDoc = {
      data: [
        {
          id: "solana_PoolAddr111111111111111111111111111111111",
          type: "pool",
          attributes: {
            address: "PoolAddr111111111111111111111111111111111",
            name: "NOVA / SOL",
            base_token_price_usd: "0.0142",
            quote_token_price_usd: "72.35",
            reserve_in_usd: "546530.3031",
            fdv_usd: "14200000.0",
            market_cap_usd: null,
            pool_created_at: "2026-12-01T23:00:00Z",
            price_change_percentage: { h1: "-4.504", h24: "18.4" },
            volume_usd: { h1: "92300.5", h24: "1290400.25" },
            transactions: {
              h1: { buys: 88, sells: 74, buyers: 65, sellers: 59, unique_traders: 114 },
              h24: { buys: 1420, sells: 1290, buyers: 810, sellers: 770, unique_traders: 1320 },
            },
          },
          relationships: {
            base_token: { data: { id: "solana_2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM", type: "token" } },
            quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112", type: "token" } },
            dex: { data: { id: "pumpswap", type: "dex" } },
          },
        },
      ],
      included: [
        {
          id: "solana_2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",
          type: "token",
          attributes: {
            address: "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",
            name: "Nova LongTail",
            symbol: "NOVA",
            coingecko_coin_id: null,
          },
        },
        {
          id: "pumpswap",
          type: "dex",
          attributes: { name: "PumpSwap" },
        },
      ],
    };

    const pools = parseCoinGeckoPoolsResponse(
      mockDoc,
      "coingecko-public",
      "/onchain/networks/solana/trending_pools",
      Date.parse("2026-12-02T00:00:00Z")
    );

    expect(pools).toHaveLength(1);
    expect(pools[0].baseTokenMint).toBe("2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM");
    expect(pools[0].quoteTokenMint).toBe("So11111111111111111111111111111111111111112");
    expect(pools[0].baseTokenPriceUsd).toBeCloseTo(0.0142, 6);
    expect(pools[0].reserveUsd).toBeCloseTo(546530.3031, 4);
    expect(pools[0].marketCapUsd).toBeNull();
    expect(pools[0].dex).toBe("pumpswap");
    expect(pools[0].poolAgeMinutes).toBe(60);
    expect(pools[0].txns24h.uniqueTraders).toBe(1320);
  });

  it("parses CoinGecko /trades including native is_anomalous flag and sell ratio", () => {
    const tradesDoc = {
      data: [
        {
          id: "t1",
          type: "trade",
          attributes: {
            tx_hash: "sig1",
            block_timestamp: "2026-12-02T00:01:00Z",
            kind: "buy",
            tx_from_address: "walletA",
            volume_in_usd: "450.25",
            price_to_in_usd: "0.0042",
            is_anomalous: true,
          },
        },
        {
          id: "t2",
          type: "trade",
          attributes: {
            tx_hash: "sig2",
            block_timestamp: "2026-12-02T00:02:00Z",
            kind: "buy",
            tx_from_address: "walletB",
            volume_in_usd: "310.00",
            price_to_in_usd: "0.0043",
            is_anomalous: false,
          },
        },
        {
          id: "t3",
          type: "trade",
          attributes: {
            tx_hash: "sig3",
            block_timestamp: "2026-12-02T00:03:00Z",
            kind: "sell",
            tx_from_address: "walletA",
            volume_in_usd: "125.00",
            price_to_in_usd: "0.0041",
            is_anomalous: true,
          },
        },
      ],
    };

    const summary = parseCoinGeckoTradesResponse(
      tradesDoc,
      "Pool1",
      "coingecko-public",
      "/onchain/networks/solana/pools/Pool1/trades"
    );
    expect(summary.totalTrades).toBe(3);
    expect(summary.buyCount).toBe(2);
    expect(summary.sellCount).toBe(1);
    expect(summary.uniqueTraders).toBe(2);
    expect(summary.anomalousCount).toBe(2);
    expect(summary.anomalousRatio).toBeCloseTo(0.6667, 3);
    expect(summary.attribution).toBe(COINGECKO_ATTRIBUTION);
  });

  it("parses numeric OHLCV 6-tuples and computes drawdown percentage", () => {
    const ohlcvDoc = {
      data: {
        id: "ohlcv",
        type: "ohlcv",
        attributes: {
          ohlcv_list: [
            [1764000000, 1.0, 2.0, 0.9, 1.8, 50000],
            [1764000300, 1.8, 1.9, 0.1, 0.1, 1200],
          ],
        },
      },
    };
    const parsed = parseCoinGeckoOhlcvResponse(ohlcvDoc, "PoolX", "coingecko-public", "/ohlcv");
    expect(parsed.candles).toHaveLength(2);
    expect(parsed.peakCloseUsd).toBe(2.0);
    expect(parsed.latestCloseUsd).toBe(0.1);
    expect(parsed.drawdownPct).toBe(95);
    expect(parsed.totalVolumeUsd).toBe(51200);
  });

  it("routes Pro key to pro-api.coingecko.com and falls back cleanly on 429", async () => {
    const seenRequests: Array<{ url: string; headers: Record<string, string> }> = [];
    const fakeKey = ["CG", "TestFakeProKey1234567890"].join("-");

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenRequests.push({ url, headers });
      if (url.startsWith("https://pro-api.coingecko.com")) {
        return new Response(JSON.stringify({ status: { error_code: 429 } }), { status: 429 });
      }
      if (url.startsWith("https://api.coingecko.com")) {
        return new Response(JSON.stringify({ data: [], included: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ data: [], included: [] }), { status: 200 });
    };

    const client = new CoinGeckoOnchainClient({
      config: { mode: "live", tier: "pro", apiKey: fakeKey },
      fetchImpl: mockFetch,
    });

    const result = await client.getTrendingPools(5, "live");
    expect(seenRequests[0].url).toContain("https://pro-api.coingecko.com/api/v3/onchain");
    expect(seenRequests[0].headers["x-cg-pro-api-key"]).toBe(fakeKey);
    expect(seenRequests[1].url).toContain("https://api.coingecko.com/api/v3/onchain");
    expect(result.dataSource).toBe("coingecko-public");
    expect(result.attribution).toBe(COINGECKO_ATTRIBUTION);
  });

  it("degrades /top_holders fail-closed as UNAVAILABLE_ON_DEMO when keyless or Pro returns 401", async () => {
    const keylessClient = new CoinGeckoOnchainClient({
      config: { mode: "live", tier: "demo", apiKey: null },
    });
    const keylessRes = await keylessClient.getTokenTopHolders("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", "live");
    expect(keylessRes.status).toBe("UNAVAILABLE_ON_DEMO");
    expect(keylessRes.top10NonLpPct).toBeNull();

    const fakeKey = ["CG", "UnauthorizedTestKey99999"].join("-");
    const pro401Client = new CoinGeckoOnchainClient({
      config: { mode: "live", tier: "pro", apiKey: fakeKey },
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ status: { error_code: 10002, error_message: `API Key Missing ${fakeKey}` } }),
          { status: 401 }
        ),
    });
    const pro401Res = await pro401Client.getTokenTopHolders("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", "live");
    expect(pro401Res.status).toBe("UNAVAILABLE_ON_DEMO");
    expect(JSON.stringify(pro401Res)).not.toContain(fakeKey);
  });

  it("never leaks CoinGecko API keys in headers, error traces, or fallback reasons", async () => {
    const secretKey = ["CG", "SuperSecretLiveKeyABCDEF123"].join("-");
    const redactedHeaders = redactCoinGeckoHeaders({
      "x-cg-pro-api-key": secretKey,
      "x-cg-demo-api-key": secretKey,
      Authorization: `Bearer ${secretKey}`,
      accept: "application/json",
    });

    expect(redactedHeaders["x-cg-pro-api-key"]).toBe("[REDACTED]");
    expect(redactedHeaders["x-cg-demo-api-key"]).toBe("[REDACTED]");
    expect(redactedHeaders.Authorization).toBe("[REDACTED]");
    expect(redactedHeaders.accept).toBe("application/json");

    expect(redactSecretsInText(`Failed with x-cg-pro-api-key: ${secretKey}`, [secretKey])).not.toContain(secretKey);

    const failingClient = new CoinGeckoOnchainClient({
      config: { mode: "live", tier: "pro", apiKey: secretKey },
      fetchImpl: async () => {
        throw new Error(`Upstream rejected ${secretKey} on pro-api`);
      },
    });
    const res = await failingClient.getTrendingPools(3, "live");
    expect(res.dataSource).toBe("fixture");
    expect(res.fallbackReason).toBeDefined();
    expect(res.fallbackReason).not.toContain(secretKey);
    expect(res.fallbackReason).not.toMatch(/CG-[A-Za-z0-9_-]{8,}/);
  });
});
