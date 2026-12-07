// CoinGecko API client with three operating modes:
//
//   1. Pro / Analyst key  -> https://pro-api.coingecko.com/api/v3  (header x-cg-pro-api-key)
//      Unlocks the CoinGecko on-chain endpoints (/onchain/...) directly.
//   2. Demo key           -> https://api.coingecko.com/api/v3      (header x-cg-demo-api-key)
//   3. No key             -> public api.coingecko.com, slow throttle. On-chain
//      endpoints refuse keyless calls (HTTP 401), so pool data degrades to the
//      public GeckoTerminal API (https://api.geckoterminal.com/api/v2), which
//      is CoinGecko's own on-chain data API serving the same Solana pool data.
//
// Every call is recorded in a provenance log: endpoint, retrieval time and
// outcome. The memo cites these entries so every figure can be traced back.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Provenance {
  constructor() {
    this.entries = [];
  }
  add(label, source, endpoint, ok, note = "") {
    const entry = {
      id: `S${this.entries.length + 1}`,
      label,
      source,
      endpoint,
      at: new Date().toISOString(),
      ok,
      note,
    };
    this.entries.push(entry);
    return entry;
  }
  byLabel(label) {
    return this.entries.filter((e) => e.label === label && e.ok).at(-1);
  }
}

async function fetchJson(url, headers = {}, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { accept: "application/json", ...headers } });
      if (res.status === 429 || res.status >= 500) {
        const wait = 4000 * (i + 1);
        lastErr = new Error(`HTTP ${res.status}`);
        if (i < tries - 1) await sleep(wait);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (i < tries - 1) await sleep(3000 * (i + 1));
    }
  }
  throw lastErr;
}

export class CoinGecko {
  constructor(prov, env = process.env) {
    this.prov = prov;
    this.key = env.COINGECKO_API_KEY || "";
    this.plan = (env.COINGECKO_API_PLAN || "demo").toLowerCase();
    if (this.key && this.plan === "pro") {
      this.base = "https://pro-api.coingecko.com/api/v3";
      this.headers = { "x-cg-pro-api-key": this.key };
    } else if (this.key) {
      this.base = "https://api.coingecko.com/api/v3";
      this.headers = { "x-cg-demo-api-key": this.key };
    } else {
      this.base = "https://api.coingecko.com/api/v3";
      this.headers = {};
    }
    this.minInterval = Number(env.CG_MIN_INTERVAL_MS || (this.key ? 1200 : 6500));
    this.lastCall = 0;
  }

  get mode() {
    if (!this.key) return "public (no key)";
    return this.plan === "pro" ? "Analyst/Pro key" : "Demo key";
  }

  async throttle() {
    const wait = this.lastCall + this.minInterval - Date.now();
    if (wait > 0) await sleep(wait);
    this.lastCall = Date.now();
  }

  async get(label, path, note = "") {
    await this.throttle();
    try {
      const data = await fetchJson(this.base + path, this.headers);
      this.prov.add(label, "CoinGecko API", path, true, note);
      return data;
    } catch (err) {
      this.prov.add(label, "CoinGecko API", path, false, String(err.message || err));
      return null;
    }
  }

  // On-chain pool data for a Solana token. Prefers CoinGecko's own on-chain
  // endpoints; without a key those return 401, so fall back to GeckoTerminal.
  async solanaPools(mint) {
    if (this.key) {
      const data = await this.get(
        "onchain-pools",
        `/onchain/networks/solana/tokens/${mint}/pools?page=1`,
        "CoinGecko on-chain endpoint"
      );
      if (data?.data) return normalizePools(data.data);
    }
    return await geckoTerminalPools(this.prov, mint);
  }

  async solanaTokenInfo(mint) {
    if (this.key) {
      const data = await this.get(
        "onchain-token",
        `/onchain/networks/solana/tokens/${mint}`,
        "CoinGecko on-chain endpoint"
      );
      if (data?.data) return data.data.attributes;
    }
    return await geckoTerminalToken(this.prov, mint);
  }

  // Top token holders with each holder's share of total supply, from
  // CoinGecko's on-chain API (Analyst/Pro key). This is the primary source
  // for holder concentration: the free public Solana RPC rate-limits
  // getTokenLargestAccounts per-method, while this endpoint is built for it.
  // Returns null without a key or on failure (caller falls back to RPC).
  async solanaTopHolders(mint) {
    if (!this.key) return null;
    const data = await this.get(
      "onchain-top-holders",
      `/onchain/networks/solana/tokens/${mint}/top_holders`,
      "CoinGecko on-chain endpoint"
    );
    const holders = data?.data?.attributes?.holders;
    if (!Array.isArray(holders) || !holders.length) return null;
    return holders
      .map((h) => ({
        address: h.address,
        amount: num(h.amount),
        percentage: num(h.percentage),
        label: h.label ?? null,
      }))
      .filter((h) => h.address && h.percentage != null)
      .sort((a, b) => b.percentage - a.percentage);
  }
}

function normalizePools(rows) {
  return rows.map((p) => {
    const a = p.attributes || {};
    return {
      name: a.name,
      dex: p.relationships?.dex?.data?.id || "",
      address: a.address,
      reserveUsd: num(a.reserve_in_usd),
      volume24h: num(a.volume_usd?.h24),
      txns24h: (a.transactions?.h24?.buys || 0) + (a.transactions?.h24?.sells || 0),
      priceChange24h: num(a.price_change_percentage?.h24),
    };
  }).sort((a, b) => (b.reserveUsd || 0) - (a.reserveUsd || 0));
}

function num(v) {
  const n = typeof v === "string" ? parseFloat(v) : v;
  return Number.isFinite(n) ? n : null;
}

let gtLast = 0;
async function gtGet(prov, label, path) {
  const wait = gtLast + 2200 - Date.now();
  if (wait > 0) await sleep(wait);
  gtLast = Date.now();
  try {
    const data = await fetchJson("https://api.geckoterminal.com/api/v2" + path);
    prov.add(label, "GeckoTerminal API (CoinGecko on-chain data)", path, true, "keyless fallback");
    return data;
  } catch (err) {
    prov.add(label, "GeckoTerminal API (CoinGecko on-chain data)", path, false, String(err.message || err));
    return null;
  }
}

async function geckoTerminalPools(prov, mint) {
  const data = await gtGet(prov, "onchain-pools", `/networks/solana/tokens/${mint}/pools?page=1`);
  if (!data?.data) return null;
  return normalizePools(data.data);
}

async function geckoTerminalToken(prov, mint) {
  const data = await gtGet(prov, "onchain-token", `/networks/solana/tokens/${mint}`);
  return data?.data?.attributes || null;
}
