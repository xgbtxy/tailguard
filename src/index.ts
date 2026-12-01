export const TAILGUARD_VERSION = "0.1.0";

/**
 * Mandatory CoinGecko data attribution required across UI, CLI, and MCP outputs.
 */
export const COINGECKO_ATTRIBUTION = "On-chain data provided by CoinGecko" as const;

export type TailGuardPolicyAction = "ALLOW" | "WARN" | "BLOCK";

export type CoinGeckoTier = "pro" | "demo";
export type TailGuardMode = "fixture" | "live";

export interface TailGuardBootstrapStatus {
  readonly name: "TailGuard";
  readonly version: string;
  readonly mode: TailGuardMode;
  readonly tier: CoinGeckoTier;
  readonly attribution: typeof COINGECKO_ATTRIBUTION;
}

/**
 * Strips CoinGecko API key headers before logging or error serialization.
 */
export function redactCoinGeckoHeaders(
  headers: Readonly<Record<string, string | undefined>>
): Record<string, string> {
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    sanitized[key] =
      lower === "x-cg-pro-api-key" || lower === "x-cg-demo-api-key" || lower === "authorization"
        ? "[REDACTED]"
        : value;
  }
  return sanitized;
}

export function getBootstrapStatus(
  env: Readonly<Record<string, string | undefined>> = process.env
): TailGuardBootstrapStatus {
  const mode: TailGuardMode = env.COINGECKO_MODE === "live" ? "live" : "fixture";
  const tier: CoinGeckoTier = env.COINGECKO_API_TIER === "demo" ? "demo" : "pro";
  return {
    name: "TailGuard",
    version: TAILGUARD_VERSION,
    mode,
    tier,
    attribution: COINGECKO_ATTRIBUTION,
  };
}
