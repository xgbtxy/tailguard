import fs from "node:fs";
import http, { type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CoinGeckoOnchainClient } from "./coingecko/client.js";
import { loadConfig, redactSecretsInText } from "./config.js";
import { runAdversarialRugDrill } from "./drill/rug-drill.js";
import { FIXTURE_MINTS } from "./fixtures/solana-longtail.js";
import { TailGuardService } from "./guard/engine.js";
import { SolanaMintInspector } from "./solana/inspector.js";
import {
  COINGECKO_ATTRIBUTION,
  TAILGUARD_VERSION,
  type SwapGuardRequest,
  type TailGuardMode,
} from "./types.js";

const SOLANA_ACTIONS_HEADERS: Readonly<Record<string, string>> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept-Encoding",
  "X-Action-Version": "2.2",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'",
};

const MIME_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

/**
 * Resolves the `web/` static directory cleanly across `src/`, `dist/`, and Windows NTFS junctions.
 */
export function resolveRepoRoot(): string {
  const thisFile = fs.realpathSync(fileURLToPath(import.meta.url));
  const parentDir = path.dirname(thisFile);
  const candidateRoot = path.resolve(parentDir, "..");
  if (fs.existsSync(path.join(candidateRoot, "web", "index.html"))) {
    return candidateRoot;
  }
  const cwdReal = fs.realpathSync(process.cwd());
  if (fs.existsSync(path.join(cwdReal, "web", "index.html"))) {
    return cwdReal;
  }
  return candidateRoot;
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  extraHeaders: Record<string, string> = {}
): void {
  const payload = JSON.stringify(body, null, 2);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  res.end(payload);
}

function sendStaticFile(res: ServerResponse, filePath: string): void {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] ?? "application/octet-stream";
  try {
    const content = fs.readFileSync(filePath);
    res.writeHead(200, {
      "Content-Type": mime,
      "Cache-Control": "no-cache",
      ...SECURITY_HEADERS,
    });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: "Asset not found", attribution: COINGECKO_ATTRIBUTION });
  }
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  const maxBytes = 128 * 1024;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw new Error("Request body exceeds 128KB limit.");
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Request body must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

function parseModeParam(value: string | null): TailGuardMode | undefined {
  return value === "live" || value === "fixture" ? value : undefined;
}

function parseSourceParam(value: string | null): "trending" | "new" | "both" {
  return value === "new" || value === "both" ? value : "trending";
}

