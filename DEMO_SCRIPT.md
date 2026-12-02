# TailGuard — 2m35s Hackathon Demo Script (`DEMO_SCRIPT.md`)

> **Target Track:** CoinGecko API × Superteam "Long Tail" Solana Hackathon (*AI Agents with CoinGecko Data*)  
> **Format:** `1920×1080`, `30 fps`, H.264/AAC English narration, strictly `<= 2m55s`  
> **Mandatory Attribution:** *On-chain data provided by CoinGecko* rendered across every slide and UI panel.

---

## Scene-by-Scene Breakdown

### Scene 1 — Problem & Architecture Overview (`0:00 – 0:26`)
- **Visual:** `TailGuard` 1280×640 featured banner (`assets/featured-banner.png`) + 4 architecture cards (CoinGecko 3-Tier Long-Tail Scout, `$0` Solana Mainnet Token-2022 Inspector, Deterministic Pre-Trade Swap Guard + 4-Tool MCP, 6-Vector Adversarial Rug Drill + Solana Blinks).
- **Narration:**
  > "Hi, I'm presenting TailGuard — an autonomous Solana long-tail pool risk scout, Token-2022 extension inspector, and pre-trade agent swap guard powered by the CoinGecko Onchain API. Autonomous Solana trading agents face honeypot traps, predatory Token-2022 permanent delegates, bad-fill quotes, and spoofed tickers. TailGuard answers one question deterministically: can an agent trust this long-tail Solana swap before signing?"

### Scene 2 — Live CoinGecko Solana Pools Scanner + Mainnet Token-2022 Detection (`0:26 – 1:02`)
- **Visual:** TailGuard Mission Control live at `http://127.0.0.1:8792/?mode=live`.
  1. Shows live CoinGecko Solana **Trending Pools** (`PumpSwap`, `Meteora`, `Raydium`) with real `spl-token-2022` badges (`metadataPointer, tokenMetadata`) fetched live via read-only Solana Mainnet `getAccountInfo (jsonParsed)`.
  2. Switches feed selector to **New Pools**, displaying fail-closed `UNAVAILABLE_ON_DEMO` tier status when running keyless (never silently approves unverified long-tail tokens).
- **Narration:**
  > "Here is TailGuard Mission Control running live with zero mainnet spend and zero API key leaks. On-chain data is provided by CoinGecko across Solana trending and newly created DEX pools on PumpSwap, Meteora, Raydium, and Orca. Every discovered pool is automatically cross-checked against live Solana Mainnet RPC via jsonParsed getAccountInfo — revealing real Token-2022 mints on the spot, while fail-closed tier handling flags top-holder checks as unavailable on demo instead of silently approving."

### Scene 3 — Live Solana Mainnet Token-2022 Inspector & Pre-Trade Swap Guard (`1:02 – 1:42`)
- **Visual:** Side-by-side Inspector & Swap Guard panels.
  1. Left panel shows live Solana Mainnet **PYUSD** (`2b1kV6Dk...`) decoding all 8 Token-2022 extensions (`mintCloseAuthority`, `permanentDelegate`, `transferFeeConfig`, `confidentialTransferMint`, `confidentialTransferFeeConfig`, `transferHook`, `metadataPointer`, `tokenMetadata`) with regulated-issuer `ALLOW` policy; right panel shows clean `JUP` swap (`ALLOW`, `18 bps` divergence).
  2. Clicks **`V4 Bad-Fill (>800 bps)`** -> instant **`BLOCK`** (`1,450 bps` divergence vs CoinGecko independent reference price + `$14.2K` thin pool liquidity).
  3. Clicks **`V2 Rug Auth`** (Token-2022 `permanentDelegate` + `1200 bps` predatory transfer fee -> **`BLOCK`**) and **`V6 BONK Spoof`** -> instant **`BLOCK`** (`RULE_SPOOF_MINT_MISMATCH`).
- **Narration:**
  > "Moving to the Token-2022 Inspector and Pre-Trade Swap Guard. Live on Solana Mainnet, TailGuard decodes all eight Token-2022 extensions on PayPal USD — including permanentDelegate, transferFeeConfig, transferHook, mintCloseAuthority, and confidentialTransferMint — while distinguishing regulated issuers from anonymous rug authorities. On the right, Swap Guard approves a fair Jupiter swap, hard-blocks a one-thousand-four-hundred-fifty basis-point bad-fill quote into thin liquidity, and catches a lookalike BONK mint spoof instantly."

### Scene 4 — 6-Vector Adversarial Rug Drill, Solana Blinks & 4-Tool MCP Server (`1:42 – 2:14`)
- **Visual:** Clicks **`Re-Run Drill`** -> displays `6/6 ADVERSARIAL VECTORS BLOCKED · SCORE 100/100` (`V1`–`V6`) + benign `C0` `JUP/USDC` control (`ALLOW`). Clicks **`Test /api/actions/guard`** -> shows live Solana Actions v2.2 Blink pre-flight payload alongside the 4 native MCP stdio tools (`scan_long_tail_pools`, `inspect_solana_token`, `evaluate_swap_guard`, `run_rug_drill`).
- **Narration:**
  > "Below, our deterministic Six-Vector Adversarial Rug and Bad-Fill Drill replays honeypots, active rug authorities, eighty-four percent whale cabals, severe bad-fills, ninety-seven percent drained dead pools, and ticker spoofs — blocking six of six for a perfect one hundred score while allowing our benign Jupiter sanity control. On the right, TailGuard exposes a zero-gas Solana Actions Blink pre-flight endpoint and a native four-tool stdio MCP server for AI agents."

### Scene 5 — Automated Proof Pack & Closing (`2:14 – 2:35`)
- **Visual:** Proof summary slide: `0` TypeScript errors, `31/31` Vitest tests PASS, `6/6` Drill (`100/100`), `0` Desktop+Mobile UI/network/XSS defects, live Solana + CoinGecko proof, MIT license, `github.com/xgbtxy/tailguard`, and prominent *"On-chain data provided by CoinGecko"*.
- **Narration:**
  > "TailGuard is MIT-licensed, zero-XSS verified across desktop and mobile, and backed by thirty-one passing automated tests, six of six drill blocks, and zero-leak secret redaction. Clone github dot com slash xgbtxy slash tailguard to run the CLI, MCP server, or Mission Control locally in seconds. On-chain data provided by CoinGecko. Thank you!"
