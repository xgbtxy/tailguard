import fs from "node:fs";
import type { Server } from "node:http";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CoinGeckoOnchainClient } from "../src/coingecko/client.js";
import { FIXTURE_MINTS } from "../src/fixtures/solana-longtail.js";
import { TailGuardService } from "../src/guard/engine.js";
import { createTailGuardServer, resolveRepoRoot } from "../src/server.js";
import { SolanaMintInspector } from "../src/solana/inspector.js";
import { COINGECKO_ATTRIBUTION } from "../src/types.js";

describe("TailGuard HTTP API, Solana Actions/Blinks & Zero-XSS UI", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const cfg = { mode: "fixture" as const, tier: "pro" as const, apiKey: null };
    const service = new TailGuardService(
      new CoinGeckoOnchainClient({ config: cfg }),
      new SolanaMintInspector({ config: cfg })
    );
    server = createTailGuardServer(service);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("serves /favicon.ico with 204 and /api/health with CoinGecko attribution", async () => {
    const fav = await fetch(`${baseUrl}/favicon.ico`);
    expect(fav.status).toBe(204);

    const health = await fetch(`${baseUrl}/api/health`);
    expect(health.status).toBe(200);
    const body = (await health.json()) as { ok: boolean; attribution: string };
    expect(body.ok).toBe(true);
    expect(body.attribution).toBe(COINGECKO_ATTRIBUTION);
  });

  it("serves /api/pools, /api/inspect/:mint, /api/guard, and /api/drill cleanly", async () => {
    const poolsRes = await fetch(`${baseUrl}/api/pools?source=trending&mode=fixture&limit=6`);
    expect(poolsRes.status).toBe(200);
    const pools = (await poolsRes.json()) as { poolCount: number; attribution: string };
    expect(pools.poolCount).toBe(6);
    expect(pools.attribution).toBe(COINGECKO_ATTRIBUTION);

    const inspectRes = await fetch(`${baseUrl}/api/inspect/${FIXTURE_MINTS.PYUSD}?mode=fixture`);
    expect(inspectRes.status).toBe(200);
    const audit = (await inspectRes.json()) as { solanaInspection: { program: string }; attribution: string };
    expect(audit.solanaInspection.program).toBe("spl-token-2022");
    expect(audit.attribution).toBe(COINGECKO_ATTRIBUTION);

    const guardRes = await fetch(`${baseUrl}/api/guard`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        inputMint: FIXTURE_MINTS.USDC,
        outputMint: FIXTURE_MINTS.V6_SPOOF_BONK,
        expectedOutputSymbol: "BONK",
        inputAmount: 250,
        quotedOutAmount: 8064500,
        mode: "fixture",
      }),
    });
    expect(guardRes.status).toBe(200);
    const guardBody = (await guardRes.json()) as { verdict: string; allowExecution: boolean; attribution: string };
    expect(guardBody.verdict).toBe("BLOCK");
    expect(guardBody.allowExecution).toBe(false);
    expect(guardBody.attribution).toBe(COINGECKO_ATTRIBUTION);

    const drillRes = await fetch(`${baseUrl}/api/drill`);
    expect(drillRes.status).toBe(200);
    const drillBody = (await drillRes.json()) as { blockedCount: number; score: number };
    expect(drillBody.blockedCount).toBe(6);
    expect(drillBody.score).toBe(100);
  });

  it("exposes spec-compliant Solana Actions / Blinks headers on /actions.json and /api/actions/guard", async () => {
    const manifest = await fetch(`${baseUrl}/actions.json`);
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get("x-action-version")).toBe("2.2");
    expect(manifest.headers.get("access-control-allow-origin")).toBe("*");

    const getBlink = await fetch(`${baseUrl}/api/actions/guard?mint=${FIXTURE_MINTS.V2_RUG_AUTH}&mode=fixture`);
    expect(getBlink.status).toBe(200);
    expect(getBlink.headers.get("x-blockchain-ids")).toContain("solana:");
    const getBody = (await getBlink.json()) as {
      type: string;
      description: string;
      tailguard: { verdict: string; attribution: string };
    };
    expect(getBody.type).toBe("action");
    expect(getBody.description).toContain(COINGECKO_ATTRIBUTION);
    expect(getBody.tailguard.verdict).toBe("BLOCK");

    const postBlink = await fetch(
      `${baseUrl}/api/actions/guard?mint=${FIXTURE_MINTS.V4_BAD_FILL}&mode=fixture&inputAmount=500&quotedOut=855`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ account: "DemoWallet11111111111111111111111111111111" }),
      }
    );
    expect(postBlink.status).toBe(200);
    const postBody = (await postBlink.json()) as { verdict: string; message: string; attribution: string };
    expect(postBody.verdict).toBe("BLOCK");
    expect(postBody.message).toContain(COINGECKO_ATTRIBUTION);
    expect(postBody.attribution).toBe(COINGECKO_ATTRIBUTION);
  });

  it("enforces zero-XSS DOM construction in web/app.js and renders CoinGecko attribution in web/index.html", async () => {
    const htmlRes = await fetch(`${baseUrl}/`);
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain(COINGECKO_ATTRIBUTION);
    expect(htmlRes.headers.get("content-security-policy")).toContain("script-src 'self'");

    const appJsPath = path.join(resolveRepoRoot(), "web", "app.js");
    const appJs = fs.readFileSync(appJsPath, "utf8");
    expect(appJs).not.toMatch(/\.innerHTML\b/);
    expect(appJs).not.toMatch(/\.outerHTML\b/);
    expect(appJs).not.toMatch(/insertAdjacentHTML\b/);
    expect(appJs).not.toMatch(/\beval\s*\(/);
  });
});
