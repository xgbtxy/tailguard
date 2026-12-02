import { realpathSync } from "node:fs";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { redactSecretsInText } from "../config.js";
import { runAdversarialRugDrill } from "../drill/rug-drill.js";
import { TailGuardService } from "../guard/engine.js";
import {
  COINGECKO_ATTRIBUTION,
  TAILGUARD_VERSION,
  type TailGuardMode,
} from "../types.js";

export interface JsonRpcRequest {
  readonly jsonrpc: "2.0";
  readonly id?: string | number | null;
  readonly method: string;
  readonly params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  readonly jsonrpc: "2.0";
  readonly id: string | number | null;
  readonly result?: unknown;
  readonly error?: {
    readonly code: number;
    readonly message: string;
  };
}

export interface McpToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "scan_long_tail_pools",
    description:
      "Scan trending or newly created Solana long-tail DEX pools via CoinGecko Onchain API, cross-check SPL/Token-2022 mint authorities on Solana RPC, and emit deterministic 0-100 risk verdicts. On-chain data provided by CoinGecko.",
    inputSchema: {
      type: "object",
      properties: {
        source: {
          type: "string",
          enum: ["trending", "new", "both"],
          description: "CoinGecko Solana pool feed to scan (default: trending).",
        },
        limit: {
          type: "number",
          minimum: 1,
          maximum: 20,
          description: "Maximum number of pools to return (default: 8).",
        },
        mode: {
          type: "string",
          enum: ["live", "fixture"],
          description: "Optional override for live CoinGecko + Solana RPC vs deterministic fixture mode.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "inspect_solana_token",
    description:
      "Audit a Solana token mint by fusing CoinGecko Onchain metadata/trades/OHLCV/top_holders with live read-only Solana RPC SPL & Token-2022 extension inspection (mintAuthority, freezeAuthority, permanentDelegate, transferFeeConfig, transferHook). On-chain data provided by CoinGecko.",
    inputSchema: {
      type: "object",
      required: ["mint"],
      properties: {
        mint: {
          type: "string",
          description: "Solana SPL or Token-2022 base58 mint address.",
        },
        expectedSymbol: {
          type: "string",
          description: "Optional expected ticker symbol (e.g., BONK, JUP) to detect lookalike mint spoofing.",
        },
        poolAddress: {
          type: "string",
          description: "Optional CoinGecko Solana pool address for OHLCV/trades inspection.",
        },
        mode: {
          type: "string",
          enum: ["live", "fixture"],
          description: "Optional execution mode override.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "evaluate_swap_guard",
    description:
      "Pre-trade execution guard for autonomous Solana agents. Compares quotedOutAmount against CoinGecko independent Solana reference price (bps divergence), verifies pool depth, Token-2022 authorities, honeypot sell ratios, and whale concentration, returning deterministic ALLOW | WARN | BLOCK. On-chain data provided by CoinGecko.",
    inputSchema: {
      type: "object",
      required: ["inputMint", "outputMint", "inputAmount", "quotedOutAmount"],
      properties: {
        inputMint: { type: "string", description: "Input token mint address (e.g., USDC or WSOL)." },
        outputMint: { type: "string", description: "Target long-tail token mint address." },
        inputAmount: { type: "number", exclusiveMinimum: 0, description: "Human-readable input token amount." },
        quotedOutAmount: { type: "number", minimum: 0, description: "Router/agent quoted output token amount." },
        expectedOutputSymbol: { type: "string", description: "Optional expected output symbol for spoof defense." },
        maxSlippageBps: { type: "number", minimum: 0, maximum: 5000, description: "Max allowed slippage in bps (default: 200)." },
        poolAddress: { type: "string", description: "Optional explicit pool address." },
        mode: { type: "string", enum: ["live", "fixture"] },
      },
      additionalProperties: false,
    },
  },
  {
    name: "run_rug_drill",
    description:
      "Execute TailGuard's deterministic 6-Vector Adversarial Rug & Bad-Fill Drill (V1 honeypot, V2 active mint/freeze/permanentDelegate, V3 >70% whale concentration, V4 >800 bps bad-fill, V5 dead-pool drain, V6 lookalike mint spoof) plus benign control verification. On-chain data provided by CoinGecko.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
];

function asMode(val: unknown): TailGuardMode | undefined {
  return val === "live" || val === "fixture" ? val : undefined;
}

function asPoolSource(val: unknown): "trending" | "new" | "both" {
  return val === "new" || val === "both" ? val : "trending";
}

function buildToolSuccess(payload: Record<string, unknown>) {
  const stamped = {
    ...payload,
    attribution: COINGECKO_ATTRIBUTION,
  };
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(stamped, null, 2),
      },
    ],
    structuredContent: stamped,
    isError: false,
  };
}

function buildToolError(message: string) {
  const stamped = {
    error: redactSecretsInText(message),
    attribution: COINGECKO_ATTRIBUTION,
  };
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(stamped, null, 2),
      },
    ],
    structuredContent: stamped,
    isError: true,
  };
}

