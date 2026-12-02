import fs from "node:fs";
import path from "node:path";
import {
  COINGECKO_ATTRIBUTION,
  TAILGUARD_VERSION,
  type CoinGeckoTier,
  type TailGuardBootstrapStatus,
  type TailGuardConfig,
  type TailGuardMode,
} from "./types.js";

const SENSITIVE_HEADER_KEYS = new Set([
  "x-cg-pro-api-key",
  "x-cg-demo-api-key",
  "authorization",
  "proxy-authorization",
  "x-api-key",
]);

const DEFAULT_SOLANA_RPC = "https://api.mainnet-beta.solana.com";
const DEFAULT_PORT = 3088;
const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * Loads key=value pairs from a local .env file without overriding already-set process.env values.
 */
export function loadLocalDotEnv(cwd: string = process.cwd()): Record<string, string> {
  const loaded: Record<string, string> = {};
  const envPath = path.join(cwd, ".env");
  if (!fs.existsSync(envPath)) return loaded;
  try {
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      loaded[key] = val;
    }
  } catch {
    // Ignore unreadable .env files and fall back cleanly to process.env
  }
  return loaded;
}

/**
 * Strips CoinGecko API key headers before logging, UI rendering, or error serialization.
 */
export function redactCoinGeckoHeaders(
  headers: Readonly<Record<string, string | undefined>>
): Record<string, string> {
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    sanitized[key] =
      SENSITIVE_HEADER_KEYS.has(lower) || lower.includes("api-key") || lower.includes("token")
        ? "[REDACTED]"
        : value;
  }
  return sanitized;
}

/**
 * Fail-closed scrubber ensuring CoinGecko keys (`CG-...`) or explicit secret strings never leak
 * into errors, logs, MCP outputs, or UI banners.
 */
export function redactSecretsInText(input: string, extraSecrets: readonly (string | null | undefined)[] = []): string {
  let out = input;
  for (const secret of extraSecrets) {
    if (secret && secret.length >= 6) {
      out = out.split(secret).join("[REDACTED]");
    }
  }
  // Scrub CoinGecko API keys (CG-xxxx) and header query params
  out = out.replace(/\bCG-[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_CG_KEY]");
  out = out.replace(/(x-cg-(?:pro|demo)-api-key\s*[:=]\s*)([^\s,;'"&]+)/gi, "$1[REDACTED]");
  out = out.replace(/(Bearer\s+)[A-Za-z0-9._-]{8,}/gi, "$1[REDACTED]");
  return out;
}

export function loadConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
  cwd: string = process.cwd()
): TailGuardConfig {
  const dotEnv = env === process.env ? loadLocalDotEnv(cwd) : {};
  const merged: Record<string, string | undefined> = { ...dotEnv, ...env };

  const rawKey = merged.COINGECKO_API_KEY?.trim();
  const apiKey = rawKey && rawKey.length > 0 ? rawKey : null;
  const rawMode = merged.COINGECKO_MODE?.trim().toLowerCase();
  const mode: TailGuardMode = rawMode === "live" ? "live" : "fixture";
  const rawTier = merged.COINGECKO_API_TIER?.trim().toLowerCase();
  const tier: CoinGeckoTier = rawTier === "demo" ? "demo" : "pro";
  const solanaRpcUrl = merged.SOLANA_RPC_URL?.trim() || DEFAULT_SOLANA_RPC;
  const parsedPort = Number(merged.PORT ?? DEFAULT_PORT);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : DEFAULT_PORT;
  const parsedTimeout = Number(merged.TAILGUARD_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
  const requestTimeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout >= 1000 && parsedTimeout <= 60_000
      ? parsedTimeout
      : DEFAULT_TIMEOUT_MS;

  return {
    mode,
    tier,
    apiKey,
    solanaRpcUrl,
    port,
    requestTimeoutMs,
  };
}

export function getBootstrapStatus(
  env: Readonly<Record<string, string | undefined>> = process.env
): TailGuardBootstrapStatus {
  const cfg = loadConfig(env);
  return {
    name: "TailGuard",
    version: TAILGUARD_VERSION,
    mode: cfg.mode,
    tier: cfg.tier,
    attribution: COINGECKO_ATTRIBUTION,
  };
}
