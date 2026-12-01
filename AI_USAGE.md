# AI Usage Disclosure (`AI_USAGE.md`)

`TailGuard` is an AI-assisted open-source tool built for the **CoinGecko API × Superteam "Long Tail" Solana Hackathon** (*AI Agents with CoinGecko Data* track).

---

## 1. Where AI Tools Assisted

- **Architecture & Spec Design:** Synthesizing CoinGecko Onchain v3 Solana endpoints (`megafilter`, `/top_holders`, `/ohlcv`, `/trades`, `/tokens/{mint}/info`) with read-only SPL / Token-2022 mint inspection into a unified risk scout, MCP server, and Solana Actions pre-flight guard.
- **Scaffolding & Verification:** Generating TypeScript modules, deterministic Vitest unit/drill suites, documentation (`README.md`, `docs/THREAT_MODEL.md`, `DEMO_SCRIPT.md`), and visual banner assets (`assets/featured-banner.png`).

---

## 2. Deterministic Grounding (Zero Hallucinated Verdicts)

`TailGuard` answers *"Does it act reliably on its own, and are its answers grounded in data?"* by keeping all risk scoring and trade-blocking logic **100% deterministic**:

1. **Deterministic Risk & Policy Engine:** Every `ALLOW` / `WARN` / `BLOCK` verdict is computed strictly from live CoinGecko Solana Onchain v3 responses (or explicit offline fixture schemas) plus live read-only Solana RPC mint accounts — never from unconstrained LLM intuition.
2. **Fail-Closed Credential & Tier Safety:** API keys are scrubbed from all logs/errors via `redactCoinGeckoHeaders()`, never committed to git, and missing Pro-tier checks degrade explicitly (`UNAVAILABLE_ON_DEMO`) instead of silently passing.
3. **Mandatory Data Provenance:** Every UI card, CLI response, and MCP tool payload includes exact endpoint provenance and *"On-chain data provided by CoinGecko"* attribution.