export async function handleMcpMessage(
  request: JsonRpcRequest,
  service: TailGuardService = new TailGuardService()
): Promise<JsonRpcResponse | null> {
  // Notifications without an id require no JSON-RPC response
  if (request.id === undefined && request.method.startsWith("notifications/")) {
    return null;
  }

  const id = request.id ?? null;

  try {
    switch (request.method) {
      case "initialize":
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: {
              tools: {},
            },
            serverInfo: {
              name: "tailguard-mcp",
              version: TAILGUARD_VERSION,
              attribution: COINGECKO_ATTRIBUTION,
            },
          },
        };

      case "ping":
        return {
          jsonrpc: "2.0",
          id,
          result: { ok: true, attribution: COINGECKO_ATTRIBUTION },
        };

      case "tools/list":
        return {
          jsonrpc: "2.0",
          id,
          result: {
            tools: MCP_TOOLS,
            attribution: COINGECKO_ATTRIBUTION,
          },
        };

      case "tools/call": {
        const params = request.params ?? {};
        const name = typeof params.name === "string" ? params.name : "";
        const args = (params.arguments ?? {}) as Record<string, unknown>;

        if (name === "scan_long_tail_pools") {
          const limit = typeof args.limit === "number" ? args.limit : 8;
          const result = await service.scanLongTailPools({
            source: asPoolSource(args.source),
            limit,
            mode: asMode(args.mode),
          });
          return {
            jsonrpc: "2.0",
            id,
            result: buildToolSuccess(result as unknown as Record<string, unknown>),
          };
        }

        if (name === "inspect_solana_token") {
          const mint = typeof args.mint === "string" ? args.mint.trim() : "";
          if (!mint) {
            return {
              jsonrpc: "2.0",
              id,
              result: buildToolError("Missing required string parameter: mint"),
            };
          }
          const result = await service.inspectToken(mint, {
            expectedSymbol: typeof args.expectedSymbol === "string" ? args.expectedSymbol : undefined,
            poolAddress: typeof args.poolAddress === "string" ? args.poolAddress : undefined,
            mode: asMode(args.mode),
          });
          return {
            jsonrpc: "2.0",
            id,
            result: buildToolSuccess(result as unknown as Record<string, unknown>),
          };
        }

        if (name === "evaluate_swap_guard") {
          const inputMint = typeof args.inputMint === "string" ? args.inputMint.trim() : "";
          const outputMint = typeof args.outputMint === "string" ? args.outputMint.trim() : "";
          const inputAmount = typeof args.inputAmount === "number" ? args.inputAmount : NaN;
          const quotedOutAmount = typeof args.quotedOutAmount === "number" ? args.quotedOutAmount : NaN;

          if (!inputMint || !outputMint || !Number.isFinite(inputAmount) || inputAmount <= 0 || !Number.isFinite(quotedOutAmount) || quotedOutAmount < 0) {
            return {
              jsonrpc: "2.0",
              id,
              result: buildToolError(
                "Invalid evaluate_swap_guard arguments: require inputMint, outputMint, positive inputAmount, non-negative quotedOutAmount."
              ),
            };
          }

          const result = await service.evaluateSwap({
            inputMint,
            outputMint,
            inputAmount,
            quotedOutAmount,
            expectedOutputSymbol:
              typeof args.expectedOutputSymbol === "string" ? args.expectedOutputSymbol : undefined,
            maxSlippageBps: typeof args.maxSlippageBps === "number" ? args.maxSlippageBps : undefined,
            poolAddress: typeof args.poolAddress === "string" ? args.poolAddress : undefined,
            mode: asMode(args.mode),
          });
          return {
            jsonrpc: "2.0",
            id,
            result: buildToolSuccess(result as unknown as Record<string, unknown>),
          };
        }

        if (name === "run_rug_drill") {
          const result = runAdversarialRugDrill();
          return {
            jsonrpc: "2.0",
            id,
            result: buildToolSuccess(result as unknown as Record<string, unknown>),
          };
        }

        return {
          jsonrpc: "2.0",
          id,
          error: {
            code: -32601,
            message: `Unknown MCP tool: ${name}`,
          },
        };
      }

      default:
        return {
          jsonrpc: "2.0",
          id,
          error: {
            code: -32601,
            message: `Unsupported JSON-RPC method: ${request.method}`,
          },
        };
    }
  } catch (caught) {
    const safeMsg = redactSecretsInText(caught instanceof Error ? caught.message : String(caught));
    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32603,
        message: safeMsg,
      },
    };
  }
}

export function startMcpStdioServer(service: TailGuardService = new TailGuardService()): void {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed) as JsonRpcRequest;
      const response = await handleMcpMessage(parsed, service);
      if (response) {
        process.stdout.write(`${JSON.stringify(response)}\n`);
      }
    } catch {
      const parseErr: JsonRpcResponse = {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Invalid JSON-RPC payload" },
      };
      process.stdout.write(`${JSON.stringify(parseErr)}\n`);
    }
  });
}

function isDirectEntrypoint(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isDirectEntrypoint()) {
  startMcpStdioServer();
}
