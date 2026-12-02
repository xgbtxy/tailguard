import { loadConfig, redactSecretsInText } from "../config.js";
import { FIXTURE_SOLANA_MINTS, REGULATED_ISSUER_MINTS } from "../fixtures/solana-longtail.js";
import type {
  SolanaMintInspection,
  TailGuardConfig,
  TailGuardMode,
  TokenMetadataSummary,
  TransferFeeSummary,
} from "../types.js";

export const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

const BASE58_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type RpcFetchLike = typeof fetch;

export interface SolanaInspectorOptions {
  readonly config?: Partial<TailGuardConfig>;
  readonly fetchImpl?: RpcFetchLike;
}

interface RawExtension {
  extension?: string;
  state?: Record<string, unknown>;
}

interface RawAccountInfoValue {
  owner?: string;
  data?: {
    program?: string;
    parsed?: {
      type?: string;
      info?: Record<string, unknown>;
    };
  };
}

export function isValidSolanaMintAddress(mint: string): boolean {
  return BASE58_MINT_RE.test(mint.trim());
}

/**
 * Pure parser for Solana Mainnet JSON-RPC `getAccountInfo(mint, { encoding: "jsonParsed" })` responses.
 * Extracts classic SPL and Token-2022 authorities & security-relevant extensions (`permanentDelegate`,
 * `transferFeeConfig`, `transferHook`, `mintCloseAuthority`, `confidentialTransferMint`, metadata).
 */
