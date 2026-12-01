# Metabased

Metabased is a Web3 social platform: users post, follow and chat, mint posts as NFTs, and trade them on an on-chain marketplace on **Base Sepolia** (testnet).

---

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Getting Started](#getting-started)
- [Scripts](#scripts)
- [Testing](#testing)
- [Deployment](#deployment)
- [Repository Layout](#repository-layout)

---

## Features

### Social
- Wallet login with Dynamic Labs; the server verifies the Dynamic JWT against its JWKS.
- Profiles, follows, discover and trending users.
- Posts with `public`, `followers` and `private` visibility, caption search, likes, reposts and comments.
- Direct and group chat with read state and online presence.
- Notifications with cursor pagination and unread counts.

### NFT and marketplace
- Mint a post as an ERC-721 or ERC-1155 token, with an optional mint deadline and mint fee.
- Escrow marketplace contract: list at a fixed ETH price with optional expiry, buy, cancel, and reclaim expired listings.
- Live listing status read directly from the contract.

### Work in progress
- Persisting purchases in the database (on-chain buys are not yet mirrored).
- Marketplace browse page (currently shows sample data).
- Admin dashboard.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 14 (App Router, Node runtime API routes) |
| UI | React 18, Tailwind CSS 3, lucide-react |
| Language | TypeScript 5 |
| Authentication | Dynamic Labs wallet login, JWT verification with `jose` |
| Database | PostgreSQL (Supabase) |
| Storage | Supabase Storage |
| Realtime | Supabase Realtime (Postgres changes, Presence) or a Node `ws` server with PostgreSQL `LISTEN/NOTIFY` (see [Realtime modes](#realtime-modes)) |
| Caching | In-memory TTL cache with prefix-based invalidation on writes |
| Blockchain | Base Sepolia, ethers v6 |
| Smart contracts | Solidity 0.8.24, OpenZeppelin 5 (already deployed to Base Sepolia) |
| Testing | Vitest (API and auth) |
| Package manager | npm |

---

## Architecture

```mermaid
flowchart LR
  B["Browser: Next.js pages"] --> API["Next.js route handlers"]
  B -- "signed tx via wallet" --> SC["NFT721 / NFT1155 / Marketplace"]
  API --> AUTH["JWT verify (Dynamic JWKS)"]
  API --> CACHE["In-memory TTL cache"]
  API --> DB[("Supabase Postgres + Storage")]
  API -- "read listing status" --> SC
```

- **Route handlers** (`src/app/api`) authenticate the caller, validate input, write to Supabase and invalidate the cache.
- **Chain writes** (mint, list, buy, cancel) are signed in the browser by the user's wallet; the server never holds a private key and only reads the chain.
- **Contracts** (`contracts/`): `NFT721`, `NFT1155`, and an escrow `Marketplace` with platform fees in basis points, listing expiry and reentrancy protection.

### Realtime modes

Chat, presence and notifications run in one of two modes, selected by `USE_LOCAL_DB` / `NEXT_PUBLIC_USE_LOCAL_DB`:

| Mode | Used for | Realtime transport |
|---|---|---|
| Self-hosted (`true`) | Production on a VPS with its own PostgreSQL | Node `ws` server (`src/server-ws.ts`) next to Next.js. The database publishes events with `pg_notify`, the server `LISTEN`s on `notification_events` and pushes them to the connected user. Presence is tracked per socket with a heartbeat. |
| Managed (`false`) | Local development with Supabase | Supabase Realtime: `postgres_changes` per conversation for new messages, Presence for online status. |

```mermaid
flowchart LR
  API["Route handler"] -- "INSERT + pg_notify" --> PG[("PostgreSQL")]
  PG -- "LISTEN notification_events" --> WS["ws server"]
  WS -- "WebSocket push" --> C["Browser"]
```

---

## Getting Started

Requirements: Node.js 20+, npm, a Supabase project, a Dynamic Labs environment, and a wallet with Base Sepolia ETH.

```bash
git clone https://github.com/dui14/metabased.git
cd metabased

npm install
cd src && npm install
```

### Environment

Next.js reads env files from `src/` (`src/.env.local`). Env files are never committed.

`src/.env.local`:

| Variable | Purpose |
|---|---|
| `USE_LOCAL_DB`, `NEXT_PUBLIC_USE_LOCAL_DB` | `false` (Supabase) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase project |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase key |
| `SUPABASE_STORAGE_BUCKET_POSTS`, `SUPABASE_STORAGE_BUCKET_AVATARS` | Bucket names (default `posts`, `avatars`) |
| `NEXT_PUBLIC_DYNAMIC_ENV_ID`, `DYNAMIC_JWKS_URL` | Dynamic Labs environment and JWKS |
| `NEXT_PUBLIC_CHAIN_ID`, `NEXT_PUBLIC_RPC_URL` | `84532`, Base Sepolia RPC |
| `NEXT_PUBLIC_NFT721_CONTRACT_ADDRESS`, `NEXT_PUBLIC_NFT1155_CONTRACT_ADDRESS`, `NEXT_PUBLIC_MARKETPLACE_CONTRACT_ADDRESS` | Deployed contracts |

Self-hosted mode additionally needs:

| Variable | Purpose |
|---|---|
| `LOCAL_DB_HOST`, `LOCAL_DB_PORT`, `LOCAL_DB_USER`, `LOCAL_DB_PASSWORD`, `LOCAL_DB_NAME` | PostgreSQL connection |
| `WS_PORT`, `NEXT_PUBLIC_WS_URL` | WebSocket server port (default `3001`) and the URL the browser connects to |

### Database

The schema lives in `supabase/migrations/`. With the Supabase CLI:

```bash
supabase init
supabase link --project-ref <your-project-ref>
supabase db push
```

### Run

```bash
cd src
npm run dev
```

---

## Scripts

| Where | Command | Does |
|---|---|---|
| `src/` | `npm run dev` / `npm run dev:turbo` | Development server (webpack / Turbopack) |
| `src/` | `npm run build` && `npm run start` | Production build and server |
| `src/` | `npm run lint` | ESLint (`next/core-web-vitals`) |
| root | `npm run test:app` | Vitest API and auth tests |

---

## Testing

Tests live in `test/` and do not need a running app, a wallet, or a database:

- `test/app/` (Vitest): calls route handlers directly. Auth tests sign JWTs with a locally generated key served from a local JWKS endpoint, so the real `jose` verification path runs without Dynamic Labs. Supabase is replaced with an in-memory fake.

---

## Deployment

Target setup: a single VPS running Docker Compose, with a reverse proxy terminating TLS in front of:

- `app`: Next.js server with the `ws` realtime server
- `postgres`: PostgreSQL (schema from `supabase/migrations/`)
- `redis`: shared cache, replacing the in-memory cache so it survives restarts and works across instances (planned)

Supabase Storage keeps serving media. Contracts are already deployed to Base Sepolia; their addresses are set through the `NEXT_PUBLIC_*_CONTRACT_ADDRESS` env vars.

---

## Repository Layout

```
contracts/      Solidity contract sources (deployed, kept for reference)
supabase/       Supabase CLI migrations
test/           Vitest API and auth tests
src/            Next.js app (app/, components/, lib/, providers/, types/)
```