export function createTailGuardServer(
  service: TailGuardService = new TailGuardService()
): Server {
  const repoRoot = resolveRepoRoot();
  const webDir = path.join(repoRoot, "web");
  const assetsDir = path.join(repoRoot, "assets");
  const startedAt = Date.now();

  return http.createServer(async (req, res) => {
    const method = (req.method ?? "GET").toUpperCase();
    const host = req.headers.host ?? "127.0.0.1";
    const url = new URL(req.url ?? "/", `http://${host}`);
    const pathname = url.pathname;

    try {
      // Eliminate browser/probe 404 noise for favicon.ico
      if (method === "GET" && pathname === "/favicon.ico") {
        res.writeHead(204, SECURITY_HEADERS);
        res.end();
        return;
      }

      // CORS preflight for Solana Actions / Blinks
      if (method === "OPTIONS" && (pathname === "/actions.json" || pathname.startsWith("/api/actions/"))) {
        res.writeHead(204, { ...SECURITY_HEADERS, ...SOLANA_ACTIONS_HEADERS });
        res.end();
        return;
      }

      // Health endpoint
      if (method === "GET" && pathname === "/api/health") {
        const cfg = service.coingecko.getConfig();
        sendJson(res, 200, {
          ok: true,
          name: "TailGuard",
          version: TAILGUARD_VERSION,
          mode: cfg.mode,
          tier: cfg.tier,
          hasApiKey: Boolean(cfg.apiKey),
          solanaRpcUrl: cfg.solanaRpcUrl,
          uptimeSec: Math.round((Date.now() - startedAt) / 1000),
          attribution: COINGECKO_ATTRIBUTION,
        });
        return;
      }

      // Pools risk scanner
      if (method === "GET" && pathname === "/api/pools") {
        const source = parseSourceParam(url.searchParams.get("source"));
        const mode = parseModeParam(url.searchParams.get("mode"));
        const limitRaw = Number(url.searchParams.get("limit") ?? 8);
        const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(20, Math.round(limitRaw))) : 8;
        const result = await service.scanLongTailPools({ source, mode, limit });
        sendJson(res, 200, result);
        return;
      }

      // Token + SPL/Token-2022 Inspector
      if (method === "GET" && pathname.startsWith("/api/inspect/")) {
        const mint = decodeURIComponent(pathname.slice("/api/inspect/".length)).trim();
        if (!mint) {
          sendJson(res, 400, { error: "Missing mint path parameter", attribution: COINGECKO_ATTRIBUTION });
          return;
        }
        const mode = parseModeParam(url.searchParams.get("mode"));
        const expectedSymbol = url.searchParams.get("symbol")?.trim() || undefined;
        const poolAddress = url.searchParams.get("pool")?.trim() || undefined;
        const result = await service.inspectToken(mint, { mode, expectedSymbol, poolAddress });
        sendJson(res, 200, result);
        return;
      }

      // Interactive Pre-Trade Swap Guard
      if (method === "POST" && pathname === "/api/guard") {
        const body = await readJsonBody(req);
        const inputMint = typeof body.inputMint === "string" ? body.inputMint.trim() : FIXTURE_MINTS.USDC;
        const outputMint = typeof body.outputMint === "string" ? body.outputMint.trim() : "";
        const inputAmount = Number(body.inputAmount);
        const quotedOutAmount = Number(body.quotedOutAmount);

        if (
          !outputMint ||
          !Number.isFinite(inputAmount) ||
          inputAmount <= 0 ||
          !Number.isFinite(quotedOutAmount) ||
          quotedOutAmount < 0
        ) {
          sendJson(res, 400, {
            error: "Require valid outputMint, positive inputAmount, and non-negative quotedOutAmount.",
            attribution: COINGECKO_ATTRIBUTION,
          });
          return;
        }

        const guardReq: SwapGuardRequest = {
          inputMint,
          outputMint,
          inputAmount,
          quotedOutAmount,
          expectedOutputSymbol:
            typeof body.expectedOutputSymbol === "string" && body.expectedOutputSymbol.trim().length > 0
              ? body.expectedOutputSymbol.trim()
              : undefined,
          maxSlippageBps:
            typeof body.maxSlippageBps === "number" && Number.isFinite(body.maxSlippageBps)
              ? body.maxSlippageBps
              : 200,
          poolAddress:
            typeof body.poolAddress === "string" && body.poolAddress.trim().length > 0
              ? body.poolAddress.trim()
              : undefined,
          mode: parseModeParam(typeof body.mode === "string" ? body.mode : null),
        };

        const verdict = await service.evaluateSwap(guardReq);
        sendJson(res, 200, verdict);
        return;
      }

      // 6-Vector Adversarial Rug & Bad-Fill Drill
      if (method === "GET" && pathname === "/api/drill") {
        const report = runAdversarialRugDrill();
        sendJson(res, 200, report);
        return;
      }

      // Solana Actions / Blinks manifest
      if (method === "GET" && pathname === "/actions.json") {
        sendJson(
          res,
          200,
          {
            rules: [
              {
                pathPattern: "/api/actions/*",
                apiPath: "/api/actions/*",
              },
            ],
          },
          { ...SOLANA_ACTIONS_HEADERS }
        );
        return;
      }

      // Solana Action / Blink Pre-Flight Guard (GET metadata)
      if (method === "GET" && pathname === "/api/actions/guard") {
        const mint = url.searchParams.get("mint")?.trim() || FIXTURE_MINTS.JUP;
        const symbol = url.searchParams.get("symbol")?.trim() || undefined;
        const mode = parseModeParam(url.searchParams.get("mode")) ?? "fixture";
        const audit = await service.inspectToken(mint, { expectedSymbol: symbol, mode });

        sendJson(
          res,
          200,
          {
            type: "action",
            icon: `${url.origin}/assets/featured-banner.png`,
            title: `TailGuard Pre-Flight Swap Guard — ${audit.token.symbol} (${audit.risk.verdict})`,
            description: `Zero-gas Solana SPL/Token-2022 & CoinGecko pre-flight check. Verdict: ${audit.risk.verdict} (Risk ${audit.risk.riskScore}/100, Program: ${audit.solanaInspection.program}). ${COINGECKO_ATTRIBUTION}.`,
            label: `Verify ${audit.token.symbol} Swap`,
            disabled: false,
            links: {
              actions: [
                {
                  type: "post",
                  label: "Run Pre-Flight Guard ($0 Gas)",
                  href: `/api/actions/guard?mint=${encodeURIComponent(mint)}&mode=${mode}&inputAmount={inputAmount}&quotedOut={quotedOut}`,
                  parameters: [
                    {
                      name: "inputAmount",
                      label: "Input USDC Amount (e.g. 250)",
                      required: true,
                    },
                    {
                      name: "quotedOut",
                      label: "Router Quoted Output Tokens",
                      required: true,
                    },
                  ],
                },
              ],
            },
            tailguard: {
              mint,
              verdict: audit.risk.verdict,
              riskScore: audit.risk.riskScore,
              program: audit.solanaInspection.program,
              extensions: audit.solanaInspection.extensions,
              holderCheck: audit.risk.holderCheck,
              attribution: COINGECKO_ATTRIBUTION,
            },
          },
          { ...SOLANA_ACTIONS_HEADERS }
        );
        return;
      }

      // Solana Action / Blink Pre-Flight Guard (POST verification)
      if (method === "POST" && pathname === "/api/actions/guard") {
        const body = await readJsonBody(req);
        const account = typeof body.account === "string" ? body.account.trim() : "ReadOnlyBlinkPreview";
        const dataObj = (body.data && typeof body.data === "object" ? body.data : {}) as Record<string, unknown>;
        const mint =
          url.searchParams.get("mint")?.trim() ||
          (typeof dataObj.mint === "string" ? dataObj.mint.trim() : FIXTURE_MINTS.JUP);
        const mode = parseModeParam(url.searchParams.get("mode")) ?? "fixture";
        const inputAmount = Number(url.searchParams.get("inputAmount") ?? dataObj.inputAmount ?? 250);
        const quotedOut = Number(url.searchParams.get("quotedOut") ?? dataObj.quotedOut ?? 293.6);
        const expectedSymbol =
          url.searchParams.get("symbol")?.trim() ||
          (typeof dataObj.expectedSymbol === "string" ? dataObj.expectedSymbol.trim() : undefined);

        const verdict = await service.evaluateSwap({
          inputMint: FIXTURE_MINTS.USDC,
          outputMint: mint,
          inputAmount: Number.isFinite(inputAmount) && inputAmount > 0 ? inputAmount : 250,
          quotedOutAmount: Number.isFinite(quotedOut) && quotedOut >= 0 ? quotedOut : 0,
          expectedOutputSymbol: expectedSymbol,
          mode,
        });

        sendJson(
          res,
          200,
          {
            type: "message",
            account,
            message: `${verdict.summary} (${COINGECKO_ATTRIBUTION})`,
            verdict: verdict.verdict,
            allowExecution: verdict.allowExecution,
            riskScore: verdict.riskScore,
            divergenceBps: verdict.divergenceBps,
            triggeredRules: verdict.triggeredRules,
            attribution: COINGECKO_ATTRIBUTION,
          },
          { ...SOLANA_ACTIONS_HEADERS }
        );
        return;
      }

      // Static Mission Control UI files
      if (method === "GET" && (pathname === "/" || pathname === "/index.html")) {
        sendStaticFile(res, path.join(webDir, "index.html"));
        return;
      }
      if (method === "GET" && (pathname === "/styles.css" || pathname === "/app.js")) {
        sendStaticFile(res, path.join(webDir, pathname.slice(1)));
        return;
      }
      if (method === "GET" && pathname === "/assets/featured-banner.png") {
        sendStaticFile(res, path.join(assetsDir, "featured-banner.png"));
        return;
      }

      sendJson(res, 404, { error: `Route not found: ${pathname}`, attribution: COINGECKO_ATTRIBUTION });
    } catch (caught) {
      const safeErr = redactSecretsInText(caught instanceof Error ? caught.message : String(caught));
      sendJson(res, 500, {
        error: safeErr,
        attribution: COINGECKO_ATTRIBUTION,
      });
    }
  });
}

