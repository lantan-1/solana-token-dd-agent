# Solana Token Due-Diligence Agent

> **Powered by CoinGecko**

An autonomous research agent for Solana tokens. Give it a token symbol or a Solana mint
address; it walks a fixed research plan on its own — CoinGecko market data, CoinGecko
on-chain pool data, and Solana mainnet state read directly via JSON-RPC — then writes a
short due-diligence memo in which **every figure cites the exact API call it came from**.
Anything it could not retrieve is marked *unavailable*, never estimated or invented.

Built from scratch in December 2026 for the **CoinGecko × Superteam “Long Tail”
hackathon — AI Agents track**. It is a new, standalone project created during the
hackathon build window (from 1 Dec); no part of it is a re-submission of earlier work.

![Agent run in the terminal](docs/screenshots/1-terminal-run.png)
![Generated memo — market snapshot](docs/screenshots/2-memo-overview.png)
![Generated memo — source table](docs/screenshots/3-memo-sources.png)

## Quickstart

Requirements: **Node.js 18 or newer**. No dependencies to install (the agent uses only
the Node standard library).

```bash
git clone https://github.com/lantan-1/solana-token-dd-agent.git
cd solana-token-dd-agent

# Optional but recommended: add a CoinGecko API key (see .env.example)
cp .env.example .env   # then fill in COINGECKO_API_KEY, or leave empty to run keyless

# By mint address:
node src/index.js JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN

# …or by symbol / name:
node src/index.js WIF
```

Output lands in `out/<SYMBOL>-<timestamp>/`:

| File | Contents |
|---|---|
| `memo.md` | The due-diligence memo (Markdown) |
| `memo.html` | The same memo as a self-contained page (renders offline, with price sparkline) |
| `data.json` | Every fact and the full provenance log, machine-readable |

Pre-generated examples from real runs are in [`examples/`](examples/) (JUP, WIF, BONK).

## What the agent checks

1. **Market snapshot** — price, market cap & rank, FDV, FDV/market-cap, 24h volume,
   circulating vs. total supply, distance from all-time high, 24h/7d/30d changes.
2. **Price history (30d)** — change, high/low, daily volatility, maximum drawdown,
   computed from daily closes.
3. **Liquidity on Solana** — top pools by reserve (DEX, reserve, 24h volume, tx count)
   and total tracked pool liquidity.
4. **Holder concentration** — top 1/5/10/20 holder shares of supply, from CoinGecko's
   on-chain `top_holders` endpoint when a key is configured (Solana RPC
   `getTokenLargestAccounts` as fallback), with the caveat printed in the memo that the
   largest *accounts* include exchanges, pool vaults and vesting contracts (so shares
   are an upper bound).
5. **Security flags** — whether the **mint authority** (can create new supply) and the
   **freeze authority** (can freeze your account) are still live, read from the mint
   account itself.
6. **Peer comparison** — the token's FDV/market-cap and turnover vs. the **median** of
   its own CoinGecko category (medians, so a few outlier peers can't skew the result).
7. **Rule-based verdict** — transparent rules over the fetched data (live authorities,
   concentration, thin liquidity, FDV overhang, drawdown, volatility, dead volume)
   produce a scored risk tier. Deterministic: same data in, same memo out. No LLM.

Because the agent is deterministic and needs no interaction, it is safe to run
unattended — e.g. a cron job that memos a whole watchlist every morning.

## How CoinGecko API is used

CoinGecko data is the core of the product; the agent calls these endpoints on every run:

| Endpoint | Used for |
|---|---|
| `GET /search?query=` | Resolving a symbol/name to a CoinGecko coin (Solana platform only) |
| `GET /coins/{id}` | Market snapshot, Solana mint address, categories |
| `GET /coins/{id}/market_chart?vs_currency=usd&days=30` | 30-day price history → volatility & drawdown |
| `GET /coins/markets?category={category}` | Same-category peers → median FDV/MCap & turnover |
| `GET /onchain/networks/solana/tokens/{mint}` | On-chain token info (Analyst/Pro or Demo key) |
| `GET /onchain/networks/solana/tokens/{mint}/pools` | Solana pool liquidity (Analyst/Pro or Demo key) |
| `GET /onchain/networks/solana/tokens/{mint}/top_holders` | Top holder distribution — each holder's share of total supply → holder concentration (Analyst/Pro key) |

Key handling (see `.env.example`):

- **Analyst / Pro key** (`COINGECKO_API_PLAN=pro`): uses `pro-api.coingecko.com`,
  including the on-chain endpoints above, at plan limits.
- **Demo key** (`COINGECKO_API_PLAN=demo`): uses `api.coingecko.com` with the demo header.
- **No key**: the public API is used with a conservative throttle; the on-chain
  endpoints refuse keyless calls (HTTP 401), so pool data automatically degrades to
  the public **GeckoTerminal API** — CoinGecko's own on-chain data API serving the same
  Solana pool data — and the memo's source table records which path served each figure.

The key is read from the environment only. It is never written to disk by the agent,
never logged, and never appears in any output (the provenance table stores paths, not
headers).

## How Solana is used

Solana is not a logo on the page — the agent reads mainnet state directly:

- **JSON-RPC `getTokenSupply`** — the token's true on-chain supply.
- **JSON-RPC `getTokenLargestAccounts`** — the 20 largest token accounts; the fallback
  source for the holder-concentration section when no CoinGecko key is configured.
  (The public cluster API rate-limits this method hard; the client walks several
  public endpoints and honours `SOLANA_RPC_URL` if you set your own RPC.)
- **JSON-RPC `getAccountInfo` (jsonParsed)** — the mint account itself: mint authority,
  freeze authority, decimals. This is the only authoritative source for the security
  section; no third-party "audit" label is trusted instead.
- **Solana DEX liquidity** — pool reserves/volumes across Meteora, Orca, Raydium and
  other Solana DEXes via CoinGecko's on-chain data (see above).

## Known limitations

- Public (keyless) CoinGecko is slow by design: the agent throttles to ~1 call / 6.5 s.
  A key removes most of the wait.
- Holder concentration comes from CoinGecko's on-chain `top_holders` endpoint when a
  key is configured. Keyless runs fall back to `getTokenLargestAccounts`, which can
  fail on free public RPCs (per-method rate limits); when both paths fail, the memo
  says so and the verdict is computed from the remaining dimensions — set
  `SOLANA_RPC_URL` to a dedicated endpoint for reliable keyless holder data.
- The memo is an automated data summary, **not investment advice**.

## Attribution

Market and on-chain data: **Powered by CoinGecko** (CoinGecko API and GeckoTerminal),
in line with the [CoinGecko attribution guide](https://brand.coingecko.com/resources/attribution-guide).
Chain state: Solana mainnet JSON-RPC.

## License

MIT — see [LICENSE](LICENSE).
