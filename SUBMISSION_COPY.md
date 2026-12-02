# Superteam Earn Submission Copy — TailGuard (`SUBMISSION_COPY.md`)

> Ready-to-paste copy for `https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data`.

---

## Project Name
`TailGuard — Autonomous Solana Long-Tail Risk Scout, Token-2022 Guard & MCP Server`

## One-Line Tagline (`<= 140 chars`)
`Autonomous CoinGecko-powered Solana long-tail pool risk scout, live Token-2022 extension inspector, 4-tool MCP server & pre-trade swap guard.`

## Repository Link
`https://github.com/xgbtxy/tailguard`

## Track
`AI Agents with CoinGecko Data`

## Full Project Description

**TailGuard** is an autonomous, deterministic pre-trade diligence and execution guard built for Solana AI agents trading long-tail DEX pools (*On-chain data provided by CoinGecko*).

Autonomous trading agents on Solana routinely get exploited by zero-sell honeypots, predatory Token-2022 extensions (`permanentDelegate`, high `transferFeeConfig`, custom `transferHook`), concentrated whale cabals, bad-fill quotes diverging from real market liquidity, resurrected dead pools, and lookalike ticker/mint spoofs.

**TailGuard solves both official AI Agent challenges in one zero-mainnet-spend security stack:**

1. **3-Tier CoinGecko Solana Onchain Client (`src/coingecko/client.ts`):**
   - Seamlessly routes across **CoinGecko Analyst/Pro** (`pro-api.coingecko.com/api/v3/onchain` via `x-cg-pro-api-key`), **Keyless/Demo Live** (`api.coingecko.com/api/v3/onchain` with `api.geckoterminal.com/api/v2` fallback), and **Deterministic Offline Fixtures** so judges can test live or offline in seconds with zero setup friction.
   - Ingests `/trending_pools`, `/new_pools`, `/tokens/{mint}?include=top_pools`, `/pools/{pool}/ohlcv/minute`, `/pools/{pool}/trades` (including CoinGecko's native `is_anomalous` flag), and Pro `/tokens/{mint}/top_holders`.
   - Enforces fail-closed credential & tier hygiene: `redactCoinGeckoHeaders()` scrubs keys from every log/error, and keyless Demo runs explicitly surface `UNAVAILABLE_ON_DEMO` (escalating unverified long-tail tokens to `WARN`) instead of silently passing.

2. **Live Read-Only Solana Mainnet SPL & Token-2022 Inspector (`src/solana/inspector.ts`):**
   - Queries Solana Mainnet `getAccountInfo` (`encoding: "jsonParsed"`) with `$0` spend and zero private keys.
   - Extracts `mintAuthority`, `freezeAuthority`, and every security-critical Token-2022 extension (`permanentDelegate`, `transferFeeConfig`, `transferHook`, `mintCloseAuthority`, `confidentialTransferMint`, `metadataPointer`, `tokenMetadata`), while intelligently distinguishing regulated issuers (`PYUSD`, `USDC`) from anonymous rug controls.

3. **Deterministic Pre-Trade Swap Guard, Native 4-Tool MCP Server & Solana Actions/Blinks:**
   - Computes independent CoinGecko expected output and exact `divergenceBps` for any proposed agent swap, emitting deterministic **`ALLOW` | `WARN` | `BLOCK`** policy verdicts.
   - Ships a **native stdio MCP server (`npm run mcp`)** exposing 4 agent tools (`scan_long_tail_pools`, `inspect_solana_token`, `evaluate_swap_guard`, `run_rug_drill`) — all returning `"On-chain data provided by CoinGecko"`.
   - Exposes standards-compliant **Solana Actions / Blinks v2.2** pre-flight guard endpoints (`/actions.json`, `GET/POST /api/actions/guard`) and a **zero-XSS Mission Control Web UI** (`createElement`/`textContent` only, 0 layout/JS/network defects across desktop and mobile).

4. **6-Vector Adversarial Rug & Bad-Fill Drill (`npm run drill` — `6/6 BLOCKED`, `100/100`):**
   - Verifies deterministic blocking across `V1` Honeypot zero-sells, `V2` Active mint/freeze/permanentDelegate + 12% Token-2022 fee, `V3` `84.6%` whale cabal concentration, `V4` `1,450 bps` bad-fill into `$14.2K` thin pool, `V5` `97.1%` drained dead-pool survivorship trap, and `V6` lookalike `BONK` mint spoof — while passing our benign `JUP/USDC` sanity control (`ALLOW`).

**Verification Summary:** `0` TypeScript errors, `31/31` Vitest automated tests passing, `6/6` adversarial drill (`100/100`), live keyless CoinGecko + Solana Mainnet Token-2022 verification (`PYUSD` 8 extensions + live trending Token-2022 pools), zero-XSS desktop+mobile UI audit (`0` defects), MIT license.

*On-chain data provided by CoinGecko.*
