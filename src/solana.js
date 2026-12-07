// Minimal Solana mainnet JSON-RPC client (no dependencies).
// Used for the two things an off-chain API cannot tell you authoritatively:
// who holds the supply (largest token accounts) and whether the mint/freeze
// authorities are still live (security flags).
//
// The public cluster API rate-limits getTokenLargestAccounts aggressively
// (per-method HTTP 429), so the client walks a small list of free public
// endpoints and uses whichever answers first. Set SOLANA_RPC_URL to pin a
// single endpoint (e.g. your own Helius/QuickNode URL).

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DEFAULT_ENDPOINTS = [
  "https://api.mainnet-beta.solana.com",
  "https://endpoints.omniatech.io/v1/sol/mainnet/public",
];

export class SolanaRpc {
  constructor(prov, env = process.env) {
    this.prov = prov;
    this.endpoints = env.SOLANA_RPC_URL ? [env.SOLANA_RPC_URL] : DEFAULT_ENDPOINTS;
    this.id = 0;
  }

  async callOnce(url, method, params) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++this.id, method, params }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json.error) throw new Error(`RPC ${json.error.code}: ${json.error.message}`);
    return json.result;
  }

  async call(label, method, params) {
    let lastErr;
    for (let round = 0; round < 2; round++) {
      for (const url of this.endpoints) {
        try {
          const result = await this.callOnce(url, method, params);
          this.prov.add(label, "Solana JSON-RPC", `${method}(${params[0]})`, true, url);
          return result;
        } catch (err) {
          lastErr = err;
        }
        await sleep(1500);
      }
      if (round === 0) await sleep(4000);
    }
    this.prov.add(label, "Solana JSON-RPC", `${method}(${params[0]})`, false, String(lastErr.message || lastErr));
    return null;
  }

  async tokenSupply(mint) {
    const r = await this.call("rpc-supply", "getTokenSupply", [mint]);
    return r?.value || null; // { amount, decimals, uiAmount }
  }

  async largestAccounts(mint) {
    const r = await this.call("rpc-largest", "getTokenLargestAccounts", [mint]);
    return r?.value || null; // [{ address, amount, decimals, uiAmount }]
  }

  async mintInfo(mint) {
    const r = await this.call("rpc-mint", "getAccountInfo", [mint, { encoding: "jsonParsed" }]);
    const info = r?.value?.data?.parsed?.info;
    if (!info) return null;
    return {
      mintAuthority: info.mintAuthority ?? null,
      freezeAuthority: info.freezeAuthority ?? null,
      decimals: info.decimals,
      isInitialized: info.isInitialized,
    };
  }
}