export async function startTailGuardHttpServer(options: {
  port?: number;
  host?: string;
  mode?: TailGuardMode;
} = {}): Promise<{ server: Server; url: string; port: number }> {
  const cfg = loadConfig();
  const effectiveCfg = options.mode ? { ...cfg, mode: options.mode } : cfg;
  const port = options.port ?? effectiveCfg.port;
  const host = options.host ?? "127.0.0.1";
  const service = new TailGuardService(
    new CoinGeckoOnchainClient({ config: effectiveCfg }),
    new SolanaMintInspector({ config: effectiveCfg })
  );

  const server = createTailGuardServer(service);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  return { server, url: `http://${host}:${actualPort}`, port: actualPort };
}

function isDirectEntrypoint(): boolean {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isDirectEntrypoint()) {
  const portArgIdx = process.argv.indexOf("--port");
  const portOverride = portArgIdx >= 0 ? Number(process.argv[portArgIdx + 1]) : undefined;
  const modeOverride: TailGuardMode | undefined = process.argv.includes("--live")
    ? "live"
    : process.argv.includes("--fixture")
      ? "fixture"
      : undefined;

  startTailGuardHttpServer({
    port: Number.isFinite(portOverride) ? portOverride : undefined,
    mode: modeOverride,
  })
    .then(({ url }) => {
      process.stdout.write(
        `TailGuard Mission Control listening on ${url} (${COINGECKO_ATTRIBUTION})\n`
      );
    })
    .catch((err) => {
      process.stderr.write(`Failed to start TailGuard server: ${redactSecretsInText(String(err))}\n`);
      process.exit(1);
    });
}