export function parseSolanaMintAccountInfo(
  mint: string,
  value: RawAccountInfoValue | null | undefined,
  rpcEndpoint: string,
  source: "solana-rpc-live" | "fixture"
): SolanaMintInspection {
  if (!value || !value.data || typeof value.data !== "object") {
    return {
      mint,
      exists: false,
      program: "unknown",
      ownerProgramId: value?.owner ?? null,
      decimals: null,
      rawSupply: null,
      normalizedSupply: null,
      isInitialized: false,
      mintAuthority: null,
      freezeAuthority: null,
      extensions: [],
      permanentDelegate: null,
      transferFeeConfig: null,
      transferHookProgramId: null,
      transferHookAuthority: null,
      mintCloseAuthority: null,
      confidentialTransferMint: false,
      metadataPointerAddress: null,
      tokenMetadata: null,
      riskFlags: ["MINT_ACCOUNT_NOT_FOUND"],
      source,
      rpcEndpoint,
    };
  }

  const ownerProgramId = typeof value.owner === "string" ? value.owner : null;
  const programName = value.data.program;
  const program: "spl-token" | "spl-token-2022" | "unknown" =
    programName === "spl-token-2022" || ownerProgramId === TOKEN_2022_PROGRAM_ID
      ? "spl-token-2022"
      : programName === "spl-token" || ownerProgramId === SPL_TOKEN_PROGRAM_ID
        ? "spl-token"
        : "unknown";

  const info = value.data.parsed?.info ?? {};
  const decimals = typeof info.decimals === "number" ? info.decimals : null;
  const rawSupply = typeof info.supply === "string" ? info.supply : null;
  const normalizedSupply =
    rawSupply !== null && decimals !== null
      ? Number(rawSupply) / 10 ** decimals
      : null;
  const isInitialized = Boolean(info.isInitialized);
  const mintAuthority = typeof info.mintAuthority === "string" ? info.mintAuthority : null;
  const freezeAuthority = typeof info.freezeAuthority === "string" ? info.freezeAuthority : null;

  const rawExtensions = Array.isArray(info.extensions) ? (info.extensions as RawExtension[]) : [];
  const extensions: string[] = [];
  let permanentDelegate: string | null = null;
  let transferFeeConfig: TransferFeeSummary | null = null;
  let transferHookProgramId: string | null = null;
  let transferHookAuthority: string | null = null;
  let mintCloseAuthority: string | null = null;
  let confidentialTransferMint = false;
  let metadataPointerAddress: string | null = null;
  let tokenMetadata: TokenMetadataSummary | null = null;

  for (const ext of rawExtensions) {
    if (!ext || typeof ext.extension !== "string") continue;
    extensions.push(ext.extension);
    const state = ext.state ?? {};

    switch (ext.extension) {
      case "permanentDelegate":
        if (typeof state.delegate === "string" && state.delegate.length > 0) {
          permanentDelegate = state.delegate;
        }
        break;
      case "transferFeeConfig": {
        const newerFee = (state.newerTransferFee ?? state.olderTransferFee ?? {}) as Record<string, unknown>;
        const bps = typeof newerFee.transferFeeBasisPoints === "number" ? newerFee.transferFeeBasisPoints : 0;
        const maxFee =
          typeof newerFee.maximumFee === "string" || typeof newerFee.maximumFee === "number"
            ? String(newerFee.maximumFee)
            : "0";
        transferFeeConfig = {
          transferFeeBasisPoints: bps,
          maximumFee: maxFee,
          transferFeeConfigAuthority:
            typeof state.transferFeeConfigAuthority === "string" ? state.transferFeeConfigAuthority : null,
          withdrawWithheldAuthority:
            typeof state.withdrawWithheldAuthority === "string" ? state.withdrawWithheldAuthority : null,
        };
        break;
      }
      case "transferHook":
        transferHookProgramId = typeof state.programId === "string" ? state.programId : null;
        transferHookAuthority = typeof state.authority === "string" ? state.authority : null;
        break;
      case "mintCloseAuthority":
        mintCloseAuthority = typeof state.closeAuthority === "string" ? state.closeAuthority : null;
        break;
      case "confidentialTransferMint":
      case "confidentialTransferFeeConfig":
        confidentialTransferMint = true;
        break;
      case "metadataPointer":
        metadataPointerAddress = typeof state.metadataAddress === "string" ? state.metadataAddress : null;
        break;
      case "tokenMetadata":
        tokenMetadata = {
          name: typeof state.name === "string" ? state.name : null,
          symbol: typeof state.symbol === "string" ? state.symbol : null,
          uri: typeof state.uri === "string" ? state.uri : null,
          updateAuthority: typeof state.updateAuthority === "string" ? state.updateAuthority : null,
        };
        break;
      default:
        break;
    }
  }

  const isRegulated = REGULATED_ISSUER_MINTS.has(mint);
  const riskFlags: string[] = [];

  if (isRegulated) {
    if (mintAuthority || freezeAuthority) {
      riskFlags.push(program === "spl-token-2022" ? "REGULATED_ISSUER_TOKEN2022" : "REGULATED_ISSUER_AUTHORITY");
    }
    if (permanentDelegate) {
      riskFlags.push("PERMANENT_DELEGATE_PRESENT");
    }
  } else {
    if (mintAuthority) riskFlags.push("ACTIVE_MINT_AUTHORITY");
    if (freezeAuthority) riskFlags.push("ACTIVE_FREEZE_AUTHORITY");
    if (permanentDelegate) riskFlags.push("TOKEN2022_PERMANENT_DELEGATE");
    if (transferFeeConfig && transferFeeConfig.transferFeeBasisPoints >= 500) {
      riskFlags.push("TOKEN2022_PREDATORY_TRANSFER_FEE");
    } else if (transferFeeConfig && transferFeeConfig.transferFeeBasisPoints > 0) {
      riskFlags.push("TOKEN2022_TRANSFER_FEE_ACTIVE");
    }
    if (transferHookProgramId) riskFlags.push("TOKEN2022_TRANSFER_HOOK");
    if (mintCloseAuthority) riskFlags.push("TOKEN2022_MINT_CLOSE_AUTHORITY");
    if (confidentialTransferMint) riskFlags.push("TOKEN2022_CONFIDENTIAL_TRANSFER");
  }

  return {
    mint,
    exists: true,
    program,
    ownerProgramId,
    decimals,
    rawSupply,
    normalizedSupply,
    isInitialized,
    mintAuthority,
    freezeAuthority,
    extensions,
    permanentDelegate,
    transferFeeConfig,
    transferHookProgramId,
    transferHookAuthority,
    mintCloseAuthority,
    confidentialTransferMint,
    metadataPointerAddress,
    tokenMetadata,
    riskFlags,
    source,
    rpcEndpoint,
  };
}

export class SolanaMintInspector {
  private readonly config: TailGuardConfig;
  private readonly fetchImpl: RpcFetchLike;

