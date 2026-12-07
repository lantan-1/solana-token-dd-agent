#!/usr/bin/env node
// solana-token-dd-agent — autonomous due-diligence agent for Solana tokens.
//
//   node src/index.js <symbol | name | Solana mint address> [--out <dir>]
//
// The agent resolves the token, then walks a fixed research plan on its own:
//   1. CoinGecko market snapshot            (/coins/{id})
//   2. CoinGecko 30-day price history        (/coins/{id}/market_chart)
//   3. Solana on-chain pools & liquidity     (CoinGecko on-chain / GeckoTerminal)
//   4. Holder concentration                  (CoinGecko on-chain top_holders;
//                                             fallback: Solana RPC getTokenLargestAccounts)
//   5. Mint & freeze authority               (Solana RPC getAccountInfo)
//   6. Same-category peer medians            (/coins/markets?category=...)
// and writes a memo (memo.md + memo.html + data.json) in which every figure
// cites the API call it came from. Deterministic and rule-based: no LLM, no
// manual steps, safe to run unattended (e.g. from cron) for watchlists.

import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CoinGecko, Provenance } from "./coingecko.js";
import { SolanaRpc } from "./solana.js";
import { historyStats, concentration, concentrationFromHolders, peerStats, riskFlags, verdict } from "./analyze.js";
import { renderMemo, renderHtml } from "./memo.js";

// Tiny .env loader (no dependencies).
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const step = (n, text) => console.log(`\n[${n}] ${text}`);
const ok = (text) => console.log(`    ✓ ${text}`);
const fail = (text) => console.log(`    ✗ ${text} (memo will mark it unavailable)`);

const isMintAddress = (q) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q);

