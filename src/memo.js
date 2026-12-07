// Memo rendering: Markdown + a self-contained HTML page (no external assets,
// so it renders offline and screenshots cleanly). Every figure in the memo is
// followed by the provenance id(s) of the API call it came from, e.g. [S3].

import { fmtUsd, fmtPrice, fmtPct, fmtNum } from "./analyze.js";

const miss = (what) => `*unavailable — ${what}*`;

function sparklineSvg(series, w = 680, h = 120) {
  if (!series || series.length < 2) return "";
  const min = Math.min(...series);
  const max = Math.max(...series);
  const range = max - min || 1;
  const pts = series
    .map((v, i) => `${((i / (series.length - 1)) * w).toFixed(1)},${(h - 8 - ((v - min) / range) * (h - 16)).toFixed(1)}`)
    .join(" ");
  const up = series[series.length - 1] >= series[0];
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="30 day price chart"><polyline points="${pts}" fill="none" stroke="${up ? "#16a34a" : "#dc2626"}" stroke-width="2"/></svg>`;
}

export function renderMemo(d) {
  const m = [];
  const md = d.market || {};
  const src = (label) => {
    const e = d.prov.byLabel(label);
    return e ? ` [${e.id}]` : "";
  };

  m.push(`# Due-Diligence Memo: ${d.name} (${d.symbol})`);
  m.push("");
  m.push(`- **Solana mint:** \`${d.mint}\``);
  m.push(`- **CoinGecko id:** \`${d.coinId}\`${src("coin")}`);
  m.push(`- **Generated:** ${d.generatedAt} by solana-token-dd-agent (autonomous, rule-based; no LLM, no manual input)`);
  m.push(`- **Verdict:** **${d.verdict.tier}** (rule score ${d.score}) — ${d.verdict.note}`);
  m.push("");
  m.push(`> Data: Powered by CoinGecko — market, on-chain pool and holder data via the CoinGecko API; supply and authority state read directly from Solana mainnet via JSON-RPC. Every figure cites its source as [Sn]; the full source table is at the end. Figures that could not be retrieved are marked *unavailable* rather than estimated.`);
  m.push("");

  m.push("## 1. Market snapshot");
  m.push("");
  m.push(`| Metric | Value |`);
  m.push(`|---|---|`);
  m.push(`| Price | ${fmtPrice(md.price)}${src("coin")} |`);
  m.push(`| Market cap | ${fmtUsd(md.marketCap)} (rank ${md.rank ?? "unavailable"})${src("coin")} |`);
  m.push(`| Fully diluted valuation | ${fmtUsd(md.fdv)}${src("coin")} |`);
  m.push(`| FDV / market cap | ${d.fdvMcap != null ? d.fdvMcap.toFixed(2) + "x" : "unavailable"}${src("coin")} |`);
  m.push(`| 24h volume | ${fmtUsd(md.volume24h)}${src("coin")} |`);
  m.push(`| Circulating / total supply | ${fmtNum(md.circulating)} / ${fmtNum(md.totalSupply)} ${d.symbol}${src("coin")} |`);
  m.push(`| All-time high | ${fmtPrice(md.ath)} (${fmtPct(md.athChangePct)} from ATH)${src("coin")} |`);
  m.push(`| Price change 24h / 7d / 30d | ${fmtPct(md.change24h)} / ${fmtPct(md.change7d)} / ${fmtPct(md.change30d)}${src("coin")} |`);
  m.push("");

  m.push("## 2. Price history — last 30 days");
  m.push("");
  if (d.history) {
    m.push(`Over the ${d.history.days} daily closes retrieved${src("history")}: change ${fmtPct(d.history.changePct)}, high ${fmtPrice(d.history.high)}, low ${fmtPrice(d.history.low)}, daily volatility ${d.history.volatilityPct.toFixed(1)}%, maximum drawdown ${d.history.maxDrawdownPct.toFixed(1)}%.`);
  } else {
    m.push(miss("market_chart request failed or returned too few points"));
  }
  m.push("");

  m.push("## 3. Liquidity on Solana (on-chain pools)");
  m.push("");
  if (d.pools?.length) {
    m.push(`Top pools by reserve${src("onchain-pools")}:`);
    m.push("");
    m.push(`| Pool | DEX | Reserve (USD) | 24h volume | 24h txns |`);
    m.push(`|---|---|---|---|---|`);
    for (const p of d.pools.slice(0, 5)) {
      m.push(`| ${p.name || "—"} | ${p.dex || "—"} | ${fmtUsd(p.reserveUsd)} | ${fmtUsd(p.volume24h)} | ${fmtNum(p.txns24h)} |`);
    }
    m.push("");
    m.push(`Total tracked reserve across the ${d.pools.length} returned pools: ${fmtUsd(d.totalPoolReserve)}.`);
  } else {
    m.push(miss("no Solana pool data returned by the on-chain endpoints"));
  }
  m.push("");

  m.push("## 4. Holder concentration (Solana mainnet)");
  m.push("");
  if (d.conc) {
    if (d.conc.source === "coingecko") {
      m.push(`Holder distribution from CoinGecko's on-chain \`top_holders\` endpoint${src("onchain-top-holders")}, which reports each top holder's share of total supply. The largest token *accounts* include exchange wallets, pool vaults and vesting contracts, so these shares are an **upper bound** on individual-holder concentration:`);
    } else {
      m.push(`Read directly from Solana RPC${src("rpc-largest")}${src("rpc-supply")}. The largest token *accounts* include exchange wallets, pool vaults and vesting contracts, so these shares are an **upper bound** on individual-holder concentration:`);
    }
    m.push("");
    m.push(`| Scope | Share of supply |`);
    m.push(`|---|---|`);
    m.push(`| Largest account | ${d.conc.top1Pct.toFixed(1)}% |`);
    m.push(`| Top 5 accounts | ${d.conc.top5Pct.toFixed(1)}% |`);
    m.push(`| Top 10 accounts | ${d.conc.top10Pct.toFixed(1)}% |`);
    if ((d.conc.topN ?? d.conc.accounts) !== 10) {
      m.push(`| Top ${d.conc.topN ?? d.conc.accounts} accounts | ${d.conc.top20Pct.toFixed(1)}% |`);
    }
    m.push("");
    m.push(`Largest accounts: ${d.conc.largest.map((x) => `\`${x.address.slice(0, 8)}…\` ${x.pct.toFixed(1)}%`).join(" · ")}`);
  } else {
    m.push(miss("CoinGecko top_holders unavailable and getTokenLargestAccounts / getTokenSupply failed on the configured RPC"));
  }
  m.push("");

  m.push("## 5. Security flags — mint & freeze authority");
  m.push("");
  if (d.mintInfo) {
    m.push(`Read from the mint account itself${src("rpc-mint")}:`);
    m.push("");
    m.push(`- **Mint authority:** ${d.mintInfo.mintAuthority ? `\`${d.mintInfo.mintAuthority}\` — LIVE, new supply can be minted` : "none (revoked — supply is fixed)"}`);
    m.push(`- **Freeze authority:** ${d.mintInfo.freezeAuthority ? `\`${d.mintInfo.freezeAuthority}\` — LIVE, accounts can be frozen` : "none (revoked — accounts cannot be frozen by the issuer)"}`);
    m.push(`- **Decimals:** ${d.mintInfo.decimals}`);
  } else {
    m.push(miss("mint account could not be parsed from RPC response"));
  }
  m.push("");

  m.push("## 6. Peer comparison");
  m.push("");
  if (d.peers) {
    m.push(`Primary CoinGecko category: **${d.category}**. Across ${d.peers.sampleSize} other tokens in the category${src("peers")}, the median FDV/market-cap ratio is ${d.peers.medianFdvMcap.toFixed(2)}x (this token: ${d.fdvMcap != null ? d.fdvMcap.toFixed(2) + "x" : "unavailable"}) and the median daily volume/market-cap turnover is ${d.peers.medianTurnover != null ? (d.peers.medianTurnover * 100).toFixed(2) + "%" : "unavailable"} (this token: ${d.turnover != null ? (d.turnover * 100).toFixed(2) + "%" : "unavailable"}). Medians are used so a few outlier peers cannot skew the comparison.`);
  } else {
    m.push(miss("no CoinGecko category or peer market data available for this token"));
  }
  m.push("");

  m.push("## 7. Rule-based findings");
  m.push("");
  if (d.flags.length) {
    for (const f of d.flags) m.push(`- **[${f.level}]** ${f.text}`);
  } else {
    m.push("- No red-flag rules fired on the data retrieved.");
  }
  m.push("");
  m.push(`**Verdict: ${d.verdict.tier}.** ${d.verdict.note} This memo is an automated data summary, not investment advice.`);
  m.push("");

  m.push("## Sources");
  m.push("");
  m.push(`| ID | Source | Endpoint / call | Retrieved (UTC) | Status |`);
  m.push(`|---|---|---|---|---|`);
  for (const e of d.prov.entries) {
    m.push(`| ${e.id} | ${e.source} | \`${e.endpoint}\` | ${e.at} | ${e.ok ? "ok" : `FAILED — ${e.note}`} |`);
  }
  m.push("");
  m.push(`---`);
  m.push(`Powered by CoinGecko. On-chain pool data: CoinGecko On-Chain API / GeckoTerminal. Chain state: Solana mainnet JSON-RPC. Generated by solana-token-dd-agent.`);
  return m.join("\n") + "\n";
}

