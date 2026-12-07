// Pure analysis functions. Everything here is deterministic: the same API
// responses always produce the same memo. No LLM, no invented numbers —
// a figure is either computed from a fetched response or reported as missing.

export const fmtUsd = (v) => {
  if (v == null || !Number.isFinite(v)) return "unavailable";
  if (Math.abs(v) >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (Math.abs(v) >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${v.toFixed(2)}`;
};

export const fmtPrice = (v) => {
  if (v == null || !Number.isFinite(v)) return "unavailable";
  if (v >= 1) return `$${v.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  return `$${v.toPrecision(4)}`;
};

export const fmtPct = (v, digits = 1) => {
  if (v == null || !Number.isFinite(v)) return "unavailable";
  return `${v >= 0 ? "+" : ""}${v.toFixed(digits)}%`;
};

export const fmtNum = (v) => {
  if (v == null || !Number.isFinite(v)) return "unavailable";
  return Math.round(v).toLocaleString("en-US");
};

// --- Price history (CoinGecko /coins/{id}/market_chart, daily prices) -------
// The public API ignores interval=daily for some plans and returns hourly
// points; downsample to one close per UTC day so stats are truly daily.
export function toDailyCloses(prices) {
  if (!prices?.length) return [];
  const byDay = new Map();
  for (const [ts, price] of prices) {
    byDay.set(new Date(ts).toISOString().slice(0, 10), price); // last point of the day wins
  }
  return [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, v]) => v);
}

export function historyStats(prices) {
  const closes = toDailyCloses(prices);
  if (closes.length < 3) return null;
  const first = closes[0];
  const last = closes[closes.length - 1];
  const high = Math.max(...closes);
  const low = Math.min(...closes);
  const returns = [];
  for (let i = 1; i < closes.length; i++) returns.push(closes[i] / closes[i - 1] - 1);
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, b) => a + (b - mean) ** 2, 0) / returns.length;
  let peak = closes[0];
  let maxDd = 0;
  for (const c of closes) {
    peak = Math.max(peak, c);
    maxDd = Math.min(maxDd, c / peak - 1);
  }
  return {
    days: closes.length,
    closes,
    changePct: (last / first - 1) * 100,
    high,
    low,
    volatilityPct: Math.sqrt(variance) * 100, // daily-return stdev, %
    maxDrawdownPct: maxDd * 100,
    series: closes,
  };
}

// --- Holder concentration (Solana RPC getTokenLargestAccounts) ---------------
// Caveat that the memo prints verbatim: the largest token *accounts* include
// exchange wallets, pool vaults and vesting contracts, so this is an upper
// bound on concentration, not a count of individual whales.
export function concentration(largest, totalSupplyUi) {
  if (!largest?.length || !totalSupplyUi) return null;
  const sorted = [...largest].sort((a, b) => b.uiAmount - a.uiAmount);
  const share = (n) =>
    (sorted.slice(0, n).reduce((a, x) => a + x.uiAmount, 0) / totalSupplyUi) * 100;
  return {
    source: "rpc",
    accounts: sorted.length,
    topN: Math.min(20, sorted.length),
    top1Pct: share(1),
    top5Pct: share(5),
    top10Pct: share(10),
    top20Pct: share(Math.min(20, sorted.length)),
    largest: sorted.slice(0, 5).map((x) => ({
      address: x.address,
      pct: (x.uiAmount / totalSupplyUi) * 100,
    })),
  };
}

// --- Holder concentration (CoinGecko on-chain /top_holders) ------------------
// The endpoint returns each top holder's share of total supply directly, so
// concentration is a plain sum of the reported percentages. Same caveat as
// the RPC path: holder accounts include exchanges, pool vaults and vesting
// contracts, so shares are an upper bound on individual-holder concentration.
export function concentrationFromHolders(holders) {
  if (!holders?.length) return null;
  const sorted = [...holders].sort((a, b) => b.percentage - a.percentage);
  const share = (n) => sorted.slice(0, n).reduce((a, x) => a + x.percentage, 0);
  return {
    source: "coingecko",
    accounts: sorted.length,
    topN: Math.min(20, sorted.length),
    top1Pct: share(1),
    top5Pct: share(5),
    top10Pct: share(10),
    top20Pct: share(Math.min(20, sorted.length)),
    largest: sorted.slice(0, 5).map((x) => ({
      address: x.address,
      pct: x.percentage,
    })),
  };
}