async function main() {
  const args = process.argv.slice(2);
  const query = args.find((a) => !a.startsWith("--"));
  const outIdx = args.indexOf("--out");
  if (!query) {
    console.error("Usage: node src/index.js <symbol | name | Solana mint address> [--out <dir>]");
    process.exit(2);
  }

  const prov = new Provenance();
  const cg = new CoinGecko(prov);
  const rpc = new SolanaRpc(prov);
  console.log(`solana-token-dd-agent — CoinGecko mode: ${cg.mode}`);

  // --- Step 1: resolve the token -------------------------------------------
  step(1, `Resolving "${query}"`);
  let coinId = null;
  let mint = null;
  if (isMintAddress(query)) {
    mint = query;
    const info = await cg.solanaTokenInfo(mint);
    coinId = info?.coingecko_coin_id || null;
    if (coinId) ok(`mint address → CoinGecko id "${coinId}"`);
    else fail("on-chain lookup did not return a CoinGecko id");
  } else {
    const search = await cg.get("search", `/search?query=${encodeURIComponent(query)}`);
    const candidates = (search?.coins || []).slice(0, 6);
    for (const c of candidates) {
      const detail = await cg.get("coin", `/coins/${c.id}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false`);
      if (detail?.platforms?.solana) {
        coinId = c.id;
        mint = detail.platforms.solana;
        break;
      }
    }
    if (coinId) ok(`symbol → CoinGecko id "${coinId}", Solana mint ${mint}`);
    else fail("no Solana token found for that query");
  }
  if (!coinId || !mint) {
    console.error("\nCould not resolve a Solana token from the query. Aborting.");
    process.exit(1);
  }

  // --- Step 2: market snapshot ---------------------------------------------
  step(2, "Fetching CoinGecko market snapshot");
  const coin = await cg.get("coin", `/coins/${coinId}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false`);
  if (!coin) {
    console.error("Market snapshot failed. Aborting.");
    process.exit(1);
  }
  const mdRaw = coin.market_data || {};
  const market = {
    price: mdRaw.current_price?.usd ?? null,
    marketCap: mdRaw.market_cap?.usd ?? null,
    fdv: mdRaw.fully_diluted_valuation?.usd ?? null,
    volume24h: mdRaw.total_volume?.usd ?? null,
    circulating: mdRaw.circulating_supply ?? null,
    totalSupply: mdRaw.total_supply ?? null,
    rank: coin.market_cap_rank ?? null,
    ath: mdRaw.ath?.usd ?? null,
    athChangePct: mdRaw.ath_change_percentage?.usd ?? null,
    change24h: mdRaw.price_change_percentage_24h ?? null,
    change7d: mdRaw.price_change_percentage_7d ?? null,
    change30d: mdRaw.price_change_percentage_30d ?? null,
  };
  ok(`${coin.name} (${(coin.symbol || "").toUpperCase()}) — price, market cap, FDV, supply`);

  // --- Step 3: price history -------------------------------------------------
  step(3, "Fetching 30-day price history");
  const chart = await cg.get("history", `/coins/${coinId}/market_chart?vs_currency=usd&days=30`);
  const history = historyStats(chart?.prices);
  if (history) ok(`${history.days} daily closes; 30d change ${history.changePct.toFixed(1)}%, max drawdown ${history.maxDrawdownPct.toFixed(1)}%`);
  else fail("price history");

  // --- Step 4: Solana on-chain pools -----------------------------------------
  step(4, "Fetching Solana on-chain pools (CoinGecko on-chain data)");
  const pools = await cg.solanaPools(mint);
  const totalPoolReserve = pools?.length ? pools.reduce((a, p) => a + (p.reserveUsd || 0), 0) : null;
  if (pools?.length) ok(`${pools.length} pools; deepest reserve $${Math.round(Math.max(...pools.map((p) => p.reserveUsd || 0))).toLocaleString()}`);
  else fail("pool data");

  // --- Step 5: holders (CoinGecko on-chain, RPC fallback) + authorities -------
  step(5, "Reading holder distribution and Solana mainnet state (supply, mint authority)");
  const supply = await rpc.tokenSupply(mint);
  let conc = null;
  const holders = await cg.solanaTopHolders(mint);
  if (holders) conc = concentrationFromHolders(holders);
  if (!conc) {
    const largest = await rpc.largestAccounts(mint);
    conc = concentration(largest, supply?.uiAmount);
  }
  const mintInfo = await rpc.mintInfo(mint);
  if (conc) ok(`top 10 accounts hold ${conc.top10Pct.toFixed(1)}% of supply (upper bound, via ${conc.source === "coingecko" ? "CoinGecko on-chain top_holders" : "Solana RPC"})`);
  else fail("holder concentration");
  if (mintInfo) ok(`mint authority ${mintInfo.mintAuthority ? "LIVE" : "revoked"} · freeze authority ${mintInfo.freezeAuthority ? "LIVE" : "revoked"}`);
  else fail("mint account info");

  // --- Step 6: peer comparables ------------------------------------------------
  step(6, "Fetching same-category peers for median comparison");
  const categoryName = (coin.categories || []).find((c) => c && !/ecosystem$/i.test(c)) || coin.categories?.[0] || null;
  let peers = null;
  if (categoryName) {
    // CoinGecko category ids don't always match a naive slug of the display
    // name ("Decentralized Exchange (DEX)" -> "decentralized-exchange"), so
    // try a small candidate list until one returns rows.
    const slugify = (s) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const base = [slugify(categoryName), slugify(categoryName.replace(/\s*\([^)]*\)/g, ""))];
    const candidates = [...new Set([...base, ...base.map((s) => `${s}-token`)])];
    let markets = null;
    for (const slug of candidates) {
      markets = await cg.get("peers", `/coins/markets?vs_currency=usd&category=${slug}&order=market_cap_desc&per_page=30&page=1&price_change_percentage=24h`);
      if (Array.isArray(markets) && markets.length > 2) break;
      markets = null;
    }
    if (markets) peers = peerStats(markets, coinId);
    if (peers) ok(`category "${categoryName}": ${peers.sampleSize} peers, median FDV/MCap ${peers.medianFdvMcap.toFixed(2)}x`);
    else fail(`peer data for category "${categoryName}"`);
  } else fail("token has no CoinGecko category");

  // --- Step 7: findings + memo ---------------------------------------------------
  step(7, "Scoring rule-based risk flags and writing the memo");
  const fdvMcap = market.marketCap && market.fdv ? market.fdv / market.marketCap : null;
  const turnover = market.marketCap && market.volume24h ? market.volume24h / market.marketCap : null;
  const flags = riskFlags({
    mintAuthorityLive: mintInfo ? mintInfo.mintAuthority != null : null,
    freezeAuthorityLive: mintInfo ? mintInfo.freezeAuthority != null : null,
    top1Pct: conc?.top1Pct ?? null,
    top10Pct: conc?.top10Pct ?? null,
    topPoolReserve: pools?.length ? Math.max(...pools.map((p) => p.reserveUsd || 0)) : null,
    totalPoolReserve,
    fdvMcap,
    maxDrawdownPct: history?.maxDrawdownPct ?? null,
    volatilityPct: history?.volatilityPct ?? null,
    turnover,
  });
  const score = flags.reduce((a, f) => a + f.points, 0);

  const data = {
    name: coin.name,
    symbol: (coin.symbol || "").toUpperCase(),
    coinId,
    mint,
    generatedAt: new Date().toISOString(),
    market,
    history,
    pools,
    totalPoolReserve,
    conc,
    mintInfo,
    category: categoryName,
    peers,
    fdvMcap,
    turnover,
    flags,
    score,
    verdict: verdict(score),
    prov,
  };

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const outDir = outIdx >= 0 ? args[outIdx + 1] : join("out", `${data.symbol}-${stamp}`);
  mkdirSync(outDir, { recursive: true });
  const memoMd = renderMemo(data);
  writeFileSync(join(outDir, "memo.md"), memoMd);
  writeFileSync(join(outDir, "memo.html"), renderHtml(data, memoMd));
  writeFileSync(join(outDir, "data.json"), JSON.stringify({ ...data, prov: prov.entries }, null, 2));
  ok(`verdict: ${data.verdict.tier} (score ${score}, ${flags.length} flags)`);
  console.log(`\nMemo written to ${outDir}/memo.md and memo.html`);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