  constructor(options: SolanaInspectorOptions = {}) {
    const envCfg = loadConfig();
    this.config = { ...envCfg, ...options.config };
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async inspectMint(mint: string, modeOverride?: TailGuardMode): Promise<SolanaMintInspection> {
    const cleanMint = mint.trim();
    const mode = modeOverride ?? this.config.mode;

    if (mode === "fixture") {
      const known = FIXTURE_SOLANA_MINTS[cleanMint];
      if (known) return known;
      return {
        mint: cleanMint,
        exists: isValidSolanaMintAddress(cleanMint),
        program: "spl-token",
        ownerProgramId: SPL_TOKEN_PROGRAM_ID,
        decimals: 6,
        rawSupply: "1000000000000",
        normalizedSupply: 1_000_000,
        isInitialized: isValidSolanaMintAddress(cleanMint),
        mintAuthority: null,
        freezeAuthority: null,
        extensions: [],
        permanentDelegate: null,
        transferFeeConfig: null,
        transferHookProgramId: null,
        transferHookAuthority: null,
        mintCloseAuthority: null,
        confidentialTransferMint: false,
        metadataPointerAddress: null,
        tokenMetadata: null,
        riskFlags: isValidSolanaMintAddress(cleanMint) ? [] : ["INVALID_MINT_FORMAT"],
        source: "fixture",
        rpcEndpoint: "fixture://solana-mainnet",
      };
    }

    if (!isValidSolanaMintAddress(cleanMint)) {
      return {
        mint: cleanMint,
        exists: false,
        program: "unknown",
        ownerProgramId: null,
        decimals: null,
        rawSupply: null,
        normalizedSupply: null,
        isInitialized: false,
        mintAuthority: null,
        freezeAuthority: null,
        extensions: [],
        permanentDelegate: null,
        transferFeeConfig: null,
        transferHookProgramId: null,
        transferHookAuthority: null,
        mintCloseAuthority: null,
        confidentialTransferMint: false,
        metadataPointerAddress: null,
        tokenMetadata: null,
        riskFlags: ["INVALID_MINT_FORMAT"],
        source: "rpc-error",
        rpcEndpoint: this.config.solanaRpcUrl,
        error: "Invalid base58 Solana mint address format.",
      };
    }

    try {
      const response = await this.fetchImpl(this.config.solanaRpcUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getAccountInfo",
          params: [cleanMint, { encoding: "jsonParsed", commitment: "confirmed" }],
        }),
        signal: AbortSignal.timeout(this.config.requestTimeoutMs),
      });

      if (!response.ok) {
        throw new Error(`Solana RPC HTTP ${response.status}`);
      }

      const body = (await response.json()) as {
        result?: { value?: RawAccountInfoValue | null };
        error?: { message?: string };
      };

      if (body.error) {
        throw new Error(`Solana RPC error: ${body.error.message ?? "unknown"}`);
      }

      return parseSolanaMintAccountInfo(
        cleanMint,
        body.result?.value,
        this.config.solanaRpcUrl,
        "solana-rpc-live"
      );
    } catch (caught) {
      const fixtureFallback = FIXTURE_SOLANA_MINTS[cleanMint];
      if (fixtureFallback) {
        return {
          ...fixtureFallback,
          error: redactSecretsInText(caught instanceof Error ? caught.message : String(caught)),
        };
      }
      return {
        mint: cleanMint,
        exists: false,
        program: "unknown",
        ownerProgramId: null,
        decimals: null,
        rawSupply: null,
        normalizedSupply: null,
        isInitialized: false,
        mintAuthority: null,
        freezeAuthority: null,
        extensions: [],
        permanentDelegate: null,
        transferFeeConfig: null,
        transferHookProgramId: null,
        transferHookAuthority: null,
        mintCloseAuthority: null,
        confidentialTransferMint: false,
        metadataPointerAddress: null,
        tokenMetadata: null,
        riskFlags: ["SOLANA_RPC_UNREACHABLE"],
        source: "rpc-error",
        rpcEndpoint: this.config.solanaRpcUrl,
        error: redactSecretsInText(caught instanceof Error ? caught.message : String(caught)),
      };
    }
  }
}
