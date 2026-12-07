# Due-Diligence Memo: Jupiter (JUP)

- **Solana mint:** `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN`
- **CoinGecko id:** `jupiter-exchange-solana` [S2]
- **Generated:** 2026-12-07T16:03:14.431Z by solana-token-dd-agent (autonomous, rule-based; no LLM, no manual input)
- **Verdict:** **Elevated risk profile** (rule score 3) — Several structural risks are present; size any exposure accordingly and verify the flagged items on-chain yourself.

> Data: Powered by CoinGecko — market, on-chain pool and holder data via the CoinGecko API; supply and authority state read directly from Solana mainnet via JSON-RPC. Every figure cites its source as [Sn]; the full source table is at the end. Figures that could not be retrieved are marked *unavailable* rather than estimated.

## 1. Market snapshot

| Metric | Value |
|---|---|
| Price | $0.2085 [S2] |
| Market cap | $691.96M (rank 80) [S2] |
| Fully diluted valuation | $1.43B [S2] |
| FDV / market cap | 2.07x [S2] |
| 24h volume | $45.77M [S2] |
| Circulating / total supply | 3,319,369,204 / 6,861,485,465 JUP [S2] |
| All-time high | $2 (-89.6% from ATH) [S2] |
| Price change 24h / 7d / 30d | -2.8% / -13.1% / -13.5% [S2] |

## 2. Price history — last 30 days

Over the 31 daily closes retrieved [S3]: change -13.5%, high $0.2666, low $0.1894, daily volatility 6.1%, maximum drawdown -29.0%.

## 3. Liquidity on Solana (on-chain pools)

Top pools by reserve [S4]:

| Pool | DEX | Reserve (USD) | 24h volume | 24h txns |
|---|---|---|---|---|
| JUP / SOL | meteora | $1.42M | $1.26M | 1,265 |
| JUP / SOL | orca | $431.2K | $1.94M | 16,551 |
| JUP / JitoSOL | meteora | $310.1K | $56.5K | 471 |
| JUP / USDC | meteora | $186.1K | $160.1K | 943 |
| JUP / SOL | meteora | $168.7K | $101.4K | 695 |

Total tracked reserve across the 20 returned pools: $3.21M.

## 4. Holder concentration (Solana mainnet)

Holder distribution from CoinGecko's on-chain `top_holders` endpoint [S6], which reports each top holder's share of total supply. The largest token *accounts* include exchange wallets, pool vaults and vesting contracts, so these shares are an **upper bound** on individual-holder concentration:

| Scope | Share of supply |
|---|---|
| Largest account | 24.8% |
| Top 5 accounts | 57.1% |
| Top 10 accounts | 64.7% |

Largest accounts: `EXJHiMkj…` 24.8% · `61aq585V…` 24.5% · `6tZT9AUc…` 2.9% · `FVhQ3QHv…` 2.5% · `6DByueU4…` 2.3%

## 5. Security flags — mint & freeze authority

Read from the mint account itself [S7]:

- **Mint authority:** none (revoked — supply is fixed)
- **Freeze authority:** none (revoked — accounts cannot be frozen by the issuer)
- **Decimals:** 6

## 6. Peer comparison

Primary CoinGecko category: **Decentralized Exchange (DEX)**. Across 29 other tokens in the category [S9], the median FDV/market-cap ratio is 1.67x (this token: 2.07x) and the median daily volume/market-cap turnover is 9.12% (this token: 6.61%). Medians are used so a few outlier peers cannot skew the comparison.

## 7. Rule-based findings

- **[high]** Top 10 token accounts hold 64.7% of supply (accounts include exchanges/pools, so this is an upper bound).
- **[medium]** Top token account alone holds 24.8% of supply.

**Verdict: Elevated risk profile.** Several structural risks are present; size any exposure accordingly and verify the flagged items on-chain yourself. This memo is an automated data summary, not investment advice.

## Sources

| ID | Source | Endpoint / call | Retrieved (UTC) | Status |
|---|---|---|---|---|
| S1 | CoinGecko API | `/onchain/networks/solana/tokens/JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN` | 2026-12-07T16:02:57.965Z | ok |
| S2 | CoinGecko API | `/coins/jupiter-exchange-solana?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false` | 2026-12-07T16:02:58.747Z | ok |
| S3 | CoinGecko API | `/coins/jupiter-exchange-solana/market_chart?vs_currency=usd&days=30` | 2026-12-07T16:03:00.097Z | ok |
| S4 | CoinGecko API | `/onchain/networks/solana/tokens/JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN/pools?page=1` | 2026-12-07T16:03:01.247Z | ok |
| S5 | Solana JSON-RPC | `getTokenSupply(JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN)` | 2026-12-07T16:03:01.839Z | ok |
| S6 | CoinGecko API | `/onchain/networks/solana/tokens/JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN/top_holders` | 2026-12-07T16:03:02.240Z | ok |
| S7 | Solana JSON-RPC | `getAccountInfo(JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN)` | 2026-12-07T16:03:02.302Z | ok |
| S8 | CoinGecko API | `/coins/markets?vs_currency=usd&category=decentralized-exchange-dex&order=market_cap_desc&per_page=30&page=1&price_change_percentage=24h` | 2026-12-07T16:03:13.473Z | FAILED — HTTP 404 |
| S9 | CoinGecko API | `/coins/markets?vs_currency=usd&category=decentralized-exchange&order=market_cap_desc&per_page=30&page=1&price_change_percentage=24h` | 2026-12-07T16:03:14.430Z | ok |

---
Powered by CoinGecko. On-chain pool data: CoinGecko On-Chain API / GeckoTerminal. Chain state: Solana mainnet JSON-RPC. Generated by solana-token-dd-agent.
