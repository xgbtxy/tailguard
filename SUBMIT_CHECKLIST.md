# Superteam Earn Submission Checklist — TailGuard (`SUBMIT_CHECKLIST.md`)

> **Hackathon:** CoinGecko API × Superteam "Long Tail" Solana Hackathon  
> **Target Track:** **AI Agents with CoinGecko Data** (`https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data`)  
> **Hackathon Hub:** `https://superteam.fun/earn/hackathon/long-tail`  
> **Submission Cutoff:** **`2026-12-15 23:59 UTC`** (`2026-12-16 07:59 Asia/Shanghai`)  
> **Optional Free Analyst API Key Form Cutoff:** **`2026-12-12 23:59 UTC`** (`2026-12-13 07:59 Asia/Shanghai`) — `https://tally.so/r/4arjxO`

---

## Step 1: Pre-Submission Quality & Anti-DQ Gates (All Verified Automated)

- [x] **Standalone Public GitHub Repository:** `https://github.com/xgbtxy/tailguard` (MIT licensed, built Dec 2026, 100% standalone).
- [x] **Zero Committed API Keys (Hard Auto-DQ Rule):** `.env` gitignored, `.env.example` placeholder-only, `redactCoinGeckoHeaders()` + `redactSecretsInText()` enforced & unit-tested, `git log -p` has `0` CoinGecko keys.
- [x] **Mandatory CoinGecko Attribution:** *"On-chain data provided by CoinGecko"* prominently rendered in `README.md`, `assets/featured-banner.png`, Mission Control UI header & every card, CLI outputs, HTTP API responses, Solana Blink responses, and all 4 MCP tools.
- [x] **Build, Automated Tests & Adversarial Drill:**
  - `npm run typecheck && npm run build`: **0 errors**
  - `npm test`: **31/31 PASS** (6 Vitest suites)
  - `npm run drill`: **6/6 BLOCKED (`100/100`)** + benign `JUP` control `ALLOW`
- [x] **Live CoinGecko + Solana Mainnet Verification (`$0` Spend):**
  - `npm run cli -- scan --live --limit 6`: live trending Solana pools + live Solana Mainnet Token-2022 detection
  - `npm run cli -- inspect 2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo --live`: live Mainnet PYUSD 8 Token-2022 extensions
- [x] **Zero-XSS & Desktop/Mobile UI Verification:**
  - Zero `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`eval` sinks in `web/app.js`
  - Headless desktop (`1280×800`) + mobile (`390×844`) UI audit: **0 JS/network/layout/overlap defects**
- [x] **Required Repo Assets & Disclosures:**
  - `README.md` with setup, `.env.example`, How CoinGecko API is used, How Solana is used, and 3 verified dashboard screenshots (`assets/screenshot-*.png`) + featured banner (`assets/featured-banner.png`)
  - `AI_USAGE.md`, `docs/THREAT_MODEL.md`, `DEMO_SCRIPT.md`, `LICENSE` (MIT)

---

## Step 2: Optional Free CoinGecko Analyst Key (Before `2026-12-12 23:59 UTC`)

1. Open `https://tally.so/r/4arjxO` (~2 min) to claim the complimentary hackathon CoinGecko Analyst API key (`500k` calls / `500 RPM` unlocking live `/top_holders` and `/megafilter`).
2. Once issued, test locally by setting `COINGECKO_API_KEY=<your_key>` and `COINGECKO_API_TIER=pro` in your **gitignored** `.env` (NEVER commit `.env`).
3. Note: TailGuard already runs live out-of-the-box without a key via keyless CoinGecko/GeckoTerminal mode and fails closed (`UNAVAILABLE_ON_DEMO`) on Pro-only `/top_holders`.

---

## Step 3: Upload Video & Submit on Superteam Earn (Before `2026-12-15 23:59 UTC`)

1. Upload the recorded `1920×1080` H.264/AAC narrated demo video (`<= 2m55s`) to YouTube (Unlisted or Public) or Loom and copy the video link.
2. Open `https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data` and sign in with your Superteam Earn account + Solana USDC payout wallet.
3. Paste the exact fields from [`SUBMISSION_COPY.md`](SUBMISSION_COPY.md):
   - **Project Title:** `TailGuard — Autonomous Solana Long-Tail Risk Scout, Token-2022 Guard & MCP Server`
   - **GitHub Repository URL:** `https://github.com/xgbtxy/tailguard`
   - **Demo Video URL:** `<Your YouTube / Loom link>`
   - **Track:** `AI Agents with CoinGecko Data`
   - **CoinGecko Attribution Check:** Confirmed prominent *"On-chain data provided by CoinGecko"* across UI, CLI, MCP, Blinks, Banner, and README.
4. Click **Submit** and save the Superteam Earn submission confirmation URL.
