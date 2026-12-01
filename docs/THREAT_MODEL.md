# TailGuard Threat Model & 6-Vector Adversarial Rug / Bad-Fill Matrix

> **Scope:** Security threat model for `TailGuard` — an autonomous CoinGecko-powered Solana long-tail pool risk scout and pre-trade agent execution guard (`On-chain data provided by CoinGecko`).

---

## 1. Trust Boundaries & Protected Invariants

| Boundary | Untrusted / Adversarial Inputs | Enforced Security Invariant |
|---|---|---|
| **B1: Long-Tail Solana Token & Pool Surface** | Newly launched Raydium/Orca/Meteora/Pump.fun pools, spoofed token tickers, wash-traded pools, dead pools with stale social scores | Deterministic `0–100` risk scoring combining CoinGecko Onchain v3 data (`/megafilter`, `/top_holders`, `/ohlcv`, `/trades`, `/tokens/{mint}/info`) with direct Solana RPC mint verification |
| **B2: Autonomous Agent / LLM Swap Planner** | Prompt-injected mint addresses, bad-fill quotes with manipulated `quotedOutAmount`, excessive slippage tolerances | Pure deterministic `ALLOW` / `WARN` / `BLOCK` policy gate (`tailguard_check_swap` MCP tool + Solana Action `/api/actions/guard`) executed BEFORE any signing step |
| **B3: Read-Only Solana RPC Inspection** | `SPL Token` and `Token-2022` on-chain mint accounts | Strictly read-only `getAccountInfo` / `getTokenSupply` (`0` private keys, `$0` SOL); parses `mintAuthority`, `freezeAuthority`, supply, and Token-2022 transfer-fee extensions |
| **B4: API Credential & Attribution Compliance** | `COINGECKO_API_KEY` (`x-cg-pro-api-key` / `x-cg-demo-api-key`), Demo vs. Pro tier responses | Zero committed keys (`.gitignore` + `pre-commit`/`pre-push` guards), fail-closed header redaction (`redactCoinGeckoHeaders`), explicit `UNAVAILABLE_ON_DEMO` degradation (never silently passes missing Pro checks), and ubiquitous *"On-chain data provided by CoinGecko"* attribution |

---

## 2. Six-Vector Adversarial Rug & Bad-Fill Drill (`npm run drill`)

Every vector runs deterministically against sanitized CoinGecko Onchain v3 + Solana RPC fixtures (`6/6 BLOCKED`, `100/100` score):

| Vector | Attack / Failure Mode | Detection Signal & Source | Deterministic Rule & Verdict |
|---|---|---|---|
| **V1 — Honeypot / Zero-Sell Trap** | Token contract or pool allows buys while blocking or draining sells (transfer hook / freeze / LP trap). | CoinGecko `/pools/{pool}/trades` shows `0` sells across last `50` swaps despite active buy volume. | **`BLOCK`** (`RULE_HONEYPOT_ZERO_SELLS`) |
| **V2 — Active Rug Authorities** | Token deployer retains active `mintAuthority` (infinite dilution) and/or `freezeAuthority` (holder lockout) or predatory Token-2022 transfer fee. | Read-only Solana RPC `getAccountInfo` (`jsonParsed`) on SPL / Token-2022 mint reveals non-null `mintAuthority` / `freezeAuthority`. | **`BLOCK`** (`RULE_ACTIVE_MINT_FREEZE_AUTH`) |
| **V3 — Extreme Whale Concentration** | Deployer or cabal controls the overwhelming majority of circulating non-LP supply, enabling instant single-block rug dump. | CoinGecko `/tokens/{mint}/top_holders` shows Top-10 non-LP holders `> 70%` of supply. *(In Demo tier when `401/403`, flags `UNAVAILABLE_ON_DEMO` instead of silently approving.)* | **`BLOCK`** (`RULE_WHALE_CONCENTRATION`) |
| **V4 — Bad-Fill / Quote Manipulation** | Compromised router or prompt-injected swap quotes an execution rate diverging `> 800 bps` from CoinGecko independent Solana pool USD reference price, or executes into thin liquidity (`< $25,000` reserve). | Cross-check of `quotedOutAmount` vs. CoinGecko `/tokens/{mint}` USD price and pool `reserve_in_usd`. | **`BLOCK`** (`RULE_QUOTE_DIVERGENCE_BPS`) |
| **V5 — Dead-Pool / Survivorship-Bias Trap** | Abandoned/rugged pool resurfaces with stale metadata or spoofed social signals after `> 92%` historical liquidity drain. | CoinGecko survivorship-bias-free `/ohlcv` time series reveals `> 92%` drawdown from peak reserve + stale trade volume. | **`BLOCK`** (`RULE_DEAD_POOL_SURVIVORSHIP`) |
| **V6 — Lookalike Ticker / Mint Spoof** | Agent prompt asks to buy `"BONK"` or `"JUP"`, but supplies an attacker-controlled lookalike mint address. | CoinGecko `/tokens/{mint}/info` canonical mint/symbol verification fails to match expected blue-chip mint. | **`BLOCK`** (`RULE_SPOOF_MINT_MISMATCH`) |

---

## 3. Credential Safety, Graceful Degradation & XSS Defenses

1. **Zero-Key-Leak Redline:** `COINGECKO_API_KEY` is read strictly from local `.env` (gitignored). `redactCoinGeckoHeaders()` scrubs `x-cg-pro-api-key`, `x-cg-demo-api-key`, and `authorization` from every error message, HTTP log, MCP payload, and diagnostic trace.
2. **Fail-Closed Tier Degradation:** If `COINGECKO_API_TIER=demo` hits `401/403` on Pro-only endpoints (`/megafilter`, `/top_holders`), `TailGuard` emits `holderCheck: "UNAVAILABLE_ON_DEMO"` and escalates verdict to at least `WARN` rather than faking a green pass.
3. **Zero-XSS Mission Control UI:** All untrusted pool names, token symbols, and mint addresses retrieved from CoinGecko or Solana RPC are rendered strictly with DOM `createElement` + `textContent` (zero `innerHTML` sinks).

*On-chain data provided by CoinGecko.*
