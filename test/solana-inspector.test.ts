import { describe, expect, it } from "vitest";
import {
  isValidSolanaMintAddress,
  parseSolanaMintAccountInfo,
  SolanaMintInspector,
  SPL_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
} from "../src/solana/inspector.js";

describe("Solana SPL & Token-2022 Read-Only Mint Inspector", () => {
  it("validates base58 Solana mint address shapes", () => {
    expect(isValidSolanaMintAddress("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v")).toBe(true);
    expect(isValidSolanaMintAddress("2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo")).toBe(true);
    expect(isValidSolanaMintAddress("not-a-valid-mint!@#")).toBe(false);
    expect(isValidSolanaMintAddress("short")).toBe(false);
  });

  it("parses real Mainnet classic SPL Mint (USDC) jsonParsed response", () => {
    const parsed = parseSolanaMintAccountInfo(
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      {
        owner: SPL_TOKEN_PROGRAM_ID,
        data: {
          program: "spl-token",
          parsed: {
            type: "mint",
            info: {
              decimals: 6,
              supply: "8514028218458596",
              isInitialized: true,
              mintAuthority: "BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG",
              freezeAuthority: "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar",
            },
          },
        },
      },
      "https://api.mainnet-beta.solana.com",
      "solana-rpc-live"
    );

    expect(parsed.exists).toBe(true);
    expect(parsed.program).toBe("spl-token");
    expect(parsed.decimals).toBe(6);
    expect(parsed.normalizedSupply).toBeCloseTo(8_514_028_218.458596, 2);
    expect(parsed.extensions).toEqual([]);
    expect(parsed.riskFlags).toContain("REGULATED_ISSUER_AUTHORITY");
  });

  it("parses real Mainnet Enterprise Token-2022 Mint (PYUSD) extensions", () => {
    const parsed = parseSolanaMintAccountInfo(
      "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
      {
        owner: TOKEN_2022_PROGRAM_ID,
        data: {
          program: "spl-token-2022",
          parsed: {
            type: "mint",
            info: {
              decimals: 6,
              supply: "510000000000000",
              isInitialized: true,
              mintAuthority: "8k7F9Xb36oFJsjpCKpsXvg4cgBRoZtwNTc3EzG5Ttd2o",
              freezeAuthority: "8k7F9Xb36oFJsjpCKpsXvg4cgBRoZtwNTc3EzG5Ttd2o",
              extensions: [
                { extension: "permanentDelegate", state: { delegate: "8k7F9Xb36oFJsjpCKpsXvg4cgBRoZtwNTc3EzG5Ttd2o" } },
                {
                  extension: "transferFeeConfig",
                  state: {
                    transferFeeConfigAuthority: "8k7F9Xb36oFJsjpCKpsXvg4cgBRoZtwNTc3EzG5Ttd2o",
                    withdrawWithheldAuthority: "8k7F9Xb36oFJsjpCKpsXvg4cgBRoZtwNTc3EzG5Ttd2o",
                    newerTransferFee: { epoch: 650, maximumFee: "0", transferFeeBasisPoints: 0 },
                  },
                },
                { extension: "confidentialTransferMint", state: { authority: null, autoApproveNewAccounts: false } },
                { extension: "metadataPointer", state: { authority: null, metadataAddress: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo" } },
                {
                  extension: "tokenMetadata",
                  state: { name: "PayPal USD", symbol: "PYUSD", uri: "https://paxos.com/pyusd.json", updateAuthority: null },
                },
              ],
            },
          },
        },
      },
      "https://api.mainnet-beta.solana.com",
      "solana-rpc-live"
    );

    expect(parsed.program).toBe("spl-token-2022");
    expect(parsed.permanentDelegate).toBe("8k7F9Xb36oFJsjpCKpsXvg4cgBRoZtwNTc3EzG5Ttd2o");
    expect(parsed.transferFeeConfig?.transferFeeBasisPoints).toBe(0);
    expect(parsed.confidentialTransferMint).toBe(true);
    expect(parsed.tokenMetadata?.symbol).toBe("PYUSD");
    expect(parsed.extensions).toContain("permanentDelegate");
    expect(parsed.extensions).toContain("transferFeeConfig");
  });

  it("parses clean long-tail Token-2022 mint with revoked authorities as zero risk flags", () => {
    const parsed = parseSolanaMintAccountInfo(
      "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",
      {
        owner: TOKEN_2022_PROGRAM_ID,
        data: {
          program: "spl-token-2022",
          parsed: {
            type: "mint",
            info: {
              decimals: 6,
              supply: "1000000000000000",
              isInitialized: true,
              mintAuthority: null,
              freezeAuthority: null,
              extensions: [
                { extension: "metadataPointer", state: { authority: null, metadataAddress: "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM" } },
                { extension: "tokenMetadata", state: { name: "Nova", symbol: "NOVA", uri: "https://example.org", updateAuthority: null } },
              ],
            },
          },
        },
      },
      "https://api.mainnet-beta.solana.com",
      "solana-rpc-live"
    );

    expect(parsed.program).toBe("spl-token-2022");
    expect(parsed.mintAuthority).toBeNull();
    expect(parsed.freezeAuthority).toBeNull();
    expect(parsed.riskFlags).toEqual([]);
  });

  it("flags all predatory Token-2022 extensions on unverified long-tail mints", () => {
    const parsed = parseSolanaMintAccountInfo(
      "RugToken222222222222222222222222222222222222",
      {
        owner: TOKEN_2022_PROGRAM_ID,
        data: {
          program: "spl-token-2022",
          parsed: {
            type: "mint",
            info: {
              decimals: 6,
              supply: "1000000000",
              isInitialized: true,
              mintAuthority: "Attacker11111111111111111111111111111111111",
              freezeAuthority: "Attacker11111111111111111111111111111111111",
              extensions: [
                { extension: "permanentDelegate", state: { delegate: "Attacker11111111111111111111111111111111111" } },
                { extension: "transferFeeConfig", state: { newerTransferFee: { transferFeeBasisPoints: 1500, maximumFee: "100000" } } },
                { extension: "transferHook", state: { programId: "HookEvil11111111111111111111111111111111111", authority: "Attacker11111111111111111111111111111111111" } },
                { extension: "mintCloseAuthority", state: { closeAuthority: "Attacker11111111111111111111111111111111111" } },
              ],
            },
          },
        },
      },
      "https://api.mainnet-beta.solana.com",
      "solana-rpc-live"
    );

    expect(parsed.riskFlags).toContain("ACTIVE_MINT_AUTHORITY");
    expect(parsed.riskFlags).toContain("ACTIVE_FREEZE_AUTHORITY");
    expect(parsed.riskFlags).toContain("TOKEN2022_PERMANENT_DELEGATE");
    expect(parsed.riskFlags).toContain("TOKEN2022_PREDATORY_TRANSFER_FEE");
    expect(parsed.riskFlags).toContain("TOKEN2022_TRANSFER_HOOK");
    expect(parsed.riskFlags).toContain("TOKEN2022_MINT_CLOSE_AUTHORITY");
  });

  it("queries JSON-RPC getAccountInfo with encoding=jsonParsed in live mode", async () => {
    let seenBody = "";
    const inspector = new SolanaMintInspector({
      config: { mode: "live", solanaRpcUrl: "https://rpc.example.test" },
      fetchImpl: async (_url, init) => {
        seenBody = String(init?.body ?? "");
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: { value: null },
          }),
          { status: 200 }
        );
      },
    });

    const res = await inspector.inspectMint("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", "live");
    expect(seenBody).toContain('"method":"getAccountInfo"');
    expect(seenBody).toContain('"encoding":"jsonParsed"');
    expect(res.exists).toBe(false);
    expect(res.riskFlags).toContain("MINT_ACCOUNT_NOT_FOUND");
  });
});
