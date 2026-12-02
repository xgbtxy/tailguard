import { describe, expect, it } from "vitest";
import { CoinGeckoOnchainClient } from "../src/coingecko/client.js";
import { FIXTURE_MINTS } from "../src/fixtures/solana-longtail.js";
import { TailGuardService } from "../src/guard/engine.js";
import { handleMcpMessage, MCP_TOOLS } from "../src/mcp/server.js";
import { SolanaMintInspector } from "../src/solana/inspector.js";
import { COINGECKO_ATTRIBUTION } from "../src/types.js";

function makeFixtureService(): TailGuardService {
  const cfg = { mode: "fixture" as const, tier: "pro" as const, apiKey: null };
  return new TailGuardService(
    new CoinGeckoOnchainClient({ config: cfg }),
    new SolanaMintInspector({ config: cfg })
  );
}

describe("TailGuard Native MCP Stdio Server", () => {
  it("handles initialize and tools/list exposing all 4 tools with CoinGecko attribution", async () => {
    const service = makeFixtureService();
    const init = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "initialize" }, service);
    expect(init?.result).toMatchObject({
      serverInfo: { name: "tailguard-mcp", attribution: COINGECKO_ATTRIBUTION },
    });

    const listed = await handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, service);
    const tools = (listed?.result as { tools: typeof MCP_TOOLS }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      "scan_long_tail_pools",
      "inspect_solana_token",
      "evaluate_swap_guard",
      "run_rug_drill",
    ]);
  });

  it("executes scan_long_tail_pools tool with attribution", async () => {
    const service = makeFixtureService();
    const res = await handleMcpMessage(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "scan_long_tail_pools", arguments: { source: "trending", limit: 4, mode: "fixture" } },
      },
      service
    );
    const structured = (res?.result as { structuredContent: { poolCount: number; attribution: string } }).structuredContent;
    expect(structured.poolCount).toBe(4);
    expect(structured.attribution).toBe(COINGECKO_ATTRIBUTION);
  });

  it("executes inspect_solana_token tool and detects Token-2022 rug authorities", async () => {
    const service = makeFixtureService();
    const res = await handleMcpMessage(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "inspect_solana_token", arguments: { mint: FIXTURE_MINTS.V2_RUG_AUTH, mode: "fixture" } },
      },
      service
    );
    const structured = (
      res?.result as {
        structuredContent: {
          risk: { verdict: string };
          solanaInspection: { program: string; permanentDelegate: string };
          attribution: string;
        };
      }
    ).structuredContent;

    expect(structured.risk.verdict).toBe("BLOCK");
    expect(structured.solanaInspection.program).toBe("spl-token-2022");
    expect(structured.solanaInspection.permanentDelegate).toBeTruthy();
    expect(structured.attribution).toBe(COINGECKO_ATTRIBUTION);
  });

  it("executes evaluate_swap_guard tool for both BLOCK (V4 bad-fill) and ALLOW (benign JUP)", async () => {
    const service = makeFixtureService();
    const blocked = await handleMcpMessage(
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "evaluate_swap_guard",
          arguments: {
            inputMint: FIXTURE_MINTS.USDC,
            outputMint: FIXTURE_MINTS.V4_BAD_FILL,
            inputAmount: 500,
            quotedOutAmount: 855,
            mode: "fixture",
          },
        },
      },
      service
    );
    const blockedPayload = (blocked?.result as { structuredContent: { verdict: string; divergenceBps: number; attribution: string } }).structuredContent;
    expect(blockedPayload.verdict).toBe("BLOCK");
    expect(blockedPayload.divergenceBps).toBeGreaterThan(800);
    expect(blockedPayload.attribution).toBe(COINGECKO_ATTRIBUTION);

    const allowed = await handleMcpMessage(
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "evaluate_swap_guard",
          arguments: {
            inputMint: FIXTURE_MINTS.USDC,
            outputMint: FIXTURE_MINTS.JUP,
            inputAmount: 250,
            quotedOutAmount: 293.6,
            expectedOutputSymbol: "JUP",
            mode: "fixture",
          },
        },
      },
      service
    );
    const allowedPayload = (allowed?.result as { structuredContent: { verdict: string; allowExecution: boolean } }).structuredContent;
    expect(allowedPayload.verdict).toBe("ALLOW");
    expect(allowedPayload.allowExecution).toBe(true);
  });

  it("executes run_rug_drill and handles unknown tools / invalid parameters gracefully", async () => {
    const service = makeFixtureService();
    const drill = await handleMcpMessage(
      { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "run_rug_drill", arguments: {} } },
      service
    );
    const drillData = (drill?.result as { structuredContent: { blockedCount: number; score: number; attribution: string } }).structuredContent;
    expect(drillData.blockedCount).toBe(6);
    expect(drillData.score).toBe(100);
    expect(drillData.attribution).toBe(COINGECKO_ATTRIBUTION);

    const badArg = await handleMcpMessage(
      { jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "inspect_solana_token", arguments: {} } },
      service
    );
    expect((badArg?.result as { isError: boolean }).isError).toBe(true);

    const unknownTool = await handleMcpMessage(
      { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "does_not_exist", arguments: {} } },
      service
    );
    expect(unknownTool?.error?.code).toBe(-32601);
  });
});
