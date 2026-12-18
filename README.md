# MiCasa

Version 1.0.0
[![CI](https://github.com/mariusg0000/micasa/actions/workflows/ci.yml/badge.svg)](https://github.com/mariusg0000/micasa/actions/workflows/ci.yml)

MiCasa is a private, self-hosted launch dashboard built with Next.js. Each signed-in user gets a separate, file-backed dashboard of sections and tiles linking to their own tools and sites.

<p align="center">
  <img src="screenshots/dashboard.png" alt="MiCasa dashboard with sections and tiles" width="300">
</p>

## Features

- Local username/password authentication with signed session cookies and admin/user roles. Admins can provision accounts from the admin UI.
- Per-user dashboards persisted in local JSON files, with view mode as the default and an explicit Edit mode for changes.
- Sections and tiles edited through modal settings forms using local drafts, saved only on confirmation. Layout changes persist when Edit mode is turned off.
- Direct grid placement: in Edit mode, tiles are dragged to a target cell on a section grid and resized in place, within the section's grid bounds.
- Search bar with a fixed catalog of six search engines (Google Romania, Google, DuckDuckGo, Bing, Brave Search, and Startpage), a persisted per-user engine selection and on/off setting, and safely encoded query URLs.
- Save-time favicon resolution for tiles, with the resolved icon URL persisted on the tile and a fallback when a site offers no usable icon.
- Three dashboard themes (midnight, aurora, sunset), with tile title/description font-size options.
- File-backed storage with first-run seeding, a starter admin dashboard, and legacy shared-config migration. New normal users start with an empty dashboard.
- Docker deployment with a named data volume, plus an operator deployment script (see [Deployment](#deployment)).

## Prerequisites

- Node.js 22 or newer
- npm
- Docker and Docker Compose, only for the Docker deployment path

## Quick Start (Local Development)

```bash
npm install
cp .env.example .env   # then set a real SESSION_SECRET in .env
npm run dev
```

Open `http://localhost:3000`.

On first run the app seeds a default admin account and a starter admin dashboard in the local data directory (see [Storage](#storage)). The login page shows the initial sign-in hint for that seeded account. Change the admin password immediately after your first sign-in, from the admin UI.

For a local production run:

```bash
npm run build
npm run start   # runs the production env check first (prestart)
```

## Configuration

Copy `.env.example` to `.env` and fill in values. Never commit `.env`.

| Variable | Required | Description |
|---|---|---|
| `SESSION_SECRET` | Yes, in production | Long random secret used to sign session cookies. Production startup fails when it is unset or blank (enforced by the `prestart` check and at runtime). Docker Compose likewise refuses to start without it. In development only, an unset secret falls back to a local-only default. |
| `SESSION_COOKIE_SECURE` | No | Controls the `Secure` attribute on the session cookie. Unset/blank or `true`: `Secure` is on in production (default). Exactly `false` (trimmed, case-insensitive) disables it, intended only for a trusted deployment without TLS. Any other non-empty value is rejected at production startup. See the commented example in `.env.example`. |
| `PORT` | No | Port the server listens on. Defaults to 3000; Docker Compose sets 3000. |
| `NODE_ENV` | Set by tooling | `production` is set by Docker Compose and by the production start command. Do not rely on setting it in `.env` for local runs. |

## Scripts

| Script | Description |
|---|---|
| `npm run dev` | Start the local development server |
| `npm run build` | Build the production app |
| `npm run prestart` | Validate required production environment variables (`SESSION_SECRET`, `SESSION_COOKIE_SECURE`) |
| `npm run start` | Start the production server (runs `prestart` first) |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run the TypeScript no-emit check |
| `npm test` | Run the test suite with the Node.js built-in test runner (16 tests in 2 files) |

## Docker

Set `SESSION_SECRET` in `.env` first (see [Configuration](#configuration)), then:

```bash
docker compose up --build -d
```

Open `http://localhost:3000`. Stop the stack with `docker compose down`.

Dashboard data persists in the named Docker volume `micasa-data`, mounted at `/app/.micasa-data` inside the container. The volume survives `docker compose down` and image rebuilds; remove it explicitly only when you intend to discard all dashboards.

## Deployment

`deploy.sh` at the repository root is an operator script for deploying a built release to a host you control (for example, a server reached over SSH and managed by systemd). It is generalized through environment variables; copy and adapt it to your own host before use, and review its contents first. None of its defaults point at a real deployment.

| Variable | Description | Default / example |
|---|---|---|
| `MICASA_DEPLOY_HOST` | SSH target for the deployment host | `user@nas.example.com` |
| `MICASA_DEPLOY_PATH` | Application directory on the target host | `/opt/micasa` |
| `MICASA_HEALTH_URL` | URL polled after deployment to verify the service answers | e.g. `https://micasa.example.com/login` |
| `MICASA_ENV_FILE` | Production env file used on the target | e.g. `/opt/micasa/.env` |
| `MICASA_SERVICE` | Service unit name managed on the target | e.g. `micasa` |

Example:

```bash
export MICASA_DEPLOY_HOST=user@nas.example.com
export MICASA_DEPLOY_PATH=/opt/micasa
./deploy.sh
```

Persistent application data lives outside release artifacts and is never overwritten by a deployment; keep the target's data directory and env file backed up separately from the deployed code.

## Tech Stack

Resolved versions (from `package-lock.json`):

| Technology | Version |
|---|---|
| Next.js | 15.5.19 |
| React | 19.2.7 |
| React DOM | 19.2.7 |
| TypeScript | 5.9.3 |
| Tailwind CSS | 3.4.19 |
| lucide-react | 0.525.0 |
| @dnd-kit/core | 6.3.1 |
| @dnd-kit/sortable | 10.0.0 |
| @dnd-kit/utilities | 3.2.2 |
| Node.js | 22+ |

## Storage

MiCasa uses file-backed storage under `.micasa-data/` in the project root (the Docker volume mount point in containers):

- `users.json`: local user accounts and roles
- `dashboards.json`: dashboard configurations keyed by username
- `config.json`: legacy shared config, used only for migration into the admin dashboard

The data directory is created and seeded on first run. It holds all accounts and dashboards, so back it up as a unit and keep it out of version control.

## Project Structure

- `src/app/`: routes (dashboard homepage, login) and API endpoints
- `src/components/`: dashboard viewer/editor and login UI components
- `src/lib/`: authentication, file-backed storage, dashboard model and grid placement, search catalog, and favicon resolution
- `scripts/`: production env validation and the test runner wiring
- `specs/`: feature specifications — start at [specs/specs.md](specs/specs.md)
- `Dockerfile`, `docker-compose.yml`: container build and local stack
- `deploy.sh`: operator deployment script (see [Deployment](#deployment))

## License

MIT — see the [LICENSE](LICENSE) file. Copyright (c) 2026 Marius Gheorghiu.
