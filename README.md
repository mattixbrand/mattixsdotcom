# Mattix

Personal site for films, the novel videos, channel support, and IT services. Edit public content in `lib/site.ts`. No payment API keys are required.

## Run

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## What to fill in

`lib/site.ts`

- `youtube.channelId` — the films page reads the public channel feed.
- `novel.channelId` and `novel.youtube` — the novel video channel. The novel page reads that channel the same way the films page reads the brand channel.
- `social` — full profile URLs for YouTube, Facebook, Instagram, TikTok, X, Threads, Telegram, WhatsApp, WeChat, Discord, Twitch, LinkedIn, and GitHub. Empty entries stay visible on the Connect grid and become links once a URL is set.
- `email` and `personalEmail` — both receive the contact form.
- `donations.links` — PayPal uses the hosted donate `href`. Payoneer, ABA, Binance, Coinbase, and Ko-fi use a payment link. The header donate button uses its own PayPal hosted button.
- WeChat and Alipay — save receive codes as `public/donate/wechat-qr.png` and `public/donate/alipay-qr.png`.
- `donations.wallets` — MetaMask, Trust Wallet, and Blockchain.com addresses. Keep each coin on its labeled network.
- `services` — published starting prices for consulting, programming, and care.

Invoices can be paid through the same channels as channel support.

## Mattix Finance

The navbar account icon shows whether a Mattix Account is active. Signed-out visitors can sign in or create an account. `/account` is the account page.

`/finance` is the crypto money-flow intelligence platform. The desk covers portfolio, money flow, wallet intelligence, exchange and whale monitors, an evidence-based analyst, risk signals, market data, alerts, reports, investigations, and a paid lookup API at `/api/v1/lookup`. It uses the Firebase project `mattix-101`:

- Email/password and Google sign-in
- Firestore database `mattix-finance` in `asia-southeast1`
- Private watchlists, alerts, and notes under `users/{uid}`

New accounts start on the Free plan with 20 welcome credits for 14 days and a watchlist limit of 3 addresses. Each address lookup uses 1 credit. When credits run out or expire, `/billing` creates a payment order. Crypto orders are paid in ETH, SOL, or BTC to the published Coinbase Wallet addresses on the Support page. Manual orders wait for staff review. Top-up packs are $5 for 50 credits and $15 for 180 credits. The monthly pack is $12 for 200 credits, a 30-address watchlist, and 30 days of plan access. The server checks the transaction hash, confirmations, destination, and amount before adding credits. Staff with emails in `BILLING_ADMIN_EMAILS` can approve payments and edit registration and tax settings at `/admin/billing`.

`www.mattixs.com` is meant to pass through the Cloudflare Worker in `workers/mattix-edge.js`. The Worker reads the visitor country and browser language, opens a matching site language, and forwards the request to the current origin. Cambodia registration is still pending, so VAT is not collected until an admin marks Cambodia as registered and saves the VAT name, number, and rate. Hong Kong, the United States, and other countries stay unregistered, with no local tax collected. Contact and billing forms use Cloudflare Turnstile when `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET` are set.

Lookups run on the server. Put secrets in `.env.local`:

- `BLOCKCHAIN_API_KEY`, `ALCHEMY_API_KEY`, `ETHERSCAN_API_KEY`, `BITQUERY_API_KEY`, `SOLANA_RPC_URL`
- Neon: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_JWKS_URL`, `NEON_DATA_API_URL`
- Neon Storage: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`
- Staff payment review: `BILLING_ADMIN_EMAILS`
- Cloudflare Turnstile: `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`, `TURNSTILE_HOSTNAMES`

USD prices use Alchemy, then Coinbase. Bitcoin uses `BLOCKCHAIN_API_KEY` when that request returns JSON, then the public blockchain.info address API, then Bitquery. Ethereum uses Alchemy, then Etherscan API v2, then Bitquery, then a public RPC that returns balance only. Solana uses `SOLANA_RPC_URL` when set, then Alchemy Solana if that app has Solana enabled, then the public mainnet RPC. Sign-in stays on Firebase. Credit balances and invoices are stored in Neon Postgres through `DATABASE_URL`. Neon Auth, Data API, and Storage URLs stay server-only until those services are connected.