export function renderHtml(d, markdown) {
  const body = markdown
    .replace(/^---$/gm, "<hr>")
    .replace(/^# (.*)$/m, "<h1>$1</h1>")
    .replace(/^## (.*)$/gm, "<h2>$1</h2>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[S(\d+)\]/g, '<sup class="src">[S$1]</sup>')
    .replace(/^- (.*)$/gm, "<li>$1</li>")
    .replace(/^> (.*)$/gm, '<blockquote>$1</blockquote>');
  // Minimal table rendering: convert markdown table blocks.
  const withTables = body.replace(/((?:^\|.*\|$\n?)+)/gm, (block) => {
    const rows = block.trim().split("\n").filter((r) => !/^\|[\s|:-]+\|$/.test(r));
    if (!rows.length) return block;
    const cells = (r) => r.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    const head = cells(rows[0]).map((c) => `<th>${c}</th>`).join("");
    const trs = rows.slice(1).map((r) => `<tr>${cells(r).map((c) => `<td>${c}</td>`).join("")}</tr>`).join("");
    return `<table><thead><tr>${head}</tr></thead><tbody>${trs}</tbody></table>`;
  });
  const paras = withTables
    .split(/\n{2,}/)
    .map((chunk) => {
      const t = chunk.trim();
      if (!t) return "";
      if (/^<(h1|h2|table|blockquote|li)/.test(t)) return t.replace(/(<li>[\s\S]*?)(?=<li>|$)/g, "$1");
      return `<p>${t.replace(/\n/g, "<br>")}</p>`;
    })
    .join("\n")
    .replace(/(<li>.*?<\/li>\n?)+/g, (g) => `<ul>${g}</ul>`);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Due-Diligence Memo — ${d.name} (${d.symbol})</title>
<style>
body{font-family:Arial,Helvetica,sans-serif;max-width:860px;margin:32px auto;padding:0 20px;color:#111;line-height:1.55}
h1{font-size:26px}h2{font-size:19px;margin-top:28px;border-bottom:2px solid #9945FF;padding-bottom:4px}
table{border-collapse:collapse;width:100%;margin:10px 0}th,td{border:1px solid #ccc;padding:6px 8px;text-align:left;font-size:14px}
th{background:#f3f0ff}code{background:#f4f4f5;padding:1px 4px;border-radius:3px;font-size:12px;word-break:break-all}td{word-break:break-word}
blockquote{background:#f8fafc;border-left:4px solid #14F195;padding:8px 12px;margin:12px 0}
.src{color:#7c3aed;font-size:10px}
footer{margin-top:36px;border-top:1px solid #ddd;padding-top:10px;font-size:13px;color:#444}
</style></head><body>
${d.history ? `<div>${sparklineSvg(d.history.series)}</div>` : ""}
${paras}
<footer>Powered by <a href="https://www.coingecko.com">CoinGecko</a> · Solana on-chain data via CoinGecko On-Chain API / GeckoTerminal · Chain state via Solana mainnet JSON-RPC · Generated by solana-token-dd-agent</footer>
</body></html>
`;
}