// --- Peer comparables (CoinGecko /coins/markets?category=...) ----------------
// Median-of-peers methodology: robust to the category's own outliers.
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

export function peerStats(markets, selfId) {
  const peers = markets.filter((m) => m.id !== selfId);
  const ratios = peers
    .map((m) => (m.market_cap && m.fully_diluted_valuation ? m.fully_diluted_valuation / m.market_cap : null))
    .filter((x) => x != null && x > 0);
  const turns = peers
    .map((m) => (m.market_cap && m.total_volume ? m.total_volume / m.market_cap : null))
    .filter((x) => x != null && x >= 0);
  if (!ratios.length) return null;
  return {
    sampleSize: peers.length,
    medianFdvMcap: median(ratios),
    medianTurnover: turns.length ? median(turns) : null,
  };
}

// --- Risk flags ---------------------------------------------------------------
// Each flag is a transparent rule over fetched data. `points` feed the verdict.
export function riskFlags(f) {
  const flags = [];
  const add = (level, points, text, ok) => {
    if (ok) flags.push({ level, points, text });
  };
  add("critical", 3, "Mint authority is still live — the issuer can create new supply at any time.", f.mintAuthorityLive === true);
  add("high", 2, "Freeze authority is still live — the issuer can freeze token accounts.", f.freezeAuthorityLive === true);
  add("high", 2, `Top 10 token accounts hold ${f.top10Pct?.toFixed(1)}% of supply (accounts include exchanges/pools, so this is an upper bound).`, f.top10Pct != null && f.top10Pct > 50);
  add("medium", 1, `Top token account alone holds ${f.top1Pct?.toFixed(1)}% of supply.`, f.top1Pct != null && f.top1Pct > 20);
  add("high", 2, `Deepest Solana pool holds only ${fmtUsd(f.topPoolReserve)} of liquidity — exits will move the price.`, f.topPoolReserve != null && f.topPoolReserve < 100_000);
  add("medium", 1, `Total Solana pool liquidity tracked is ${fmtUsd(f.totalPoolReserve)}.`, f.totalPoolReserve != null && f.totalPoolReserve >= 100_000 && f.totalPoolReserve < 1_000_000);
  add("medium", 1, `FDV is ${f.fdvMcap?.toFixed(2)}x market cap — a large share of supply is not yet circulating (future unlock/dilution overhang).`, f.fdvMcap != null && f.fdvMcap > 3);
  add("medium", 1, `30-day maximum drawdown was ${f.maxDrawdownPct?.toFixed(1)}%.`, f.maxDrawdownPct != null && f.maxDrawdownPct < -50);
  add("medium", 1, `Daily volatility (30d) is ${f.volatilityPct?.toFixed(1)}% — well above large-cap norms.`, f.volatilityPct != null && f.volatilityPct > 8);
  add("low", 1, `24h volume is only ${f.turnover != null ? (f.turnover * 100).toFixed(2) + "%" : "?"} of market cap — thin trading activity.`, f.turnover != null && f.turnover < 0.01);
  return flags;
}

export function verdict(score) {
  if (score <= 0) return { tier: "Lower risk profile", note: "No rule-based red flags fired on the data retrieved. This is not investment advice; it means the checked dimensions look ordinary." };
  if (score <= 2) return { tier: "Moderate risk profile", note: "A few dimensions deserve attention before any exposure." };
  if (score <= 5) return { tier: "Elevated risk profile", note: "Several structural risks are present; size any exposure accordingly and verify the flagged items on-chain yourself." };
  return { tier: "High risk profile", note: "Multiple structural red flags fired, including at least one severe item. Treat as speculative until the flagged items are resolved." };
}
